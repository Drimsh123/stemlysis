import type { Metadata } from "next";
import BillingPanel from "@/app/components/billing-panel";

export const metadata: Metadata = { title: "Credits — Stemlysis" };

export default function BillingPage() {
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight">Credits</h1>
      <p className="mt-2 max-w-2xl leading-relaxed text-muted">
        Credits pay for separation jobs. They are only spent when a job
        produces real stems.
      </p>
      <div className="mt-8">
        <BillingPanel />
      </div>
    </div>
  );
}
