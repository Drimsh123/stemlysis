import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { AudioWaveform } from "lucide-react";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Stemlysis — AI Audio Processing",
  description:
    "Stemlysis separates a mixed track into vocals, drums, bass and other stems, so you can listen to each part and download it. Browser-based, honest about what it can do.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-background text-text">
        <header className="border-b border-border">
          <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
            <Link href="/" className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-surface-raised text-vocals ring-1 ring-border">
                <AudioWaveform className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="text-lg font-semibold tracking-tight">
                Stemlysis
              </span>
              <span className="hidden rounded-full border border-border bg-surface px-2 py-0.5 text-xs text-muted sm:inline">
                Phase 1 prototype
              </span>
            </Link>
            <nav className="flex items-center gap-1 text-sm" aria-label="Main">
              <Link
                href="/#how-it-works"
                className="rounded-md px-3 py-2 text-muted transition-colors hover:bg-surface hover:text-text"
              >
                How it works
              </Link>
              <Link
                href="/#pricing"
                className="rounded-md px-3 py-2 text-muted transition-colors hover:bg-surface hover:text-text"
              >
                Pricing
              </Link>
              <Link
                href="/workspace"
                className="ml-1 rounded-md bg-text px-3.5 py-2 font-medium text-background transition-colors hover:bg-white"
              >
                Open workspace
              </Link>
            </nav>
          </div>
        </header>

        <main className="flex flex-1 flex-col">{children}</main>

        <footer className="border-t border-border">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-4 py-6 text-sm text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p>Stemlysis — AI audio processing. Working baseline, version 2.0.</p>
            <p>
              Only upload audio you have the rights to process. Separation
              quality varies by source material.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
