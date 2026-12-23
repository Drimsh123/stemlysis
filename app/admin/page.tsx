import type { Metadata } from "next";
import AdminPanel from "@/app/components/admin-panel";

export const metadata: Metadata = { title: "Admin — Stemlysis" };

export default function AdminPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight">Admin</h1>
      <p className="mt-2 max-w-2xl leading-relaxed text-muted">
        Job operations for administrators. Access is checked by the API
        against your account role.
      </p>
      <div className="mt-8">
        <AdminPanel />
      </div>
    </div>
  );
}
