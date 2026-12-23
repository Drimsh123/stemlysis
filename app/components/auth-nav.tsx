"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authConfigured } from "@/lib/config";
import { getSupabase } from "@/lib/supabase";

/** Header auth state. Shows "Sign in" unless a real Supabase session exists. */
export default function AuthNav() {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [checked, setChecked] = useState(!authConfigured);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setEmail(data.session?.user.email ?? null);
      setChecked(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setEmail(session?.user.email ?? null);
      setChecked(true);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  if (!authConfigured || !checked || !email) {
    return (
      <Link href="/auth/sign-in" className="rounded-md px-3 py-2 text-muted transition-colors hover:bg-surface hover:text-text">
        Sign in
      </Link>
    );
  }

  return (
    <span className="flex items-center gap-1">
      <Link href="/billing" className="rounded-md px-3 py-2 text-muted transition-colors hover:bg-surface hover:text-text">
        Credits
      </Link>
      <span className="hidden max-w-40 truncate px-1 text-muted md:inline" title={email}>{email}</span>
      <button
        type="button"
        className="rounded-md px-3 py-2 text-muted transition-colors hover:bg-surface hover:text-text"
        onClick={async () => {
          await getSupabase()?.auth.signOut();
          setEmail(null);
          router.push("/");
          router.refresh();
        }}
      >
        Sign out
      </button>
    </span>
  );
}
