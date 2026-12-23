# Stemlysis

AI audio processing — a browser-based workspace that separates a mixed
track into useful stems, so you can listen to each part and download it.

Spec: `BRD / PRD / FRD / TRD v2.0` (30 November 2026), working baseline.
Product name, domain and trademark clearance are separate activities and
are not established by the specification.

**Status: code-complete locally for Phases 1-7, not live.** No external
service is connected yet. Where Supabase, storage, the worker queue or
Paystack are missing, the UI and API say "not configured yet" instead of
pretending. See [docs/SETUP.md](docs/SETUP.md) for exactly what must be
provided, in order, to go live.

## What this is

First release focus: stem separation.

- Upload a supported audio file (MP3, WAV, FLAC, M4A/AAC, OGG — candidate
  list, final support confirmed by FFmpeg / model testing).
- Choose two-stem (vocals / instrumental) or four-stem
  (vocals / drums / bass / other) separation.
- Submit a job, see its true state, preview generated stems, download
  individual outputs or a ZIP, and review past jobs.
- Credits are reserved on submit, spent only when real stems exist,
  and returned on failure. Credits are granted only by a verified
  Paystack webhook, exactly once. No money price is published until
  processing costs are measured.

Separation quality varies by source material. Stemlysis does not promise
perfect isolation, unlimited processing, or unlimited retention.

## Stack

- Frontend: Next.js 16 App Router + TypeScript (React 19),
  Tailwind CSS v4, Lucide React, Supabase JS auth client
- API: Python FastAPI (`services/api`)
- Worker: Celery + Redis, FFmpeg, Demucs candidate model
  (`services/worker`) — licence review still required before launch
- Data: Supabase PostgreSQL + Auth, row level security
  (`supabase/migrations/`)
- Storage: Cloudflare R2 (private, presigned URLs)
- Payments: Paystack (config-driven packs, not live by default)
- Shared pure logic + tests: `services/common`, `services/tests`,
  `tests/frontend`

## Phases

1. Foundation — landing page, workspace shell, design tokens. Pushed.
2. Auth and data — Supabase schema/RLS, sign up/in/out, recovery,
   callback, protected workspace state.
3. Upload and jobs — presigned R2 upload, completion verification,
   idempotent jobs, polling, history, cancel.
4. AI worker — Celery task, FFmpeg probe, Demucs runner, output
   validation, honest failure with credit release when unconfigured.
5. Player and downloads — per-stem player (plain seek bar, no fake
   waveform), signed downloads, ZIP, retained/expired history.
6. Credits and payments — ledger, reserve/debit/release, Paystack
   initialize + verified idempotent webhook, billing page.
7. Hardening — security headers, rate limits, audit hooks, admin
   page (role-checked by the API), retention cleanup, health/
   readiness, structured logs, Sentry via env.

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000. The workspace is at
http://localhost:3000/workspace. Without env vars it will honestly
show sign-in/API as not configured. Copy `.env.example` to
`.env.local` and fill values from docs/SETUP.md to connect services.

## Tests

```bash
npm test                 # frontend unit tests (credit cost, modes)
npx tsc --noEmit
npm run lint
npm run build
PYTHONPATH=services/common:services/api:services/worker \
  python3 -m unittest discover -s services/tests -v
```

Python pure-logic tests need no external services. API/worker mock
tests run when FastAPI is installed (see docs/SETUP.md) and use only
the explicit `STEMLYSIS_DEV_MOCK=1` in-memory mock, labelled as mock.
