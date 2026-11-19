"use client";

import { useState, useTransition } from "react";

import { updateClipLengthPref } from "@/app/actions/projects";
import { CLIP_LENGTH_PREFS, type ClipLengthPref } from "@/lib/clip-limits";

/**
 * Segmented control for a project's clip length preference. This is a
 * soft preference for which moments the AI picks — it never cuts a
 * thought short to fit.
 */
export function ClipLengthPicker({
  value,
  onChange,
  disabled,
}: {
  value: ClipLengthPref;
  onChange: (next: ClipLengthPref) => void;
  disabled?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Clip length preference"
      className="inline-flex flex-wrap rounded-md border border-zinc-800 bg-black p-0.5"
    >
      {CLIP_LENGTH_PREFS.map((p) => {
        const active = p.value === value;
        return (
          <button
            key={p.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(p.value)}
            title={p.hint}
            className={`rounded px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
              active
                ? "bg-indigo-500 text-white"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            {p.label}
            <span
              className={`ml-1 font-normal ${active ? "text-indigo-100" : "text-zinc-600"}`}
            >
              {p.hint}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Project-page version: persists the preference. It applies to the
 * next analyze (use Re-analyze to pick clips again with it).
 */
export function ProjectClipLengthPicker({
  projectId,
  initial,
  disabled,
}: {
  projectId: string;
  initial: ClipLengthPref;
  disabled?: boolean;
}) {
  const [value, setValue] = useState<ClipLengthPref>(initial);
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function change(next: ClipLengthPref) {
    if (next === value) return;
    const prev = value;
    setValue(next);
    setError(null);
    startTransition(async () => {
      const res = await updateClipLengthPref(projectId, next);
      if (!res.ok) {
        setValue(prev);
        setError(res.error ?? "Couldn't save.");
      }
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        <span className="text-[11px] text-zinc-500">Clip length</span>
        <ClipLengthPicker value={value} onChange={change} disabled={disabled || busy} />
      </div>
      {error ? (
        <span className="text-[11px] text-red-400">{error}</span>
      ) : (
        <span className="text-[11px] text-zinc-600">
          Preference, not a limit · applies on next analyze
        </span>
      )}
    </div>
  );
}
