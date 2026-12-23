/**
 * Public frontend configuration. Only NEXT_PUBLIC_ values reach the
 * browser. Missing values mean "not configured yet" and the UI says
 * so plainly instead of pretending a service is connected.
 */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL ?? "").replace(/\/$/, "");

export const authConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
export const apiConfigured = Boolean(API_BASE_URL);
