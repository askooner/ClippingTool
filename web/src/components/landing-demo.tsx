"use client";

import { useEffect, useState } from "react";

/**
 * Animated hero mockup: no screencap, no third-party assets. Cycles
 * through the pipeline (paste → analyze → clips → download) so
 * cold visitors see the tool in motion without watching a video.
 */

type Stage = "input" | "analyzing" | "picking" | "done";
const STAGES: Stage[] = ["input", "analyzing", "picking", "done"];
const STAGE_MS: Record<Stage, number> = {
  input: 2600,
  analyzing: 3400,
  picking: 3000,
  done: 3200,
};

export function LandingDemo() {
  const [stage, setStage] = useState<Stage>("input");

  useEffect(() => {
    const t = setTimeout(() => {
      const i = STAGES.indexOf(stage);
      setStage(STAGES[(i + 1) % STAGES.length]);
    }, STAGE_MS[stage]);
    return () => clearTimeout(t);
  }, [stage]);

  return (
    <div className="relative mx-auto w-full max-w-4xl">
      <div className="pointer-events-none absolute inset-0 -z-10 rounded-3xl bg-indigo-500/10 blur-3xl" />
      <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950/80 shadow-[0_30px_80px_-20px_rgba(99,102,241,0.35)] backdrop-blur">
        <FakeChrome />
        <div className="relative min-h-[320px] p-5 sm:p-6">
          {stage === "input" ? <InputStage /> : null}
          {stage === "analyzing" ? <AnalyzingStage /> : null}
          {stage === "picking" ? <PickingStage /> : null}
          {stage === "done" ? <DoneStage /> : null}
        </div>
        <div className="flex items-center gap-1.5 border-t border-zinc-900 px-5 py-3">
          {STAGES.map((s) => (
            <div
              key={s}
              className={`h-1 flex-1 rounded-full transition-colors ${
                stage === s ? "bg-indigo-500" : "bg-zinc-800"
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function FakeChrome() {
  return (
    <div className="flex items-center gap-2 border-b border-zinc-900 px-4 py-2.5">
      <span className="h-2.5 w-2.5 rounded-full bg-zinc-800" />
      <span className="h-2.5 w-2.5 rounded-full bg-zinc-800" />
      <span className="h-2.5 w-2.5 rounded-full bg-zinc-800" />
      <div className="ml-3 flex flex-1 items-center gap-2 rounded-md border border-zinc-900 bg-black/50 px-3 py-1 text-[11px] text-zinc-500">
        <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="3" />
          <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12z" strokeLinecap="round" />
        </svg>
        clip.engine/project/new
      </div>
    </div>
  );
}

function InputStage() {
  return (
    <div className="flex flex-col items-center gap-4 py-4">
      <div className="w-full max-w-md">
        <div className="text-xs font-medium uppercase tracking-wide text-zinc-500">
          Paste a video URL
        </div>
        <div className="mt-2 flex items-center gap-2 rounded-md border border-zinc-800 bg-black px-3 py-2.5">
          <span className="font-mono text-sm text-zinc-300">
            https://youtu.be/kG8AoExkX40
          </span>
          <span className="ml-auto inline-block h-4 w-[1px] animate-pulse bg-indigo-400" />
        </div>
        <div className="mt-4 flex items-center gap-3 rounded-md border border-zinc-800 bg-zinc-950 p-3">
          <div className="h-12 w-20 flex-shrink-0 rounded bg-gradient-to-br from-indigo-500/40 to-fuchsia-500/30" />
          <div className="min-w-0">
            <div className="truncate text-sm font-medium text-white">
              Adam Foroughi × David Senra
            </div>
            <div className="truncate text-[11px] text-zinc-500">
              Founders podcast · 1h 42m
            </div>
          </div>
        </div>
        <button
          type="button"
          className="mt-4 w-full rounded-md bg-indigo-500 px-4 py-2.5 text-sm font-medium text-white"
        >
          Find clips →
        </button>
      </div>
    </div>
  );
}

function AnalyzingStage() {
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <div className="text-lg font-semibold text-white">Transcribing</div>
        <div className="text-[11px] text-zinc-500">2m 14s · ~11m total</div>
      </div>
      <p className="text-sm text-zinc-500">
        Whisper is reading the audio. Roughly 1 min per 6 min of source.
      </p>
      <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-zinc-900">
        <div className="h-full animate-[grow_3s_ease-out] rounded-full bg-indigo-500" />
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
        <StageTile state="done" label="Fetching audio" />
        <StageTile state="active" label="Transcribing" pct="42%" />
        <StageTile state="pending" label="Finding clips" />
      </div>
      <style>{`
        @keyframes grow { from { width: 0% } to { width: 42% } }
      `}</style>
    </div>
  );
}

function StageTile({
  state,
  label,
  pct,
}: {
  state: "done" | "active" | "pending";
  label: string;
  pct?: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <Dot state={state} />
      <div className="min-w-0">
        <div
          className={`truncate ${
            state === "done"
              ? "text-emerald-400"
              : state === "active"
                ? "text-white"
                : "text-zinc-600"
          }`}
        >
          {label}
        </div>
        {state === "active" && pct ? (
          <div className="text-[10px] text-zinc-500">{pct}</div>
        ) : null}
      </div>
    </div>
  );
}

function Dot({ state }: { state: "done" | "active" | "pending" }) {
  if (state === "done") {
    return (
      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500/20">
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
      <span className="relative flex h-4 w-4 items-center justify-center">
        <span className="absolute h-full w-full animate-ping rounded-full bg-indigo-500/40" />
        <span className="relative h-2 w-2 rounded-full bg-indigo-400" />
      </span>
    );
  }
  return <span className="h-4 w-4 rounded-full border border-zinc-800" />;
}

function PickingStage() {
  const CLIPS = [
    { title: "Why he quit AppLovin", ready: false, selected: true },
    { title: "Adam on the China bet", ready: false, selected: true },
    { title: "How he hired his co-founder", ready: false, selected: false },
    { title: "The 3 questions before every deal", ready: false, selected: true },
  ];
  return (
    <div className="grid gap-4 md:grid-cols-[minmax(200px,240px)_1fr]">
      <div className="flex flex-col gap-1">
        <div className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">
          10 clips
        </div>
        {CLIPS.map((c, i) => (
          <div
            key={i}
            className={`flex items-center gap-2 rounded-md border p-2 text-xs ${
              i === 0
                ? "border-indigo-500 bg-indigo-500/10"
                : "border-zinc-800 bg-zinc-950"
            }`}
          >
            <span
              className={`flex h-3.5 w-3.5 items-center justify-center rounded-sm border ${
                c.selected ? "border-indigo-400 bg-indigo-500" : "border-zinc-700"
              }`}
            >
              {c.selected ? (
                <svg viewBox="0 0 10 10" className="h-2 w-2 text-white">
                  <path
                    d="M1.5 5l2 2 5-5"
                    stroke="currentColor"
                    strokeWidth="2"
                    fill="none"
                    strokeLinecap="round"
                  />
                </svg>
              ) : null}
            </span>
            <span
              className={i === 0 ? "font-semibold text-white" : "text-zinc-300"}
            >
              {c.title}
            </span>
          </div>
        ))}
      </div>
      <div className="rounded-md border border-zinc-800 bg-zinc-950 p-4">
        <div className="text-xs font-medium uppercase tracking-wide text-zinc-500">
          Render style
        </div>
        <div className="mt-2 text-sm text-zinc-200">
          9:16 · anton · 120px · bottom
        </div>
        <div className="mt-4 flex justify-center">
          <div className="relative aspect-[9/16] w-32 overflow-hidden rounded-md bg-gradient-to-br from-zinc-800 to-zinc-900">
            <div className="absolute inset-x-0 bottom-4 text-center">
              <span className="font-bold uppercase tracking-wide text-white [text-shadow:_-1.5px_-1.5px_0_#000,_1.5px_-1.5px_0_#000,_-1.5px_1.5px_0_#000,_1.5px_1.5px_0_#000]">
                bet
              </span>
              <br />
              <span className="font-bold uppercase tracking-wide text-white [text-shadow:_-1.5px_-1.5px_0_#000,_1.5px_-1.5px_0_#000,_-1.5px_1.5px_0_#000,_1.5px_1.5px_0_#000]">
                everything
              </span>
            </div>
          </div>
        </div>
        <button
          type="button"
          className="mt-4 w-full rounded-md bg-indigo-500 px-3 py-2 text-xs font-medium text-white"
        >
          Render 3 →
        </button>
      </div>
    </div>
  );
}

function DoneStage() {
  return (
    <div>
      <div className="mb-3 flex items-baseline justify-between">
        <div className="text-lg font-semibold text-white">
          3 clips ready to ship
        </div>
        <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-emerald-400">
          done
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {["Why he quit AppLovin", "Adam on the China bet", "3 questions"].map(
          (t, i) => (
            <div
              key={i}
              className="overflow-hidden rounded-md border border-zinc-800 bg-zinc-950"
            >
              <div className="relative aspect-[9/16] bg-gradient-to-br from-indigo-500/30 to-fuchsia-500/20">
                <span className="absolute right-2 top-2 rounded-full bg-emerald-500/90 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-black">
                  ready
                </span>
                <div className="absolute inset-x-0 bottom-3 text-center">
                  <span className="text-xs font-bold uppercase tracking-wide text-white [text-shadow:_-1px_-1px_0_#000,_1px_-1px_0_#000,_-1px_1px_0_#000,_1px_1px_0_#000]">
                    key line
                  </span>
                </div>
              </div>
              <div className="p-2">
                <div className="truncate text-[11px] font-medium text-zinc-200">
                  {t}
                </div>
                <div className="mt-1 flex gap-1">
                  <span className="flex-1 rounded bg-indigo-500 py-1 text-center text-[10px] font-medium text-white">
                    Download
                  </span>
                  <span className="rounded border border-zinc-700 px-1.5 py-1 text-center text-[10px] text-zinc-300">
                    Share
                  </span>
                </div>
              </div>
            </div>
          ),
        )}
      </div>
    </div>
  );
}
