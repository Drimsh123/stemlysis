"use client";

import { useState } from "react";
import { AlertTriangle, Coins, Lock } from "lucide-react";
import JobQueue from "@/app/components/job-queue";
import ModeSelector from "@/app/components/mode-selector";
import UploadZone, {
  type SelectedAudio,
} from "@/app/components/upload-zone";
import type { SeparationMode } from "@/lib/stems";

export default function WorkspaceShell() {
  const [selected, setSelected] = useState<SelectedAudio | null>(null);
  const [mode, setMode] = useState<SeparationMode>("four-stem");
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Workspace</h1>
          <p className="mt-2 max-w-2xl leading-relaxed text-muted">
            Choose a track and a separation mode. Submitting a job is not
            possible yet — sign-in, upload, the processing worker and credits
            are Phase 2 and 3 work.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-xl border border-border bg-surface px-4 py-3">
          <Coins className="h-4 w-4 text-muted" aria-hidden="true" />
          <div className="text-sm">
            <p className="font-medium">Credits</p>
            <p className="text-muted">Not connected yet</p>
          </div>
        </div>
      </div>

      <div className="mt-6 flex items-start gap-3 rounded-xl border border-other/40 bg-surface p-4">
        <AlertTriangle
          className="mt-0.5 h-5 w-5 shrink-0 text-other"
          aria-hidden="true"
        />
        <div>
          <p className="font-medium">Prototype — not connected yet</p>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            This workspace shows the upload and mode-selection flow only.
            Your file is not uploaded, no job is created, and no stems are
            produced. The submit button stays disabled until the API and
            worker exist, so nothing here can pretend a separation happened.
          </p>
        </div>
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-5">
        <div className="space-y-8 lg:col-span-3">
          <section aria-labelledby="upload-heading">
            <h2 id="upload-heading" className="text-lg font-semibold">
              Upload
            </h2>
            <div className="mt-3">
              <UploadZone
                selected={selected}
                onSelect={setSelected}
                onError={setError}
                error={error}
              />
            </div>
          </section>

          <ModeSelector value={mode} onChange={setMode} />

          <div>
            <button
              type="button"
              disabled
              aria-disabled="true"
              title="Submitting a job is not connected yet"
              className="inline-flex cursor-not-allowed items-center gap-2 rounded-md bg-surface-raised px-5 py-3 font-medium text-muted ring-1 ring-border"
            >
              <Lock className="h-4 w-4" aria-hidden="true" />
              Submit separation job — disabled
            </button>
            <p className="mt-2 text-sm text-muted">
              {selected
                ? `Ready to review: ${selected.file.name} in ${mode === "two-stem" ? "two-stem" : "four-stem"} mode. It will not be submitted until the backend is connected.`
                : "Select a file first. Even then, submit stays disabled in this prototype."}
            </p>
          </div>
        </div>

        <div className="lg:col-span-2">
          <JobQueue />
          <section
            aria-labelledby="usage-heading"
            className="mt-8 rounded-xl border border-border bg-surface p-5"
          >
            <h2 id="usage-heading" className="text-lg font-semibold">
              Usage estimate
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              A usage estimate is shown before you submit a job, once the
              credit formula is set from measured processing costs. No
              estimate and no price are shown here yet, because neither has
              been measured.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
