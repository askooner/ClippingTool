"use client";

import { useEffect, useState } from "react";

type StageKey = "fetching" | "transcribing" | "reasoning" | "captions";

const STEPS: Array<{
  key: StageKey;
  label: string;
  doing: string;
  share: number; // share of total time, for the overall bar
  expectedSec: number; // for a creeping bar when the worker sends no %
}> = [
  { key: "fetching", label: "Audio", doing: "Getting the audio", share: 0.1, expectedSec: 90 },
  { key: "transcribing", label: "Transcript", doing: "Transcribing", share: 0.55, expectedSec: 300 },
  { key: "reasoning", label: "Clips", doing: "Finding the best moments", share: 0.15, expectedSec: 90 },
  { key: "captions", label: "Captions", doing: "Writing captions", share: 0.2, expectedSec: 120 },
];

/**
 * The pasted video stays the centerpiece while it's processed: the
 * card shows what's happening in named steps and says you can leave.
 */
export function ProcessingCard({
  status,
  stage,
  stagePct,
  startedAt,
  durationSecs,
  title,
  thumbnailUrl,
  sourceLabel,
  footer,
}: {
  status: string;
  stage: string | null;
  stagePct: number;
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

  const [stageStarts, setStageStarts] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!stage) return;
    setStageStarts((prev) => (prev[stage] ? prev : { ...prev, [stage]: Date.now() }));
  }, [stage]);

  const current = STEPS.findIndex((s) => s.key === stage);
  const step = current >= 0 ? STEPS[current] : null;
  const inStageSec = stage && stageStarts[stage] ? (now - stageStarts[stage]) / 1000 : 0;
  const stageFrac = step
    ? stagePct > 0
      ? Math.min(0.99, stagePct / 100)
      : Math.min(0.9, inStageSec / step.expectedSec)
    : 0;
  let overall = 0.02;
  if (step) {
    overall = 0;
    for (let i = 0; i < current; i++) overall += STEPS[i].share;
    overall += step.share * stageFrac;
  }
  const overallPct = Math.max(2, Math.round(overall * 100));

  const startedMs = startedAt ? new Date(startedAt).getTime() : null;
  const elapsed = startedMs ? Math.max(0, Math.floor((now - startedMs) / 1000)) : 0;
  // Whisper runs ~6× realtime on the T4; captions add about 2 min.
  const totalEst = durationSecs ? Math.round(durationSecs / 6 + 180) : null;
  const left = totalEst ? Math.max(30, totalEst - elapsed) : null;

  const heading =
    status === "pending" || !step
      ? "Starting up"
      : `${step.doing}${stagePct > 0 || inStageSec > 3 ? ` · ${Math.round(stageFrac * 100)}%` : ""}`;

  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-5 sm:p-6">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
        <div className="relative aspect-video w-full flex-shrink-0 overflow-hidden rounded-xl bg-zinc-900 sm:w-64">
          {thumbnailUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={thumbnailUrl} alt="" className="h-full w-full object-cover" />
          ) : null}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="text-[13px] text-zinc-400">{sourceLabel}</div>
          <div className="line-clamp-2 text-lg font-semibold leading-snug">{title}</div>
          <div className="flex flex-wrap gap-2 text-xs text-zinc-400">
            {durationSecs ? (
              <span className="rounded-full bg-zinc-900 px-2.5 py-1">{formatClock(durationSecs)}</span>
            ) : null}
            {elapsed > 0 ? (
              <span className="rounded-full bg-zinc-900 px-2.5 py-1">Running {formatDuration(elapsed)}</span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-[15px] font-semibold" aria-live="polite">
          {heading}
        </div>
        <div className="text-[13px] text-zinc-500">
          {left ? `About ${formatDuration(left)} left` : "Usually 6–10 minutes for an hour of video"}
        </div>
      </div>
      <div
        className="mt-3 h-2 overflow-hidden rounded-full bg-zinc-900"
        role="progressbar"
        aria-valuenow={overallPct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full rounded-full bg-indigo-500 transition-[width] duration-700"
          style={{ width: `${overallPct}%` }}
        />
      </div>
      <ol className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {STEPS.map((s, i) => {
          const state = current < 0 ? "todo" : i < current ? "done" : i === current ? "now" : "todo";
          return (
            <li key={s.key} className="flex items-center gap-2 text-[13px]">
              <span
                className={`flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full ${
                  state === "done"
                    ? "bg-emerald-400/20 text-emerald-300"
                    : state === "now"
                      ? "bg-indigo-500 ring-4 ring-indigo-500/20"
                      : "border border-zinc-700"
                }`}
              >
                {state === "done" ? (
                  <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M2 6.5l2.5 2.5L10 3" />
                  </svg>
                ) : null}
              </span>
              <span className={state === "now" ? "font-medium text-white" : state === "done" ? "text-zinc-300" : "text-zinc-600"}>
                {s.label}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mt-5 border-t border-zinc-900 pt-4 text-[13px] text-zinc-400">
        You can close this tab. The clips will be waiting on Home and in your Library.
      </p>
      {footer}
    </div>
  );
}

function formatDuration(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function formatClock(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}
