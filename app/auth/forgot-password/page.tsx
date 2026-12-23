import type { Metadata } from "next";
import AuthForm from "@/app/components/auth-form";

export const metadata: Metadata = { title: "Reset your password — Stemlysis" };

export default function ForgotPasswordPage() {
  return <AuthForm mode="forgot-password" />;
}
