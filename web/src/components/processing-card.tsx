"use client";

import { useEffect, useState } from "react";

import { overallProgress, stepIndex, STEPS } from "@/lib/progress";
import { FadeImg } from "@/components/mono/fade-img";

/**
 * The pasted video stays the centerpiece while it's processed: one
 * overall percentage that only moves forward, named steps, and a note
 * that you can leave.
 */
export function ProcessingCard({
  projectId,
  status,
  stage,
  stagePct,
  stageStartedAt,
  startedAt,
  durationSecs,
  title,
  thumbnailUrl,
  sourceLabel,
  footer,
}: {
  projectId: string;
  status: string;
  stage: string | null;
  stagePct: number;
  stageStartedAt: string | null;
  startedAt: string | null;
  durationSecs: number | null;
  title: string;
  thumbnailUrl: string | null;
  sourceLabel: string;
  footer?: React.ReactNode;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Older rows (before stage timestamps existed): fall back to when
  // this page first saw the stage.
  const [seenAt, setSeenAt] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!stage || stageStartedAt) return;
    setSeenAt((prev) => (prev[stage] ? prev : { ...prev, [stage]: new Date().toISOString() }));
  }, [stage, stageStartedAt]);

  const computed = overallProgress({
    stage,
    stagePct,
    stageStartedAt: stageStartedAt ?? (stage ? seenAt[stage] : null),
    durationSecs,
    now,
  });

  // Never move backwards, including after leaving and coming back.
  const key = `clipengine.progress.${projectId}`;
  const [floor, setFloor] = useState(0);
  useEffect(() => {
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(key) || "null") as
        | { run: string | null; pct: number }
        | null;
      if (saved && saved.run === startedAt) setFloor(saved.pct);
    } catch {
      /* storage blocked */
    }
  }, [key, startedAt]);
  const pct = status === "pending" ? 1 : Math.max(floor, computed);
  useEffect(() => {
    try {
      window.sessionStorage.setItem(key, JSON.stringify({ run: startedAt, pct }));
    } catch {
      /* storage blocked */
    }
  }, [key, startedAt, pct]);

  const current = stepIndex(stage);
  const step = current >= 0 ? STEPS[current] : null;

  const startedMs = startedAt ? new Date(startedAt).getTime() : null;
  const elapsed = startedMs ? Math.max(0, Math.floor((now - startedMs) / 1000)) : 0;
  // Estimate the rest from progress so far, once there's enough signal.
  const left =
    pct >= 8 && elapsed > 30
      ? Math.max(20, Math.round((elapsed * (100 - pct)) / pct))
      : durationSecs
        ? Math.round(durationSecs / 6 + 180)
        : null;

  return (
    <div className="rounded-[10px] border border-ce-rule bg-ce-surface p-5 sm:p-6">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
        <div className="relative aspect-video w-full flex-shrink-0 overflow-hidden rounded-[10px] bg-ce-surface-2 sm:w-64">
          {thumbnailUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <FadeImg src={thumbnailUrl} alt="" className="h-full w-full object-cover" />
          ) : null}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="text-[13px] text-ce-ink-2">{sourceLabel}</div>
          <div className="line-clamp-2 text-lg font-semibold leading-snug">{title}</div>
          <div className="flex flex-wrap gap-2 text-xs text-ce-ink-2">
            {durationSecs ? (
              <span className="rounded-[3px] bg-ce-surface-2 px-2.5 py-1">{formatClock(durationSecs)} of video</span>
            ) : null}
            {elapsed > 0 ? (
              <span className="rounded-[3px] bg-ce-surface-2 px-2.5 py-1">Running {formatDuration(elapsed)}</span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-[15px] font-semibold" aria-live="polite">
          {status === "pending" || !step ? "Starting up" : step.doing}
          <span className="ml-2 font-normal tabular-nums text-ce-ink-2">{pct}%</span>
        </div>
        <div className="text-[13px] text-ce-ink-3">
          {left ? `About ${formatDuration(left)} left` : "Usually 6–10 minutes for an hour of video"}
        </div>
      </div>
      <div
        className="mt-3 h-0.5 overflow-hidden bg-ce-rule"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full bg-ce-ink transition-[width] duration-700"
          style={{ width: `${pct}%` }}
        />
      </div>
      <ol className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {STEPS.map((s, i) => {
          const state = current < 0 ? "todo" : i < current ? "done" : i === current ? "now" : "todo";
          return (
            <li key={s.key} className="flex items-center gap-2 text-[13px]">
              <span
                className={`flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-[3px] ${
                  state === "done"
                    ? "bg-ce-surface-2 text-ce-ink"
                    : state === "now"
                      ? "bg-ce-ink ring-4 ring-ce-rule-strong"
                      : "border border-ce-rule-strong"
                }`}
              >
                {state === "done" ? (
                  <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M2 6.5l2.5 2.5L10 3" />
                  </svg>
                ) : null}
              </span>
              <span className={state === "now" ? "font-medium text-white" : state === "done" ? "text-ce-ink-2" : "text-ce-ink-3"}>
                {s.label}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mt-5 border-t border-ce-rule pt-4 text-[13px] text-ce-ink-2">
        You can close this tab. The clips will be waiting on Home and in your Library.
      </p>
      {footer}
    </div>
  );
}

function formatDuration(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function formatClock(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}
