"use client";

import { useCallback, useRef, useState } from "react";
import { FileAudio, Upload, X } from "lucide-react";
import {
  formatDuration,
  formatFileSize,
  getExtension,
  isCandidateFormat,
} from "@/lib/stems";

export interface SelectedAudio {
  file: File;
  durationSeconds: number | null;
}

interface UploadZoneProps {
  selected: SelectedAudio | null;
  onSelect: (selected: SelectedAudio | null) => void;
  onError: (message: string | null) => void;
  error: string | null;
}

/** Reads the duration of a local audio file in the browser.
 *  This is real metadata from the file itself — it does not upload,
 *  process or separate anything. Returns null when the browser
 *  cannot read the duration. */
function readDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    const done = (value: number | null) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    audio.onloadedmetadata = () => {
      done(Number.isFinite(audio.duration) ? audio.duration : null);
    };
    audio.onerror = () => done(null);
    audio.src = url;
  });
}

export default function UploadZone({
  selected,
  onSelect,
  onError,
  error,
}: UploadZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      if (!isCandidateFormat(file)) {
        onError(
          `"${file.name}" is not a supported format. Supported formats: MP3, WAV, FLAC, M4A/AAC and OGG.`,
        );
        onSelect(null);
        return;
      }
      onError(null);
      const durationSeconds = await readDuration(file);
      onSelect({ file, durationSeconds });
    },
    [onError, onSelect],
  );

  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        aria-label="Upload an audio file"
        onClick={() => inputRef.current?.click()}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          void handleFile(event.dataTransfer.files?.[0]);
        }}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-6 py-10 text-center transition-colors ${
          dragging
            ? "border-vocals bg-surface-raised"
            : "border-border bg-surface hover:border-muted"
        }`}
      >
        <Upload className="h-6 w-6 text-muted" aria-hidden="true" />
        <p className="mt-3 font-medium">
          Drop an audio file here, or browse for one
        </p>
        <p className="mt-1 text-sm text-muted">
          MP3, WAV, FLAC, M4A/AAC, OGG. The file stays on your device in this
          prototype — nothing is uploaded yet.
        </p>
        <span className="mt-4 rounded-md border border-border bg-surface-raised px-4 py-2 text-sm font-medium">
          Browse files
        </span>
        <input
          ref={inputRef}
          type="file"
          accept="audio/mpeg,audio/wav,audio/x-wav,audio/flac,audio/x-flac,audio/mp4,audio/aac,audio/ogg,.mp3,.wav,.flac,.m4a,.aac,.ogg"
          className="hidden"
          onChange={(event) => {
            void handleFile(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
      </div>

      {error ? (
        <p role="alert" className="mt-3 text-sm leading-relaxed text-other">
          {error}
        </p>
      ) : null}

      {selected ? (
        <dl className="mt-4 rounded-xl border border-border bg-surface p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <FileAudio
                className="mt-0.5 h-5 w-5 shrink-0 text-vocals"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <dt className="sr-only">File name</dt>
                <dd className="truncate font-medium">{selected.file.name}</dd>
                <dd className="tnum mt-1 text-sm text-muted">
                  {getExtension(selected.file.name).toUpperCase()} ·{" "}
                  {formatFileSize(selected.file.size)} ·{" "}
                  {formatDuration(selected.durationSeconds)}
                  {selected.durationSeconds === null
                    ? " (duration could not be read from this file)"
                    : ""}
                </dd>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onSelect(null);
                onError(null);
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-sm text-muted transition-colors hover:bg-surface-raised hover:text-text"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              Remove
            </button>
          </div>
        </dl>
      ) : null}
    </div>
  );
}
