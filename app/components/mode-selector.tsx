"use client";

import { SEPARATION_MODES, STEMS, type SeparationMode } from "@/lib/stems";

interface ModeSelectorProps {
  value: SeparationMode;
  onChange: (mode: SeparationMode) => void;
}

export default function ModeSelector({ value, onChange }: ModeSelectorProps) {
  return (
    <fieldset>
      <legend className="text-sm font-medium">Separation mode</legend>
      <p className="mt-1 text-sm text-muted">
        Only the modes the deployed model supports are shown. Piano and
        guitar-specific separation is not part of the first release.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Separation mode">
        {SEPARATION_MODES.map((mode) => {
          const selected = value === mode.id;
          return (
            <label
              key={mode.id}
              className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                selected
                  ? "border-vocals bg-surface-raised"
                  : "border-border bg-surface hover:border-muted"
              }`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="font-medium">{mode.label}</span>
                <input
                  type="radio"
                  name="separation-mode"
                  value={mode.id}
                  checked={selected}
                  onChange={() => onChange(mode.id)}
                  className="h-4 w-4 accent-[#06b6d4]"
                />
              </span>
              <span className="mt-1 block text-sm leading-relaxed text-muted">
                {mode.description}
              </span>
              <span className="mt-3 flex flex-wrap gap-2">
                {mode.stems.map((stemId) => (
                  <span
                    key={stemId}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 text-xs"
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${STEMS[stemId].dotClass}`}
                      aria-hidden="true"
                    />
                    {STEMS[stemId].label}
                  </span>
                ))}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
