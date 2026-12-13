import { Inbox } from "lucide-react";

/** Job queue / recent jobs. Phase 1 has no backend, so there are no
 *  jobs to list and none are invented. The states below are the real
 *  state model from FR-013, shown so the empty state is honest about
 *  what a job will look like once Phase 2 and 3 exist. */
const JOB_STATES = [
  "uploaded",
  "queued",
  "processing",
  "completed",
  "failed",
  "cancelled",
] as const;

export default function JobQueue() {
  return (
    <section aria-labelledby="jobs-heading">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="jobs-heading" className="text-lg font-semibold">
          Recent jobs
        </h2>
        <span className="tnum text-sm text-muted">0 jobs</span>
      </div>
      <div className="mt-3 rounded-xl border border-border bg-surface p-6 text-center">
        <Inbox className="mx-auto h-6 w-6 text-muted" aria-hidden="true" />
        <p className="mt-3 font-medium">No jobs yet</p>
        <p className="mx-auto mt-1 max-w-md text-sm leading-relaxed text-muted">
          When sign-in, upload and the processing worker are connected, your
          jobs will appear here with their true state and a link to their
          stems. Nothing is shown here until a real job exists.
        </p>
      </div>
      <p className="mt-3 text-sm text-muted">
        Job states: {JOB_STATES.join(" · ")}. A percentage is only shown when
        the worker can report meaningful progress.
      </p>
    </section>
  );
}
