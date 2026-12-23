"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Coins } from "lucide-react";
import { api, type CreditPack, type LedgerEntry, type Payment } from "@/lib/api";
import { apiConfigured, authConfigured } from "@/lib/config";
import { getSupabase } from "@/lib/supabase";

/**
 * Credits and payments (Phase 6). Packs come from API config; no pack
 * and no price is invented here. When Paystack is not configured the
 * API says payments are not live and buying stays disabled.
 */
export default function BillingPanel() {
  const [signedIn, setSignedIn] = useState<boolean | null>(
    authConfigured && apiConfigured ? null : false,
  );
  const [balance, setBalance] = useState<{ available: number; reserved: number } | null>(null);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [packs, setPacks] = useState<CreditPack[]>([]);
  const [paymentsLive, setPaymentsLive] = useState(false);
  const [paymentsNote, setPaymentsNote] = useState<string | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyPack, setBusyPack] = useState<string | null>(null);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase || !apiConfigured) return;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) {
        setSignedIn(false);
        return;
      }
      setSignedIn(true);
      try {
        const [credits, ledgerResult, packsResult, paymentsResult] = await Promise.all([
          api.credits(), api.ledger(), api.packs(), api.payments(),
        ]);
        setBalance({ available: credits.available_balance, reserved: credits.reserved_balance });
        setLedger(ledgerResult.entries);
        setPacks(packsResult.packs);
        setPaymentsLive(packsResult.live);
        setPaymentsNote(packsResult.note);
        setPayments(paymentsResult.payments);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Credits could not be loaded.");
      }
    });
  }, []);

  if (!authConfigured || !apiConfigured) {
    return (
      <Notice title="Credits are not configured yet">
        Sign-in and the Stemlysis API are not connected on this deployment, so
        no balance, credit pack or payment can be shown or bought here yet.
      </Notice>
    );
  }
  if (signedIn === null) return <p className="text-muted" role="status">Loading credits…</p>;
  if (!signedIn) {
    return (
      <Notice title="Sign in to see your credits">
        Your balance, credit history and payments are tied to your account.{" "}
        <Link className="text-vocals hover:underline" href="/auth/sign-in">Sign in</Link>
      </Notice>
    );
  }

  async function buy(pack: CreditPack) {
    setBusyPack(pack.id);
    setError(null);
    try {
      const result = await api.initializePayment(pack.id);
      window.location.assign(result.authorization_url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Checkout could not be started.");
      setBusyPack(null);
    }
  }

  return (
    <div className="space-y-8">
      <section className="rounded-xl border border-border bg-surface p-5" aria-labelledby="balance-heading">
        <h2 id="balance-heading" className="flex items-center gap-2 text-lg font-semibold">
          <Coins className="h-5 w-5 text-vocals" aria-hidden="true" /> Your credits
        </h2>
        {balance ? (
          <p className="tnum mt-2 text-muted">
            <span className="text-2xl font-semibold text-text">{balance.available}</span> available
            {balance.reserved > 0 ? <> · {balance.reserved} reserved by running jobs</> : null}
          </p>
        ) : (
          <p className="mt-2 text-muted">Balance could not be loaded.</p>
        )}
        <p className="mt-2 text-sm text-muted">
          Credits are reserved when a job starts, spent only when real stems are
          produced, and returned if a job fails on our side.
        </p>
      </section>

      <section aria-labelledby="packs-heading">
        <h2 id="packs-heading" className="text-lg font-semibold">Credit packs</h2>
        {!paymentsLive ? (
          <div className="mt-3 flex items-start gap-3 rounded-xl border border-other/40 bg-surface p-4">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-other" aria-hidden="true" />
            <p className="text-sm leading-relaxed text-muted">
              {paymentsNote ?? "Payments are not live yet. No pack can be bought until Paystack and pack pricing are configured."}
            </p>
          </div>
        ) : null}
        {packs.length === 0 ? (
          <p className="mt-3 text-sm text-muted">
            No credit packs are configured, and no price is published until
            processing costs have been measured.
          </p>
        ) : (
          <ul className="mt-3 grid gap-3 sm:grid-cols-3">
            {packs.map((pack) => (
              <li key={pack.id} className="rounded-xl border border-border bg-surface p-4">
                <p className="tnum font-semibold">{pack.credits} credits</p>
                <p className="tnum mt-1 text-sm text-muted">
                  {pack.currency} {(pack.amount_minor / 100).toLocaleString()}
                </p>
                <button
                  type="button" disabled={!paymentsLive || busyPack === pack.id}
                  onClick={() => void buy(pack)}
                  className="mt-3 w-full rounded-md bg-text px-4 py-2.5 text-sm font-medium text-background transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busyPack === pack.id ? "Opening checkout…" : paymentsLive ? "Buy credits" : "Not live yet"}
                </button>
              </li>
            ))}
          </ul>
        )}
        {error ? <p role="alert" className="mt-3 text-sm text-other">{error}</p> : null}
      </section>

      <section aria-labelledby="payments-heading">
        <h2 id="payments-heading" className="text-lg font-semibold">Payment history</h2>
        {payments.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No payments yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-surface">
            {payments.map((payment) => (
              <li key={payment.id} className="tnum flex flex-wrap justify-between gap-2 px-4 py-3 text-sm">
                <span>{payment.credits} credits · {payment.currency} {(payment.amount_minor / 100).toLocaleString()}</span>
                <span className="text-muted">{payment.status} · {payment.created_at ? new Date(payment.created_at).toLocaleDateString() : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="ledger-heading">
        <h2 id="ledger-heading" className="text-lg font-semibold">Credit history</h2>
        {ledger.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No credit movements yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-surface">
            {ledger.map((entry) => (
              <li key={entry.id} className="tnum flex flex-wrap justify-between gap-2 px-4 py-3 text-sm">
                <span className="capitalize">{entry.entry_type}</span>
                <span className="text-muted">
                  {entry.amount} credits · {entry.created_at ? new Date(entry.created_at).toLocaleString() : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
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
