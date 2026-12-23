"use client";

import { Inbox } from "lucide-react";
import { jobStatusLabel, type Job } from "@/lib/jobs";
import { formatDuration } from "@/lib/stems";

interface JobQueueProps {
  jobs: Job[];
  selectedJobId: string | null;
  onSelect: (job: Job) => void;
  configured: boolean;
  loading: boolean;
}

/** Recent jobs / job history with truthful states (FR-013, FR-021). */
export default function JobQueue({ jobs, selectedJobId, onSelect, configured, loading }: JobQueueProps) {
  return (
    <section aria-labelledby="jobs-heading">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="jobs-heading" className="text-lg font-semibold">Recent jobs</h2>
        <span className="tnum text-sm text-muted">
          {jobs.length} {jobs.length === 1 ? "job" : "jobs"}
        </span>
      </div>
      <div className="mt-3 rounded-xl border border-border bg-surface">
        {!configured ? (
          <div className="p-6 text-center">
            <Inbox className="mx-auto h-6 w-6 text-muted" aria-hidden="true" />
            <p className="mt-3 font-medium">Jobs are not connected yet</p>
            <p className="mx-auto mt-1 max-w-md text-sm leading-relaxed text-muted">
              Sign-in and the Stemlysis API are not configured on this
              deployment, so there is no job history to show.
            </p>
          </div>
        ) : loading ? (
          <p className="p-6 text-center text-sm text-muted" role="status">Loading your jobs…</p>
        ) : jobs.length === 0 ? (
          <div className="p-6 text-center">
            <Inbox className="mx-auto h-6 w-6 text-muted" aria-hidden="true" />
            <p className="mt-3 font-medium">No jobs yet</p>
            <p className="mx-auto mt-1 max-w-md text-sm leading-relaxed text-muted">
              Your separation jobs will appear here with their true state.
              Nothing is shown here until a real job exists.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {jobs.map((job) => {
              const expired = job.expires_at !== null && job.expires_at < new Date().toISOString();
              return (
                <li key={job.id}>
                  <button
                    type="button" onClick={() => onSelect(job)}
                    aria-current={selectedJobId === job.id ? "true" : undefined}
                    className={`w-full px-4 py-3 text-left transition-colors hover:bg-surface-raised ${
                      selectedJobId === job.id ? "bg-surface-raised" : ""
                    }`}
                  >
                    <span className="flex items-center justify-between gap-3">
                      <span className="min-w-0 truncate font-medium">{job.original_filename}</span>
                      <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-xs text-muted">
                        {jobStatusLabel(job.status)}
                      </span>
                    </span>
                    <span className="tnum mt-1 block text-xs text-muted">
                      {job.mode} · {formatDuration(job.duration_seconds)} · {job.reserved_credits} credits
                      {job.created_at ? ` · ${new Date(job.created_at).toLocaleString()}` : ""}
                      {job.status === "completed" ? (expired ? " · stems expired" : " · stems retained") : ""}
                    </span>
                    {job.error_message ? (
                      <span className="mt-1 block text-xs text-other">{job.error_message}</span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <p className="mt-3 text-sm text-muted">
        Job states: uploaded · queued · processing · completed · failed · cancelled.
        A percentage is only shown when the worker can report meaningful progress,
        so no percentage is shown here.
      </p>
    </section>
  );
}
