"use client";

import { useEffect, useState } from "react";

type Stage = "fetching" | "transcribing" | "reasoning" | null;

const STAGES: Array<{
  key: Exclude<Stage, null>;
  label: string;
  hint: string;
  // Rough share of total analyze time, used to project overall %.
  share: number;
}> = [
  { key: "fetching", label: "Fetching audio", hint: "Downloading from source", share: 0.1 },
  { key: "transcribing", label: "Transcribing", hint: "Running Whisper on audio", share: 0.75 },
  { key: "reasoning", label: "Finding clips", hint: "Claude reviewing transcript", share: 0.15 },
];

export function AnalyzeProgress({
  status,
  stage,
  stagePct,
  startedAt,
  durationSecs,
}: {
  status: string;
  stage: string | null;
  stagePct: number;
  startedAt: string | null;
  durationSecs: number | null;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const startedMs = startedAt ? new Date(startedAt).getTime() : null;
  const elapsedSec =
    startedMs && Number.isFinite(startedMs)
      ? Math.max(0, Math.floor((now - startedMs) / 1000))
      : 0;

  // Rough ETA: whisper on medium.en (GPU T4) tends to run ~5-8×
  // realtime on speech-heavy content. Use 6× as a middle estimate.
  const etaSec =
    durationSecs && durationSecs > 0
      ? Math.max(60, Math.round(durationSecs / 6 + 45))
      : null;

  const overallPct = computeOverallPct(stage as Stage, stagePct);

  const heading =
    status === "pending"
      ? "Queued for processing"
      : stage
        ? STAGES.find((s) => s.key === stage)?.label ?? "Analyzing…"
        : "Analyzing…";

  return (
    <div className="flex flex-col gap-5">
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-xl font-semibold text-white">{heading}</h2>
          <span className="text-xs text-zinc-500">
            {elapsedSec > 0 ? formatDuration(elapsedSec) : ""}
            {etaSec && elapsedSec > 0 ? (
              <>
                {" · "}
                <span className="text-zinc-600">
                  ~{formatDuration(etaSec)} total
                </span>
              </>
            ) : null}
          </span>
        </div>
        <p className="mt-1 text-sm text-zinc-500">
          {stage
            ? STAGES.find((s) => s.key === stage)?.hint ?? ""
            : "Booting the worker…"}
        </p>
      </div>

      <div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-900">
          <div
            className="h-full rounded-full bg-indigo-500 transition-all duration-500"
            style={{ width: `${Math.max(3, overallPct)}%` }}
          />
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {STAGES.map((s) => {
            const state = stageState(s.key, stage as Stage);
            return (
              <div key={s.key} className="flex items-center gap-2 text-xs">
                <Dot state={state} />
                <div className="min-w-0">
                  <div
                    className={`truncate font-medium ${
                      state === "done"
                        ? "text-emerald-400"
                        : state === "active"
                          ? "text-white"
                          : "text-zinc-600"
                    }`}
                  >
                    {s.label}
                  </div>
                  {state === "active" ? (
                    <div className="truncate text-[10px] text-zinc-500">
                      {s.key === "transcribing" ? `${stagePct}%` : "working…"}
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Dot({ state }: { state: "pending" | "active" | "done" }) {
  if (state === "done") {
    return (
      <span className="flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full bg-emerald-500/20">
        <svg viewBox="0 0 12 12" className="h-2.5 w-2.5 text-emerald-400">
          <path
            d="M2 6.5l2.5 2.5L10 3"
            stroke="currentColor"
            strokeWidth="2"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    );
  }
  if (state === "active") {
    return (
      <span className="relative flex h-4 w-4 flex-shrink-0 items-center justify-center">
        <span className="absolute h-full w-full animate-ping rounded-full bg-indigo-500/40" />
        <span className="relative h-2 w-2 rounded-full bg-indigo-400" />
      </span>
    );
  }
  return (
    <span className="h-4 w-4 flex-shrink-0 rounded-full border border-zinc-800" />
  );
}

function stageState(
  target: Exclude<Stage, null>,
  current: Stage,
): "pending" | "active" | "done" {
  if (!current) return "pending";
  const order = STAGES.map((s) => s.key);
  const cur = order.indexOf(current);
  const t = order.indexOf(target);
  if (t < cur) return "done";
  if (t === cur) return "active";
  return "pending";
}

function computeOverallPct(stage: Stage, stagePct: number): number {
  if (!stage) return 2;
  let acc = 0;
  for (const s of STAGES) {
    if (s.key === stage) {
      const pct = Math.max(0, Math.min(100, stagePct));
      // "reasoning" stagePct is always 0 while Claude is running, so
      // treat its "active" state as filling half its share so the bar
      // doesn't stall.
      const inStage =
        stage === "reasoning" ? Math.max(pct / 100, 0.5) : pct / 100;
      acc += s.share * inStage;
      break;
    }
    acc += s.share;
  }
  return Math.round(acc * 100);
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s === 0 ? `${m}m` : `${m}m ${s}s`;
}
