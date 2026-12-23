"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Pause, Play } from "lucide-react";
import { api } from "@/lib/api";
import type { Stem } from "@/lib/jobs";
import { STEMS, formatDuration, formatFileSize } from "@/lib/stems";

/**
 * Results player (Phase 5). Audio comes only from a signed URL the API
 * issues for a real stored stem. The seek control is a plain progress
 * bar — no waveform is drawn, because no peaks data exists yet.
 */
function StemRow({ stem }: { stem: Stem }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState<number | null>(stem.duration_seconds);
  const [volume, setVolume] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const definition = STEMS[stem.stem_type];

  useEffect(() => () => {
    audioRef.current?.pause();
  }, []);

  async function ensureUrl(): Promise<string | null> {
    if (url) return url;
    setBusy(true);
    setError(null);
    try {
      const result = await api.stemDownload(stem.id);
      if (result.mock || result.url.startsWith("mock://")) {
        setError("Dev mock: there is no real stem file to play or download.");
        return null;
      }
      setUrl(result.url);
      return result.url;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load this stem.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function toggle() {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      return;
    }
    const src = await ensureUrl();
    if (!src) return;
    if (audio.src !== src) audio.src = src;
    await audio.play().catch(() =>
      setError("Playback could not start. The signed link may have expired — try again."));
  }

  async function download() {
    const src = await ensureUrl();
    if (src) window.open(src, "_blank", "noopener,noreferrer");
  }

  if (stem.expired) {
    return (
      <li className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3">
        <span className="flex items-center gap-2 font-medium">
          <span className={`h-2.5 w-2.5 rounded-full ${definition.dotClass}`} aria-hidden="true" />
          {definition.label}
        </span>
        <span className="text-sm text-muted">Expired — no longer available</span>
      </li>
    );
  }

  return (
    <li className="rounded-xl border border-border bg-surface px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button" onClick={() => void toggle()} disabled={busy}
          aria-label={`${playing ? "Pause" : "Play"} ${definition.label}`}
          className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-surface-raised ring-1 ring-border transition-colors hover:border-muted disabled:opacity-60"
        >
          {playing ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
        </button>
        <div className="min-w-28">
          <p className="flex items-center gap-2 font-medium">
            <span className={`h-2.5 w-2.5 rounded-full ${definition.dotClass}`} aria-hidden="true" />
            {definition.label}
          </p>
          <p className="tnum text-xs text-muted">
            {formatDuration(current)} / {formatDuration(duration)}
            {stem.size_bytes !== null ? ` · ${formatFileSize(stem.size_bytes)}` : ""}
          </p>
        </div>
        <input
          type="range" min={0} max={duration ?? 0} step={0.1} value={Math.min(current, duration ?? 0)}
          aria-label={`Seek in ${definition.label}`}
          onChange={(e) => {
            const value = Number(e.target.value);
            setCurrent(value);
            if (audioRef.current && url) audioRef.current.currentTime = value;
          }}
          className="min-w-32 flex-1 accent-[#06b6d4]"
        />
        <label className="flex items-center gap-2 text-xs text-muted">
          Volume
          <input
            type="range" min={0} max={1} step={0.05} value={volume}
            aria-label={`${definition.label} volume`}
            onChange={(e) => {
              const value = Number(e.target.value);
              setVolume(value);
              if (audioRef.current) audioRef.current.volume = value;
            }}
            className="w-20 accent-[#06b6d4]"
          />
        </label>
        <button
          type="button" onClick={() => void download()} disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-raised px-3 py-2 text-sm font-medium transition-colors hover:border-muted disabled:opacity-60"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Download
        </button>
      </div>
      {error ? <p role="alert" className="mt-2 text-sm text-other">{error}</p> : null}
      <audio
        ref={audioRef} preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration);
        }}
      />
    </li>
  );
}

export default function StemPlayer({ stems, jobId }: { stems: Stem[]; jobId: string }) {
  const [zipError, setZipError] = useState<string | null>(null);
  const [zipBusy, setZipBusy] = useState(false);
  const available = stems.filter((s) => !s.expired);

  async function downloadZip() {
    setZipBusy(true);
    setZipError(null);
    try {
      const result = await api.jobZip(jobId);
      if (result.mock || result.url.startsWith("mock://")) {
        setZipError("Dev mock: there are no real stem files to package.");
        return;
      }
      window.open(result.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      setZipError(err instanceof Error ? err.message : "The ZIP could not be created.");
    } finally {
      setZipBusy(false);
    }
  }

  if (stems.length === 0) {
    return <p className="text-sm text-muted">No stems have been produced for this job yet.</p>;
  }

  return (
    <div>
      <ul className="space-y-3">
        {stems.map((stem) => <StemRow key={stem.id} stem={stem} />)}
      </ul>
      {available.length > 0 ? (
        <button
          type="button" onClick={() => void downloadZip()} disabled={zipBusy}
          className="mt-4 inline-flex items-center gap-2 rounded-md border border-border bg-surface-raised px-4 py-2.5 text-sm font-medium transition-colors hover:border-muted disabled:opacity-60"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          {zipBusy ? "Preparing ZIP…" : "Download all stems as ZIP"}
        </button>
      ) : null}
      {zipError ? <p role="alert" className="mt-2 text-sm text-other">{zipError}</p> : null}
    </div>
  );
}
