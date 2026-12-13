import type { Metadata } from "next";
import WorkspaceShell from "@/app/components/workspace-shell";

export const metadata: Metadata = {
  title: "Workspace — Stemlysis",
  description:
    "Stemlysis workspace: upload an audio file, choose two-stem or four-stem separation, and track jobs. Prototype — submitting a job is not connected yet.",
};

export default function WorkspacePage() {
  return <WorkspaceShell />;
}
