import type { Metadata } from "next";
import WorkspaceShell from "@/app/components/workspace-shell";

export const metadata: Metadata = {
  title: "Workspace — Stemlysis",
  description:
    "Stemlysis workspace: upload an audio file, choose two-stem or four-stem separation, track jobs, and download your stems.",
};

export default function WorkspacePage() {
  return <WorkspaceShell />;
}
