"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { ApiError, api } from "@/lib/api";
import { apiConfigured, authConfigured } from "@/lib/config";
import { jobStatusLabel, type Job } from "@/lib/jobs";
import { getSupabase } from "@/lib/supabase";

/**
 * Admin operations view (FR-028). The API enforces the admin role
 * server-side; this page only renders what it is allowed to see and
 * says plainly when auth/API/admin access is not configured.
 */
export default function AdminPanel() {
  const [state, setState] = useState<"loading" | "not-configured" | "signed-out" | "forbidden" | "ready" | "error">(
    authConfigured && apiConfigured ? "loading" : "not-configured",
  );
  const [jobs, setJobs] = useState<Job[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authConfigured || !apiConfigured) return;
    const supabase = getSupabase();
    if (!supabase) return;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) {
        setState("signed-out");
        return;
      }
      try {
        const result = await api.adminJobs();
        setJobs(result.jobs);
        setState("ready");
      } catch (err) {
        if (err instanceof ApiError && err.status === 403) {
          setState("forbidden");
        } else {
          setError(err instanceof Error ? err.message : "Admin data could not be loaded.");
          setState("error");
        }
      }
    });
  }, []);

  if (state === "loading") return <p className="text-muted" role="status">Loading admin view…</p>;
  if (state === "not-configured") {
    return <Notice title="Admin is not configured yet">
      Sign-in and the Stemlysis API are not connected on this deployment, so
      there is no admin view to show.
    </Notice>;
  }
  if (state === "signed-out") {
    return <Notice title="Sign in as an admin">
      This page needs an admin account. <Link className="text-vocals hover:underline" href="/auth/sign-in">Sign in</Link>
    </Notice>;
  }
  if (state === "forbidden") {
    return <Notice title="Admin access required">
      Your account does not have the admin role, so job operations data is not shown.
    </Notice>;
  }
  if (state === "error") {
    return <Notice title="Admin data could not be loaded">{error}</Notice>;
  }

  const counts = jobs.reduce<Record<string, number>>((acc, job) => {
    acc[job.status] = (acc[job.status] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      <p className="tnum text-sm text-muted">
        {jobs.length} recent jobs
        {Object.entries(counts).map(([status, count]) => ` · ${count} ${status}`).join("")}
      </p>
      {jobs.length === 0 ? (
        <p className="text-sm text-muted">No jobs have been created yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface">
          <table className="w-full min-w-160 text-left text-sm">
            <thead>
              <tr className="border-b border-border text-muted">
                <th className="px-4 py-3 font-medium">Track</th>
                <th className="px-4 py-3 font-medium">Mode</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Credits</th>
                <th className="px-4 py-3 font-medium">Created</th>
                <th className="px-4 py-3 font-medium">Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {jobs.map((job) => (
                <tr key={job.id}>
                  <td className="max-w-56 truncate px-4 py-3">{job.original_filename}</td>
                  <td className="px-4 py-3">{job.mode}</td>
                  <td className="px-4 py-3">{jobStatusLabel(job.status)}</td>
                  <td className="tnum px-4 py-3">{job.reserved_credits}</td>
                  <td className="tnum px-4 py-3 text-muted">
                    {job.created_at ? new Date(job.created_at).toLocaleString() : "—"}
                  </td>
                  <td className="px-4 py-3 text-other">{job.error_code ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-other/40 bg-surface p-4">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-other" aria-hidden="true" />
      <div>
        <p className="font-medium">{title}</p>
        <p className="mt-1 text-sm leading-relaxed text-muted">{children}</p>
      </div>
    </div>
  );
}
