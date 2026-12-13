# Stemlysis

AI audio processing — a browser-based workspace that separates a mixed
track into useful stems, so you can listen to each part and download it.

Spec: `BRD / PRD / FRD / TRD v2.0` (30 November 2026), working baseline.
Product name, domain and trademark clearance are separate activities and
are not established by the specification.

## What this is

First release focus: stem separation.

- Upload a supported audio file (MP3, WAV, FLAC, M4A/AAC, OGG — candidate
  list, final support confirmed by FFmpeg / model testing).
- Choose two-stem (vocals / instrumental) or four-stem
  (vocals / drums / bass / other) separation.
- Submit a job, see its true state, preview generated stems, download
  individual outputs or a ZIP, and review past jobs.
- Credits and a verified payment path before public paid launch.

Separation quality varies by source material. Stemlysis does not promise
perfect isolation, unlimited processing, or unlimited retention.

## Stack

- Next.js 16 App Router + TypeScript (React 19)
- Tailwind CSS v4 + Lucide React
- Frontend hosting: Vercel (planned; not deployed yet)
- Later phases: Python FastAPI, Supabase PostgreSQL + Auth,
  Cloudflare R2, Redis + Celery, FFmpeg, Demucs (candidate model),
  Paystack (planned first payment provider)

## Phase 1 scope — what is built here

- Design tokens from the spec (PRD 4): background `#0B0F19`, elevated
  surface `#131A2A`, border `#1E293B`, primary text `#F8FAFC`,
  secondary text `#94A3B8`. Stem accents: vocals `#06B6D4`,
  drums `#8B5CF6`, bass `#10B981`, other `#F59E0B`.
- Marketing landing page (`/`): honest outcomes, stem types, supported
  formats, how it works, limits, and a pricing section that does **not**
  publish fixed prices. Prices are set only after cost per processed
  minute is measured.
- Workspace shell (`/workspace`): drag-and-drop + browse upload,
  real local file metadata (name, format, size, duration read from the
  file in the browser), two-stem / four-stem mode selector, and a recent
  jobs area with a truthful empty state.

## What is NOT built yet — and is not faked

- No sign-in or auth, no Supabase.
- No API, no upload to storage, no job creation.
- No AI worker, no Demucs, no stems, no waveforms, no downloads.
- No credits or payments.
- The workspace submit button is disabled, with a clear
  "Prototype — not connected yet" state. No fake job, no fake progress,
  no fake stems, no fake waveform anywhere in this phase.
- File size / duration limits, the credit formula and the free allowance
  are deliberately unset. They are set after model and storage
  benchmarking, per the spec.

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000. The workspace is at
http://localhost:3000/workspace.

## Production build

```bash
npm run build
npm start
```

## Next step — Phase 2

Identity and data: Supabase Auth + PostgreSQL schema for profiles,
jobs, stems, credit ledger, payments and webhook events, with
server-side authorisation. Then Phase 3: upload, job orchestration
and the real AI worker.
