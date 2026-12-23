"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { authConfigured } from "@/lib/config";
import { getSupabase } from "@/lib/supabase";

export type AuthMode = "sign-in" | "sign-up" | "forgot-password";

const COPY: Record<AuthMode, { title: string; action: string; blurb: string }> = {
  "sign-in": {
    title: "Sign in",
    action: "Sign in",
    blurb: "Sign in to upload a track, run a separation job and download your stems.",
  },
  "sign-up": {
    title: "Create your account",
    action: "Create account",
    blurb: "Create an account to upload a track and separate it into stems.",
  },
  "forgot-password": {
    title: "Reset your password",
    action: "Send reset link",
    blurb: "Enter your account email and we will send a password reset link.",
  },
};

export default function AuthForm({ mode }: { mode: AuthMode }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const copy = COPY[mode];

  if (!authConfigured) {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-14 sm:px-6">
        <h1 className="text-3xl font-semibold tracking-tight">{copy.title}</h1>
        <div className="mt-6 flex items-start gap-3 rounded-xl border border-other/40 bg-surface p-4">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-other" aria-hidden="true" />
          <div>
            <p className="font-medium">Sign-in is not configured yet</p>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              Auth is not connected on this deployment, so no account can be
              created or signed into here yet. Nobody is signed in.
            </p>
          </div>
        </div>
      </div>
    );
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const supabase = getSupabase();
    if (!supabase) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (mode === "sign-in") {
        const { error: err } = await supabase.auth.signInWithPassword({ email, password });
        if (err) throw err;
        router.push("/workspace");
        router.refresh();
      } else if (mode === "sign-up") {
        const { data, error: err } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
        });
        if (err) throw err;
        if (data.session) {
          router.push("/workspace");
          router.refresh();
        } else {
          setNotice("Check your email to confirm your account, then sign in.");
        }
      } else {
        const { error: err } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/auth/callback`,
        });
        if (err) throw err;
        setNotice("If that email has an account, a password reset link is on its way.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md px-4 py-14 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight">{copy.title}</h1>
      <p className="mt-2 leading-relaxed text-muted">{copy.blurb}</p>
      <form onSubmit={onSubmit} className="mt-8 space-y-4">
        <div>
          <label htmlFor="email" className="text-sm font-medium">Email</label>
          <input
            id="email" type="email" autoComplete="email" required value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1.5 w-full rounded-md border border-border bg-surface px-3.5 py-2.5 text-text outline-none focus:border-vocals"
          />
        </div>
        {mode !== "forgot-password" ? (
          <div>
            <label htmlFor="password" className="text-sm font-medium">Password</label>
            <input
              id="password" type="password" required minLength={8} value={password}
              autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1.5 w-full rounded-md border border-border bg-surface px-3.5 py-2.5 text-text outline-none focus:border-vocals"
            />
          </div>
        ) : null}
        {error ? <p role="alert" className="text-sm text-other">{error}</p> : null}
        {notice ? <p role="status" className="text-sm text-bass">{notice}</p> : null}
        <button
          type="submit" disabled={busy}
          className="w-full rounded-md bg-text px-5 py-3 font-medium text-background transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? "Working…" : copy.action}
        </button>
      </form>
      <div className="mt-6 space-y-2 text-sm text-muted">
        {mode === "sign-in" ? (
          <>
            <p>New to Stemlysis? <Link className="text-vocals hover:underline" href="/auth/sign-up">Create an account</Link></p>
            <p><Link className="text-vocals hover:underline" href="/auth/forgot-password">Forgot your password?</Link></p>
          </>
        ) : null}
        {mode !== "sign-in" ? (
          <p>Already have an account? <Link className="text-vocals hover:underline" href="/auth/sign-in">Sign in</Link></p>
        ) : null}
      </div>
    </div>
  );
}
