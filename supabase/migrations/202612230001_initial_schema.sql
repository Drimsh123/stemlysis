-- Stemlysis initial schema (Phase 2)
-- Spec: BRD/PRD/FRD/TRD v2.0, TRD section 4 (data model), FR-001..FR-032.
-- Apply in the Supabase SQL editor or with the Supabase CLI:
--   supabase db push
-- The API/worker use the service-role key (bypasses RLS, server side
-- only). Direct client access is governed by the policies below:
-- a signed-in user can only read their own rows.

create extension if not exists pgcrypto;

-- Profiles -------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  display_name text,
  role text not null default 'user' check (role in ('user', 'admin')),
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.credit_accounts (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  available_balance integer not null default 0 check (available_balance >= 0),
  reserved_balance integer not null default 0 check (reserved_balance >= 0),
  updated_at timestamptz not null default now()
);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  source_key text not null,
  original_filename text not null,
  duration_seconds numeric check (duration_seconds is null or duration_seconds > 0),
  mode text not null check (mode in ('two-stem', 'four-stem')),
  model_id text,
  status text not null default 'uploaded'
    check (status in ('uploaded', 'queued', 'processing', 'completed', 'failed', 'cancelled')),
  idempotency_key text not null,
  reserved_credits integer not null default 0 check (reserved_credits >= 0),
  error_code text,
  error_message text,
  expires_at timestamptz,
  source_deleted_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);
create index jobs_user_created_idx on public.jobs (user_id, created_at desc);
create index jobs_status_idx on public.jobs (status, created_at);

create table public.stems (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  stem_type text not null check (stem_type in ('vocals', 'drums', 'bass', 'other', 'instrumental')),
  object_key text not null,
  duration_seconds numeric check (duration_seconds is null or duration_seconds > 0),
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  codec text,
  expires_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (job_id, stem_type)
);
create index stems_job_idx on public.stems (job_id);
create index stems_expiry_idx on public.stems (expires_at) where deleted_at is null;

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null default 'paystack',
  provider_reference text not null unique,
  pack_id text,
  credits integer not null check (credits > 0),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (char_length(currency) = 3),
  status text not null default 'pending'
    check (status in ('pending', 'success', 'failed', 'abandoned')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index payments_user_created_idx on public.payments (user_id, created_at desc);

create table public.credit_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  job_id uuid references public.jobs (id) on delete set null,
  payment_id uuid references public.payments (id) on delete set null,
  entry_type text not null
    check (entry_type in ('grant', 'reserve', 'debit', 'release', 'refund', 'adjustment')),
  amount integer not null check (amount > 0),
  idempotency_key text not null unique,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index credit_ledger_user_created_idx on public.credit_ledger (user_id, created_at desc);

create table public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text not null,
  payload_hash text not null,
  outcome text not null default 'received',
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (provider, event_id)
);

create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  action text not null,
  resource_type text not null,
  resource_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_events_created_idx on public.audit_events (created_at desc);

-- updated_at trigger -----------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger jobs_updated_at before update on public.jobs
  for each row execute function public.set_updated_at();
create trigger payments_updated_at before update on public.payments
  for each row execute function public.set_updated_at();

-- New auth user -> profile + empty credit account (FR-001).
-- No free credits are granted here: the free allowance is unset until
-- cost benchmarking is done.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, new.raw_user_meta_data ->> 'display_name')
  on conflict (id) do nothing;
  insert into public.credit_accounts (user_id) values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- A user must not promote themselves: role/status changes need the
-- service role (auth.uid() is null for service-role requests).
create or replace function public.guard_profile_privileges()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and (new.role <> old.role or new.status <> old.status) then
    raise exception 'role and status can only be changed by an administrator';
  end if;
  return new;
end;
$$;

create trigger profiles_guard_privileges before update on public.profiles
  for each row execute function public.guard_profile_privileges();

create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and status = 'active'
  );
$$;

-- Row level security ------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.credit_accounts enable row level security;
alter table public.jobs enable row level security;
alter table public.stems enable row level security;
alter table public.payments enable row level security;
alter table public.credit_ledger enable row level security;
alter table public.webhook_events enable row level security;
alter table public.audit_events enable row level security;

create policy "profiles: read own or admin" on public.profiles
  for select using (id = auth.uid() or public.is_admin());
create policy "profiles: update own" on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

create policy "credit_accounts: read own" on public.credit_accounts
  for select using (user_id = auth.uid());

create policy "jobs: read own or admin" on public.jobs
  for select using (user_id = auth.uid() or public.is_admin());

create policy "stems: read own or admin" on public.stems
  for select using (user_id = auth.uid() or public.is_admin());

create policy "payments: read own or admin" on public.payments
  for select using (user_id = auth.uid() or public.is_admin());

create policy "credit_ledger: read own" on public.credit_ledger
  for select using (user_id = auth.uid());

create policy "audit_events: admin read" on public.audit_events
  for select using (public.is_admin());
-- webhook_events: no client policy on purpose. Service role only.
-- Writes to jobs/stems/ledger/payments go through the API service
-- role so credits, ownership and state transitions stay server-side.

-- Atomic, exactly-once credit movements (FR-011, FR-022, FR-024, FR-026).
-- Each returns true when it applied, false when the idempotency key
-- had already been used. Only the service role may execute them.

create or replace function public.reserve_credits(
  p_user_id uuid, p_amount integer, p_job_id uuid, p_idempotency_key text)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_available integer;
begin
  if exists (select 1 from public.credit_ledger where idempotency_key = p_idempotency_key) then
    return false;
  end if;
  insert into public.credit_accounts (user_id) values (p_user_id)
  on conflict (user_id) do nothing;
  select available_balance into v_available
    from public.credit_accounts where user_id = p_user_id for update;
  if v_available is null or v_available < p_amount then
    raise exception 'insufficient_credits';
  end if;
  update public.credit_accounts
    set available_balance = available_balance - p_amount,
        reserved_balance = reserved_balance + p_amount,
        updated_at = now()
    where user_id = p_user_id;
  insert into public.credit_ledger (user_id, job_id, entry_type, amount, idempotency_key)
  values (p_user_id, p_job_id, 'reserve', p_amount, p_idempotency_key);
  return true;
end;
$$;

create or replace function public.debit_reserved_credits(
  p_user_id uuid, p_amount integer, p_job_id uuid, p_idempotency_key text)
returns boolean
language plpgsql security definer set search_path = public
as $$
begin
  if exists (select 1 from public.credit_ledger where idempotency_key = p_idempotency_key) then
    return false;
  end if;
  update public.credit_accounts
    set reserved_balance = greatest(0, reserved_balance - p_amount), updated_at = now()
    where user_id = p_user_id;
  insert into public.credit_ledger (user_id, job_id, entry_type, amount, idempotency_key)
  values (p_user_id, p_job_id, 'debit', p_amount, p_idempotency_key);
  return true;
end;
$$;

create or replace function public.release_reserved_credits(
  p_user_id uuid, p_amount integer, p_job_id uuid, p_idempotency_key text)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_reserved integer;
  v_moved integer;
begin
  if exists (select 1 from public.credit_ledger where idempotency_key = p_idempotency_key) then
    return false;
  end if;
  select reserved_balance into v_reserved
    from public.credit_accounts where user_id = p_user_id for update;
  v_moved := least(p_amount, coalesce(v_reserved, 0));
  update public.credit_accounts
    set reserved_balance = reserved_balance - v_moved,
        available_balance = available_balance + v_moved,
        updated_at = now()
    where user_id = p_user_id;
  insert into public.credit_ledger (user_id, job_id, entry_type, amount, idempotency_key)
  values (p_user_id, p_job_id, 'release', p_amount, p_idempotency_key);
  return true;
end;
$$;

create or replace function public.grant_credits(
  p_user_id uuid, p_amount integer, p_payment_id uuid, p_idempotency_key text)
returns boolean
language plpgsql security definer set search_path = public
as $$
begin
  if exists (select 1 from public.credit_ledger where idempotency_key = p_idempotency_key) then
    return false;
  end if;
  insert into public.credit_accounts (user_id) values (p_user_id)
  on conflict (user_id) do nothing;
  update public.credit_accounts
    set available_balance = available_balance + p_amount, updated_at = now()
    where user_id = p_user_id;
  insert into public.credit_ledger (user_id, payment_id, entry_type, amount, idempotency_key)
  values (p_user_id, p_payment_id, 'grant', p_amount, p_idempotency_key);
  return true;
end;
$$;

revoke execute on function public.reserve_credits(uuid, integer, uuid, text) from anon, authenticated;
revoke execute on function public.debit_reserved_credits(uuid, integer, uuid, text) from anon, authenticated;
revoke execute on function public.release_reserved_credits(uuid, integer, uuid, text) from anon, authenticated;
revoke execute on function public.grant_credits(uuid, integer, uuid, text) from anon, authenticated;
grant execute on function public.reserve_credits(uuid, integer, uuid, text) to service_role;
grant execute on function public.debit_reserved_credits(uuid, integer, uuid, text) to service_role;
grant execute on function public.release_reserved_credits(uuid, integer, uuid, text) to service_role;
grant execute on function public.grant_credits(uuid, integer, uuid, text) to service_role;
