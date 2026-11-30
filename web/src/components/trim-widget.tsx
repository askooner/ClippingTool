"use client";

import { useEffect, useRef, useState } from "react";

import { updateClipRange } from "@/app/actions/projects";
import { MAX_CLIP_SECONDS } from "@/lib/clip-limits";

/**
 * Trim start/end for a candidate clip. No video preview (analyze
 * only pulled audio for URL projects), so this is timestamp-based:
 * numeric labels + −/+ nudge buttons and range inputs for coarse
 * control. Debounced save on release; enforces 5s–MAX_CLIP_SECONDS + start<end
 * both client- and server-side.
 */
export function TrimWidget({
  clipId,
  startSeconds,
  endSeconds,
  onChange,
  disabled,
}: {
  clipId: string;
  startSeconds: number;
  endSeconds: number;
  onChange: (start: number, end: number) => void;
  disabled?: boolean;
}) {
  const [start, setStart] = useState(startSeconds);
  const [end, setEnd] = useState(endSeconds);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setStart(startSeconds);
    setEnd(endSeconds);
  }, [clipId, startSeconds, endSeconds]);

  function scheduleSave(nextStart: number, nextEnd: number) {
    setError(null);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      setStatus("saving");
      const res = await updateClipRange(clipId, nextStart, nextEnd);
      if (!res.ok) {
        setError(res.error ?? "Save failed.");
        setStatus("error");
        return;
      }
      onChange(nextStart, nextEnd);
      setStatus("saved");
      setTimeout(() => setStatus("idle"), 1200);
    }, 500);
  }

  function commit(nextStart: number, nextEnd: number) {
    let s = Math.max(0, Math.round(nextStart * 10) / 10);
    let e = Math.max(0, Math.round(nextEnd * 10) / 10);
    // Enforce ordering + duration bounds client-side too so nudge
    // buttons feel snappy.
    if (e - s < 5) {
      if (nextStart !== start) s = Math.max(0, e - 5);
      else e = s + 5;
    }
    if (e - s > MAX_CLIP_SECONDS) {
      if (nextStart !== start) s = e - MAX_CLIP_SECONDS;
      else e = s + MAX_CLIP_SECONDS;
    }
    setStart(s);
    setEnd(e);
    scheduleSave(s, e);
  }

  const duration = Math.max(0, end - start);

  return (
    <div className="rounded-md border border-ce-rule bg-ce-surface">
      <div className="flex items-center justify-between border-b border-ce-rule px-3 py-2">
        <span className="text-[11px] font-medium uppercase tracking-wide text-ce-ink-3">
          Trim
        </span>
        <span className="text-[11px] text-ce-ink-3">
          {status === "saving"
            ? "Saving…"
            : status === "saved"
              ? "Saved ✓"
              : status === "error"
                ? error ?? "Save failed"
                : `${formatDurationLong(duration)}`}
        </span>
      </div>
      <div className="grid gap-3 p-3 sm:grid-cols-2">
        <TrimRow
          label="Start"
          seconds={start}
          onCommit={(v) => commit(v, end)}
          disabled={disabled}
        />
        <TrimRow
          label="End"
          seconds={end}
          onCommit={(v) => commit(start, v)}
          disabled={disabled}
        />
      </div>
    </div>
  );
}

function TrimRow({
  label,
  seconds,
  onCommit,
  disabled,
}: {
  label: string;
  seconds: number;
  onCommit: (next: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2 rounded border border-ce-rule bg-black p-2">
      <div>
        <div className="text-[10px] uppercase tracking-wide text-ce-ink-3">
          {label}
        </div>
        <div className="font-mono text-sm text-ce-ink">
          {formatTimeExact(seconds)}
        </div>
      </div>
      <div className="flex flex-wrap gap-1">
        <NudgeButton
          onClick={() => onCommit(seconds - 5)}
          disabled={disabled}
        >
          −5s
        </NudgeButton>
        <NudgeButton
          onClick={() => onCommit(seconds - 1)}
          disabled={disabled}
        >
          −1s
        </NudgeButton>
        <NudgeButton
          onClick={() => onCommit(seconds + 1)}
          disabled={disabled}
        >
          +1s
        </NudgeButton>
        <NudgeButton
          onClick={() => onCommit(seconds + 5)}
          disabled={disabled}
        >
          +5s
        </NudgeButton>
      </div>
    </div>
  );
}

function NudgeButton({
  onClick,
  disabled,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="rounded border border-ce-rule px-2 py-1 font-mono text-[11px] text-ce-ink-2 hover:border-ce-rule-strong hover:text-white disabled:opacity-50"
    >
      {children}
    </button>
  );
}

function formatTimeExact(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const frac = Math.round((seconds - Math.floor(seconds)) * 10);
  return `${m}:${s.toString().padStart(2, "0")}${frac > 0 ? `.${frac}` : ""}`;
}

function formatDurationLong(seconds: number): string {
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds - m * 60);
  return s === 0 ? `${m}m` : `${m}m ${s}s`;
}
