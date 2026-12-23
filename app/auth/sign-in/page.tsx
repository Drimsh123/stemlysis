import type { Metadata } from "next";
import AuthForm from "@/app/components/auth-form";

export const metadata: Metadata = { title: "Sign in — Stemlysis" };

export default function SignInPage() {
  return <AuthForm mode="sign-in" />;
}
