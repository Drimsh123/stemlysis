# Stemlysis setup — what is built, and what must be provided to go live

Status: **code-complete locally, not live, not deployed, not
production-ready.** Phases 1-7 are written as real code that plugs
into external services. No external account has been created, no
secret is in this repo, and nothing here processes audio until the
services below are configured. Where a service is missing, the UI
and API say "not configured yet" (API: HTTP 503 `config_not_ready`)
instead of pretending.

## What exists in this repo

- Frontend (Next.js): landing, workspace (upload, mode, submit, job
  polling/history, cancel), stem player with per-stem
  play/pause/seek/volume, individual + ZIP downloads, sign
  up/in/out, password recovery, auth callback, credits/billing page
  (balance, packs, payment + ledger history), admin jobs page.
- Database: `supabase/migrations/202612230001_initial_schema.sql` —
  profiles, jobs, stems, credit accounts/ledger, payments, webhook
  events, audit events, row level security (users read only their
  own rows), and atomic exactly-once credit RPCs.
- API (`services/api`, FastAPI): presigned upload + completion
  verification (size + audio byte sniffing), idempotent job
  creation with credit reservation, job/stem reads, signed download
  URLs, ZIP packaging, credits/ledger, Paystack initialize +
  HMAC-verified idempotent webhook, admin jobs, health/readiness,
  rate limiting, security headers, structured logs.
- Worker (`services/worker`, Celery + Redis): FFmpeg probe, real
  Demucs runner for two-stem (vocals/instrumental) and four-stem
  (vocals/drums/bass/other), output count/duration validation, stem
  upload to R2, credit debit on success / release on failure,
  bounded retries for transient errors, retention cleanup script
  (dry-run by default).
- Shared pure logic (`services/common`): modes, job states, credit
  calculation, file validation, Paystack signature checks — unit
  tested without any external service.

## External things Drimsh123 / RealDiamond must provide, in order

1. **Supabase project** (auth + Postgres)
   - Create the project; run the migration (Supabase SQL editor or
     `supabase db push`).
   - Frontend: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
   - API/worker: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
     (server only, never in the browser), plus `SUPABASE_JWT_SECRET`
     or `SUPABASE_JWKS_URL` for token verification.
   - Set the site URL / redirect URLs in Supabase Auth to the real
     domain, including `/auth/callback`.
   - Make the first admin: after that person signs up, set their
     `profiles.role` to `admin` in the Supabase table editor
     (service-role/SQL only; users cannot promote themselves).
2. **Cloudflare R2 bucket** (private)
   - Create a private bucket; create an S3 API token for it.
   - API/worker: `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`,
     `R2_SECRET_ACCESS_KEY`.
   - Add a bucket CORS rule allowing `PUT` from the frontend origin
     (presigned browser uploads) — without it uploads fail in the
     browser even though the API works.
3. **Redis** (queue broker)
   - Any managed Redis; set `REDIS_URL` on API and worker.
4. **GPU worker host**
   - A host with a GPU (or accept slow CPU inference for testing),
     FFmpeg, Python 3.12, and Demucs installed
     (`pip install demucs` — large, pulls PyTorch; see
     `services/worker/requirements.txt` and the Dockerfile note
     about using a CUDA base image).
   - **Licence gate first:** review Demucs weights/code/dependency
     licences and attribution for commercial use (spec TRD 10).
     This repo does not claim that review is done.
   - Run: `celery -A worker.celery_app worker -Q stemlysis`
     with `PYTHONPATH=services/common:services/worker` and the
     Supabase/R2/Redis env vars above. Schedule
     `python -m worker.retention --execute` daily for expiry cleanup.
5. **API hosting**
   - Deploy `services/api` (Dockerfile included; build context is
     the repo root). Set all API env vars, `STEMLYSIS_CORS_ORIGINS`
     to the frontend origin, and point the frontend
     `NEXT_PUBLIC_API_BASE_URL` at it.
6. **Paystack**
   - Business account + secret key: `PAYSTACK_SECRET_KEY` (API only),
     `PAYSTACK_CALLBACK_URL` to the billing page.
   - Register the webhook URL `https://<api-host>/api/v1/payments/webhook`
     in the Paystack dashboard.
   - Decide pack pricing only after measuring cost per processed
     minute, then set `STEMLYSIS_CREDIT_PACKS_JSON`, for example
     `[{"id":"starter","credits":100,"amount_minor":500000,"currency":"NGN"}]`
     (amount in kobo/cents). Until then payments stay visibly
     not-live and no price is published.
   - Test with Paystack test keys and a real test webhook delivery
     before using live keys. Credits are granted only by the
     verified webhook, exactly once.
7. **Frontend hosting + domain**
   - Deploy the Next.js app (e.g. Vercel) with the three
     `NEXT_PUBLIC_` vars. Attach the domain after trademark/domain
     clearance (the spec says the name is a working name).
8. **Decisions still open from the spec**
   - Final max file size/duration (`STEMLYSIS_MAX_FILE_BYTES`,
     `STEMLYSIS_MAX_DURATION_SECONDS`; provisional caps are in code).
   - Credit rates (`STEMLYSIS_CREDITS_PER_MINUTE_*`; provisional
     internal units, not prices) and any free allowance (none is
     granted by default).
   - Retention period (`STEMLYSIS_RETENTION_DAYS`, default 30).
   - Terms, acceptable-use/copyright policy, privacy policy,
     support contact, Sentry project (`SENTRY_DSN` /
     `NEXT_PUBLIC_SENTRY_DSN`).

## Local development

Frontend only (honest not-configured UI):

```bash
npm install
npm run dev          # http://localhost:3000
npm test             # frontend unit tests
npx tsc --noEmit && npm run lint && npm run build
```

API + worker logic tests (no external services needed):

```bash
PYTHONPATH=services/common:services/api:services/worker \
  python3 -m unittest discover -s services/tests -v
```

Dev mock API (in-memory data, mock storage URLs, mock admin user —
labelled mock in responses; never use in production):

```bash
python3 -m venv .venv && .venv/bin/pip install -r services/api/requirements.txt
STEMLYSIS_DEV_MOCK=1 PYTHONPATH=services/common:services/api \
  .venv/bin/uvicorn app.main:app --port 8000
# Auth header for mock calls: Authorization: Bearer dev-mock
# GET /ready reports every real service as not configured.
```

## What is NOT done / not verified

- No live Supabase, R2, Redis, GPU, Demucs, Paystack, Vercel or
  domain is connected; no real separation, payment or email has run.
- The SQL migration has not been applied to a real Supabase project.
- Demucs quality, speed, GPU memory and licence are unbenchmarked.
- No browser end-to-end test with a real signed-in user and a real
  audio file has run yet — that is the first test after setup above.
- Waveforms are not drawn (no peaks data yet); the player uses a
  plain seek bar rather than a fabricated waveform.
