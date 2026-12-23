import type { SeparationMode, StemId } from "@/lib/stems";

export type JobStatus =
  | "uploaded"
  | "queued"
  | "processing"
  | "completed"
  | "failed"
  | "cancelled";

export interface Job {
  id: string;
  original_filename: string;
  duration_seconds: number | null;
  mode: SeparationMode;
  model_id: string | null;
  status: JobStatus;
  reserved_credits: number;
  error_code: string | null;
  error_message: string | null;
  expires_at: string | null;
  completed_at: string | null;
  created_at: string | null;
  updated_at: string | null;
  user_id?: string;
}

export interface Stem {
  id: string;
  job_id: string;
  stem_type: StemId;
  duration_seconds: number | null;
  size_bytes: number | null;
  codec: string | null;
  expires_at: string | null;
  created_at: string | null;
  expired: boolean;
}

export const ACTIVE_JOB_STATUSES: JobStatus[] = ["uploaded", "queued", "processing"];

export function isActiveJob(job: Job): boolean {
  return ACTIVE_JOB_STATUSES.includes(job.status);
}

export function jobStatusLabel(status: JobStatus): string {
  return status.charAt(0).toUpperCase() + status.slice(1);
}
