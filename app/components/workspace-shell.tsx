"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Coins, Play } from "lucide-react";
import JobQueue from "@/app/components/job-queue";
import ModeSelector from "@/app/components/mode-selector";
import StemPlayer from "@/app/components/stem-player";
import UploadZone, { type SelectedAudio } from "@/app/components/upload-zone";
import { api, uploadFileBytes } from "@/lib/api";
import { apiConfigured, authConfigured } from "@/lib/config";
import { creditCost } from "@/lib/credits";
import { isActiveJob, jobStatusLabel, type Job, type Stem } from "@/lib/jobs";
import type { SeparationMode } from "@/lib/stems";
import { getSupabase } from "@/lib/supabase";

/**
 * Workspace (Phases 2-5). Wired to Supabase auth and the Stemlysis
 * API when they are configured; otherwise it says plainly that they
 * are not, and submit stays disabled. No fake job or stem is created.
 */
export default function WorkspaceShell() {
  const configured = authConfigured && apiConfigured;
  const [selected, setSelected] = useState<SelectedAudio | null>(null);
  const [mode, setMode] = useState<SeparationMode>("four-stem");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(configured ? null : false);
  const [balance, setBalance] = useState<{ available: number; reserved: number } | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [stems, setStems] = useState<Stem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [mock, setMock] = useState(false);
  const selectedJobIdRef = useRef<string | null>(null);
  useEffect(() => {
    selectedJobIdRef.current = selectedJob?.id ?? null;
  }, [selectedJob]);

  const refresh = useCallback(async () => {
    const [credits, jobsResult] = await Promise.all([api.credits(), api.jobs()]);
    setBalance({ available: credits.available_balance, reserved: credits.reserved_balance });
    setJobs(jobsResult.jobs);
    setMock(credits.mock || jobsResult.mock);
    const currentId = selectedJobIdRef.current;
    if (currentId) {
      const fresh = jobsResult.jobs.find((j) => j.id === currentId);
      if (fresh) {
        setSelectedJob(fresh);
        if (fresh.status === "completed") {
          const stemsResult = await api.stems(fresh.id);
          setStems(stemsResult.stems);
        }
      }
    }
  }, []);

  useEffect(() => {
    if (!configured) return;
    const supabase = getSupabase();
    if (!supabase) return;
    let cancelled = false;
    supabase.auth.getSession().then(async ({ data }) => {
      if (cancelled) return;
      setSignedIn(Boolean(data.session));
      if (data.session) {
        setJobsLoading(true);
        try {
          await refresh();
        } catch (err) {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : "Your jobs could not be loaded.");
          }
        } finally {
          if (!cancelled) setJobsLoading(false);
        }
      }
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setSignedIn(Boolean(session));
      if (!session) {
        setJobs([]);
        setSelectedJob(null);
        setStems([]);
        setBalance(null);
      }
    });
    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, [configured, refresh]);

  // Poll while any job is active; states come from the API, never invented.
  const hasActiveJob = jobs.some(isActiveJob);
  useEffect(() => {
    if (!configured || !signedIn || !hasActiveJob) return;
    const timer = window.setInterval(() => {
      refresh().catch(() => undefined);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [configured, signedIn, hasActiveJob, refresh]);

  async function selectJob(job: Job) {
    setSelectedJob(job);
    setStems([]);
    setError(null);
    if (job.status === "completed") {
      try {
        const result = await api.stems(job.id);
        setStems(result.stems);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Stems could not be loaded.");
      }
    }
  }

  const estimate =
    selected?.durationSeconds != null ? creditCost(selected.durationSeconds, mode) : null;
  const canSubmit = configured && signedIn === true && selected !== null &&
    selected.durationSeconds !== null && !submitting;

  async function submit() {
    if (!selected || selected.durationSeconds === null) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const presign = await api.presignUpload({
        file_name: selected.file.name,
        content_type: selected.file.type || "application/octet-stream",
        size_bytes: selected.file.size,
        duration_seconds: selected.durationSeconds,
      });
      await uploadFileBytes(presign.upload_url, selected.file);
      await api.completeUpload({
        source_key: presign.source_key,
        file_name: selected.file.name,
        size_bytes: selected.file.size,
        duration_seconds: selected.durationSeconds,
      });
      const result = await api.createJob({
        source_key: presign.source_key,
        original_filename: selected.file.name,
        duration_seconds: selected.durationSeconds,
        mode,
        idempotency_key: crypto.randomUUID(),
      });
      setNotice(
        result.warning ??
          `Job queued. ${result.credit_cost ?? estimate} credits are reserved and will only be spent if real stems are produced.`,
      );
      setSelected(null);
      await refresh();
      await selectJob(result.job);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The job could not be submitted.");
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelSelected() {
    if (!selectedJob) return;
    setError(null);
    try {
      const result = await api.cancelJob(selectedJob.id);
      setSelectedJob(result.job);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The job could not be cancelled.");
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Workspace</h1>
          <p className="mt-2 max-w-2xl leading-relaxed text-muted">
            Upload a track, choose two-stem or four-stem separation, then
            listen to and download the stems when the job completes.
          </p>
        </div>
        <Link
          href="/billing"
          className="flex items-center gap-2 rounded-xl border border-border bg-surface px-4 py-3 transition-colors hover:border-muted"
        >
          <Coins className="h-4 w-4 text-muted" aria-hidden="true" />
          <span className="text-sm">
            <span className="block font-medium">Credits</span>
            <span className="tnum block text-muted">
              {!configured
                ? "Not configured yet"
                : signedIn
                  ? balance
                    ? `${balance.available} available${balance.reserved ? ` · ${balance.reserved} reserved` : ""}`
                    : "Loading…"
                  : "Sign in to see your balance"}
            </span>
          </span>
        </Link>
      </div>

      {!configured ? (
        <Banner title="Not connected yet">
          {[
            !authConfigured ? "Sign-in (Supabase)" : null,
            !apiConfigured ? "the Stemlysis API" : null,
          ].filter(Boolean).join(" and ")}{" "}
          {(!authConfigured && !apiConfigured) ? "are" : "is"} not configured on
          this deployment, so no file can be uploaded and no job can run here
          yet. The upload and mode selection below only preview the flow.
        </Banner>
      ) : signedIn === false ? (
        <Banner title="Sign in to run a separation">
          Jobs, credits and stems belong to your account.{" "}
          <Link className="text-vocals hover:underline" href="/auth/sign-in">Sign in</Link>{" "}
          or <Link className="text-vocals hover:underline" href="/auth/sign-up">create an account</Link>.
        </Banner>
      ) : mock ? (
        <Banner title="Dev mock mode">
          The API is running with its dev mock store. Jobs and balances here
          are mock data, no file is stored, and no separation will run.
        </Banner>
      ) : null}

      <div className="mt-8 grid gap-8 lg:grid-cols-5">
        <div className="space-y-8 lg:col-span-3">
          <section aria-labelledby="upload-heading">
            <h2 id="upload-heading" className="text-lg font-semibold">Upload</h2>
            <div className="mt-3">
              <UploadZone selected={selected} onSelect={setSelected} onError={setError} error={null} />
            </div>
          </section>

          <ModeSelector value={mode} onChange={setMode} />

          <section aria-labelledby="usage-heading" className="rounded-xl border border-border bg-surface p-5">
            <h2 id="usage-heading" className="text-lg font-semibold">Usage estimate</h2>
            <p className="tnum mt-2 text-sm leading-relaxed text-muted">
              {estimate !== null
                ? `This job will reserve ${estimate} credits (${mode}). Credits are spent only if real stems are produced, and returned if the job fails on our side. Credit rates are provisional until processing costs are measured; no money price is shown here.`
                : "Select a track with a readable duration to see how many credits the job will reserve. No money price is shown until processing costs are measured."}
            </p>
          </section>

          <div>
            <button
              type="button" disabled={!canSubmit} onClick={() => void submit()}
              aria-disabled={!canSubmit}
              className="inline-flex items-center gap-2 rounded-md bg-text px-5 py-3 font-medium text-background transition-colors hover:bg-white disabled:cursor-not-allowed disabled:bg-surface-raised disabled:text-muted disabled:ring-1 disabled:ring-border"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              {submitting ? "Submitting…" : "Submit separation job"}
            </button>
            <p className="mt-2 text-sm text-muted">
              {!configured
                ? "Submit stays disabled until sign-in and the API are configured."
                : !signedIn
                  ? "Sign in first, then submit."
                  : !selected
                    ? "Select a file first."
                    : selected.durationSeconds === null
                      ? "This file's duration could not be read, so its credit cost cannot be estimated. Try another file."
                      : "Your file uploads to private storage, then the job is queued for the separation worker."}
            </p>
            {notice ? <p role="status" className="mt-3 text-sm text-bass">{notice}</p> : null}
            {error ? <p role="alert" className="mt-3 text-sm text-other">{error}</p> : null}
          </div>

          {selectedJob ? (
            <section aria-labelledby="result-heading" className="rounded-xl border border-border bg-surface p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 id="result-heading" className="text-lg font-semibold">
                    {selectedJob.original_filename}
                  </h2>
                  <p className="tnum mt-1 text-sm text-muted">
                    {jobStatusLabel(selectedJob.status)} · {selectedJob.mode} ·{" "}
                    {selectedJob.reserved_credits} credits
                  </p>
                </div>
                {selectedJob.status === "queued" || selectedJob.status === "uploaded" ? (
                  <button
                    type="button" onClick={() => void cancelSelected()}
                    className="rounded-md border border-border px-3 py-2 text-sm text-muted transition-colors hover:border-muted hover:text-text"
                  >
                    Cancel job
                  </button>
                ) : null}
              </div>
              {selectedJob.error_message ? (
                <p className="mt-3 text-sm text-other">{selectedJob.error_message}</p>
              ) : null}
              <div className="mt-4">
                {selectedJob.status === "completed" ? (
                  <StemPlayer stems={stems} jobId={selectedJob.id} />
                ) : isActiveJob(selectedJob) ? (
                  <p className="text-sm text-muted" role="status">
                    This job is {selectedJob.status}. This page checks the API
                    every few seconds and will show the stems here when they
                    are ready. No progress percentage is shown, because the
                    worker does not report one yet.
                  </p>
                ) : (
                  <p className="text-sm text-muted">
                    No stems were produced for this job.
                  </p>
                )}
              </div>
            </section>
          ) : null}
        </div>

        <div className="lg:col-span-2">
          <JobQueue
            jobs={jobs}
            selectedJobId={selectedJob?.id ?? null}
            onSelect={(job) => void selectJob(job)}
            configured={configured && signedIn === true}
            loading={jobsLoading}
          />
        </div>
      </div>
    </div>
  );
}

function Banner({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-6 flex items-start gap-3 rounded-xl border border-other/40 bg-surface p-4">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-other" aria-hidden="true" />
      <div>
        <p className="font-medium">{title}</p>
        <p className="mt-1 text-sm leading-relaxed text-muted">{children}</p>
      </div>
    </div>
  );
}
