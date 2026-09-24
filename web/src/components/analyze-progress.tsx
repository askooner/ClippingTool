"use client";

import { useEffect, useState } from "react";

import { WaitGame } from "@/components/wait-game";

type Stage = "fetching" | "transcribing" | "reasoning" | null;

const STAGES: Array<{
  key: Exclude<Stage, null>;
  label: string;
  hint: string;
  // Rough share of total analyze time, used to project overall %.
  share: number;
  // Rough expected wall-clock (sec) in this stage — used only to
  // synthesize a creeping % when the worker doesn't emit granular
  // progress (fetching / reasoning). Never reaches 100.
  expectedSec: number;
}> = [
  {
    key: "fetching",
    label: "Fetching audio",
    hint: "Warming up the worker and pulling audio (~30-90s on cold start)",
    share: 0.1,
    expectedSec: 90,
  },
  {
    key: "transcribing",
    label: "Transcribing",
    hint: "Whisper is reading the audio. Roughly 1 min per 6 min of source.",
    share: 0.75,
    expectedSec: 300,
  },
  {
    key: "reasoning",
    label: "Finding clips",
    hint: "Claude is picking clip-worthy moments (~30-90s)",
    share: 0.15,
    expectedSec: 60,
  },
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

  // Track when each stage first appeared so we can synthesize a
  // creeping % for stages without granular signal (fetching,
  // reasoning). Keyed by stage name so a page refresh mid-stage
  // resets the local clock — that's fine; still moves.
  const [stageStarts, setStageStarts] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!stage) return;
    setStageStarts((prev) =>
      prev[stage] ? prev : { ...prev, [stage]: Date.now() },
    );
  }, [stage]);

  // Rough ETA: whisper on medium.en (GPU T4) tends to run ~5-8×
  // realtime on speech-heavy content. Use 6× as a middle estimate.
  const etaSec =
    durationSecs && durationSecs > 0
      ? Math.max(60, Math.round(durationSecs / 6 + 45))
      : null;

  const stageInSec =
    stage && stageStarts[stage]
      ? Math.max(0, (now - stageStarts[stage]) / 1000)
      : 0;

  const overallPct = computeOverallPct(stage as Stage, stagePct, stageInSec);
  const displayStagePct = stagePctForDisplay(
    stage as Stage,
    stagePct,
    stageInSec,
  );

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
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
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
                      {displayStagePct}%
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div>
        <WaitGame />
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

function stagePctForDisplay(
  stage: Stage,
  workerPct: number,
  stageInSec: number,
): number {
  if (!stage) return 0;
  // Trust worker-emitted pct when it's meaningful (transcribing).
  if (workerPct > 0) return Math.min(99, Math.round(workerPct));
  // Otherwise synthesize a creeping % from expected wall-clock so
  // the UI keeps moving. Cap at 90% so we never claim done before
  // the worker actually advances the stage.
  const s = STAGES.find((x) => x.key === stage);
  if (!s) return 0;
  const synth = Math.min(0.9, stageInSec / s.expectedSec);
  return Math.round(synth * 100);
}

function computeOverallPct(
  stage: Stage,
  workerPct: number,
  stageInSec: number,
): number {
  if (!stage) return 3;
  let acc = 0;
  for (const s of STAGES) {
    if (s.key === stage) {
      const disp = stagePctForDisplay(stage, workerPct, stageInSec) / 100;
      acc += s.share * disp;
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
