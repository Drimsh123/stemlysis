/**
 * Stemlysis shared definitions — Phase 1.
 *
 * Source: BRD/PRD/FRD/TRD v2.0 (30 November 2026).
 * - FR-005: candidate formats are MP3, WAV, FLAC, M4A/AAC and OGG.
 *   Final support depends on FFmpeg / model compatibility, so the
 *   list below is the candidate list, not a launch guarantee.
 * - FR-009: only two-stem and four-stem modes in the MVP.
 * - Limits (max file size and duration), the credit formula and the
 *   free allowance are NOT set yet. They are set after model and
 *   storage benchmarking (doc: "Project decisions to keep explicit").
 *   Nothing here invents a limit.
 */

export type StemId = "vocals" | "drums" | "bass" | "other" | "instrumental";

export interface StemDefinition {
  id: StemId;
  label: string;
  /** Tailwind colour class for the stem dot / chip. */
  dotClass: string;
  description: string;
}

export const STEMS: Record<StemId, StemDefinition> = {
  vocals: {
    id: "vocals",
    label: "Vocals",
    dotClass: "bg-vocals",
    description: "The lead and backing vocal parts.",
  },
  drums: {
    id: "drums",
    label: "Drums",
    dotClass: "bg-drums",
    description: "Kick, snare, hats and other kit pieces.",
  },
  bass: {
    id: "bass",
    label: "Bass",
    dotClass: "bg-bass",
    description: "Bass guitar and low synth parts.",
  },
  other: {
    id: "other",
    label: "Other",
    dotClass: "bg-other",
    description: "Everything else: keys, guitars, pads and effects.",
  },
  instrumental: {
    id: "instrumental",
    label: "Instrumental",
    dotClass: "bg-instrumental",
    description: "The full track with the vocals removed.",
  },
};

export type SeparationMode = "two-stem" | "four-stem";

export interface SeparationModeDefinition {
  id: SeparationMode;
  label: string;
  stems: StemId[];
  description: string;
}

export const SEPARATION_MODES: SeparationModeDefinition[] = [
  {
    id: "two-stem",
    label: "Two-stem",
    stems: ["vocals", "instrumental"],
    description: "Vocals and the instrumental, for practice tracks and quick edits.",
  },
  {
    id: "four-stem",
    label: "Four-stem",
    stems: ["vocals", "drums", "bass", "other"],
    description: "Vocals, drums, bass and other, for remixes and detailed study.",
  },
];

export interface SupportedFormat {
  label: string;
  extensions: string[];
  mimeTypes: string[];
}

export const SUPPORTED_FORMATS: SupportedFormat[] = [
  { label: "MP3", extensions: ["mp3"], mimeTypes: ["audio/mpeg", "audio/mp3"] },
  { label: "WAV", extensions: ["wav"], mimeTypes: ["audio/wav", "audio/x-wav"] },
  { label: "FLAC", extensions: ["flac"], mimeTypes: ["audio/flac", "audio/x-flac"] },
  { label: "M4A / AAC", extensions: ["m4a", "aac"], mimeTypes: ["audio/mp4", "audio/aac"] },
  { label: "OGG", extensions: ["ogg"], mimeTypes: ["audio/ogg"] },
];

export function getExtension(fileName: string): string {
  const parts = fileName.split(".");
  return parts.length > 1 ? parts[parts.length - 1].toLowerCase() : "";
}

/** Client-side candidate-format check only (FR-005).
 *  The server must inspect file content and metadata in Phase 3;
 *  an extension check is never the final validation. */
export function isCandidateFormat(file: File): boolean {
  const ext = getExtension(file.name);
  return SUPPORTED_FORMATS.some(
    (format) =>
      format.extensions.includes(ext) || format.mimeTypes.includes(file.type),
  );
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return "Not read";
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}
