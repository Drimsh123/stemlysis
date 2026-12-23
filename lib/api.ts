import { API_BASE_URL, apiConfigured } from "@/lib/config";
import { getAccessToken } from "@/lib/supabase";
import type { Job, Stem } from "@/lib/jobs";
import type { SeparationMode } from "@/lib/stems";

export class ApiError extends Error {
  status: number;
  code: string | null;
  constructor(message: string, status: number, code: string | null = null) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!apiConfigured) {
    throw new ApiError(
      "The Stemlysis API is not configured yet, so this cannot run.",
      0,
      "api_not_configured",
    );
  }
  const token = await getAccessToken();
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError(
      "The Stemlysis API could not be reached. Check that it is running and try again.",
      0,
      "api_unreachable",
    );
  }
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new ApiError(
      typeof data.detail === "string" ? data.detail : "The request failed.",
      response.status,
      typeof data.code === "string" ? data.code : null,
    );
  }
  return data as T;
}

export interface CreditsResponse {
  available_balance: number;
  reserved_balance: number;
  mock: boolean;
  note: string;
}

export interface LedgerEntry {
  id: string;
  entry_type: string;
  amount: number;
  created_at: string | null;
}

export interface CreditPack {
  id: string;
  credits: number;
  amount_minor: number;
  currency: string;
}

export interface Payment {
  id: string;
  provider_reference: string;
  pack_id: string | null;
  credits: number;
  amount_minor: number;
  currency: string;
  status: string;
  created_at: string | null;
}

export const api = {
  credits: () => apiFetch<CreditsResponse>("/api/v1/credits"),
  ledger: () =>
    apiFetch<{ entries: LedgerEntry[]; mock: boolean }>("/api/v1/credits/ledger"),
  jobs: () => apiFetch<{ jobs: Job[]; mock: boolean }>("/api/v1/jobs"),
  job: (id: string) => apiFetch<{ job: Job; mock: boolean }>(`/api/v1/jobs/${id}`),
  stems: (jobId: string) =>
    apiFetch<{ stems: Stem[]; mock: boolean }>(`/api/v1/jobs/${jobId}/stems`),
  presignUpload: (body: {
    file_name: string;
    content_type: string;
    size_bytes: number;
    duration_seconds: number | null;
  }) =>
    apiFetch<{ source_key: string; upload_url: string; mock: boolean; warning: string | null }>(
      "/api/v1/uploads/presign",
      { method: "POST", body: JSON.stringify(body) },
    ),
  completeUpload: (body: {
    source_key: string;
    file_name: string;
    size_bytes: number;
    duration_seconds: number | null;
  }) =>
    apiFetch<{ source_key: string; verified: boolean; mock: boolean; warning?: string }>(
      "/api/v1/uploads/complete",
      { method: "POST", body: JSON.stringify(body) },
    ),
  createJob: (body: {
    source_key: string;
    original_filename: string;
    duration_seconds: number;
    mode: SeparationMode;
    idempotency_key: string;
  }) =>
    apiFetch<{ job: Job; credit_cost?: number; mock: boolean; warning: string | null }>(
      "/api/v1/jobs",
      { method: "POST", body: JSON.stringify(body) },
    ),
  cancelJob: (id: string) =>
    apiFetch<{ job: Job }>(`/api/v1/jobs/${id}/cancel`, { method: "POST", body: "{}" }),
  stemDownload: (stemId: string) =>
    apiFetch<{ url: string; expires_in_seconds: number; mock: boolean }>(
      `/api/v1/stems/${stemId}/download`,
      { method: "POST", body: "{}" },
    ),
  jobZip: (jobId: string) =>
    apiFetch<{ url: string; expires_in_seconds: number; mock: boolean }>(
      `/api/v1/jobs/${jobId}/zip`,
      { method: "POST", body: "{}" },
    ),
  packs: () =>
    apiFetch<{ packs: CreditPack[]; live: boolean; note: string | null }>(
      "/api/v1/payments/packs",
    ),
  payments: () => apiFetch<{ payments: Payment[]; mock: boolean }>("/api/v1/payments"),
  initializePayment: (packId: string) =>
    apiFetch<{ authorization_url: string; reference: string }>(
      "/api/v1/payments/initialize",
      { method: "POST", body: JSON.stringify({ pack_id: packId }) },
    ),
  adminJobs: () => apiFetch<{ jobs: Job[]; mock: boolean }>("/api/v1/admin/jobs"),
};

/** Upload the file bytes straight to storage with the presigned URL. */
export async function uploadFileBytes(uploadUrl: string, file: File): Promise<void> {
  if (uploadUrl.startsWith("mock://")) {
    throw new ApiError(
      "Dev mock upload URL: no file was stored, so no real job can run from it.",
      0,
      "mock_upload",
    );
  }
  const response = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": file.type || "application/octet-stream" },
    body: file,
  });
  if (!response.ok) {
    throw new ApiError("The file upload to storage failed. Try again.", response.status);
  }
}
