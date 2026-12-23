"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authConfigured } from "@/lib/config";
import { getSupabase } from "@/lib/supabase";

/** Handles Supabase email confirmation / recovery redirects. */
export default function AuthCallbackPage() {
  const router = useRouter();
  const [message, setMessage] = useState(
    authConfigured ? "Finishing sign-in…" : "Sign-in is not configured yet on this deployment.",
  );

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return;
    const code = new URLSearchParams(window.location.search).get("code");
    const finish = async () => {
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) {
          setMessage("That sign-in link could not be used. Request a new one and try again.");
          return;
        }
      }
      const { data } = await supabase.auth.getSession();
      if (data.session) {
        router.replace("/workspace");
      } else {
        setMessage("No session was found from that link. Sign in to continue.");
      }
    };
    void finish();
  }, [router]);

  return (
    <div className="mx-auto w-full max-w-md px-4 py-14 text-center sm:px-6">
      <h1 className="text-2xl font-semibold tracking-tight">Stemlysis</h1>
      <p className="mt-3 leading-relaxed text-muted" role="status">{message}</p>
      <p className="mt-6 text-sm">
        <Link className="text-vocals hover:underline" href="/auth/sign-in">Go to sign in</Link>
      </p>
    </div>
  );
}
