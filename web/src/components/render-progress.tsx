"use client";

import { useEffect, useState } from "react";

import { WaitGame } from "@/components/wait-game";

type Clip = {
  id: string;
  index: number;
  title: string;
  status: string;
};

const APPROX_SEC_PER_CLIP = 90; // T4 render + reframe + burn + upload

export function RenderProgress({ clips }: { clips: Clip[] }) {
  const [start] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const total = clips.length;
  const done = clips.filter((c) => c.status === "done").length;
  const failed = clips.filter((c) => c.status === "failed").length;
  const rendering = clips.filter((c) => c.status === "rendering").length;

  const elapsedSec = Math.max(0, Math.floor((now - start) / 1000));
  const remaining = Math.max(0, total - done - failed);
  const etaSec = remaining * APPROX_SEC_PER_CLIP;

  // Overall progress: give partial credit to actively rendering clips
  // so the bar moves smoothly instead of only stepping on completion.
  const partial = rendering * 0.5;
  const overallPct = total > 0 ? ((done + partial) / total) * 100 : 0;

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-6">
      <div className="flex flex-col gap-5">
        <div>
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-xl font-semibold text-white">
              Rendering clips
            </h2>
            <span className="text-xs text-zinc-500">
              {formatDuration(elapsedSec)}
              {etaSec > 0 ? (
                <>
                  {" · "}
                  <span className="text-zinc-600">
                    ~{formatDuration(etaSec)} to go
                  </span>
                </>
              ) : null}
            </span>
          </div>
          <p className="mt-1 text-sm text-zinc-500">
            {done} of {total} finished
            {failed > 0 ? (
              <>
                {" · "}
                <span className="text-red-400">{failed} failed</span>
              </>
            ) : null}
            {rendering > 0 ? (
              <>
                {" · "}
                <span className="text-indigo-300">{rendering} in flight</span>
              </>
            ) : null}
          </p>
        </div>

        <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-900">
          <div
            className="h-full rounded-full bg-indigo-500 transition-all duration-500"
            style={{ width: `${Math.max(3, overallPct)}%` }}
          />
        </div>

        <ul className="grid gap-2 sm:grid-cols-2">
          {clips.map((c) => (
            <li
              key={c.id}
              className="flex items-center gap-3 rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2"
            >
              <StatusDot status={c.status} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm text-zinc-200">
                  {c.index}. {c.title}
                </div>
                <div
                  className={`text-[10px] uppercase tracking-wide ${
                    c.status === "done"
                      ? "text-emerald-400"
                      : c.status === "failed"
                        ? "text-red-400"
                        : c.status === "rendering"
                          ? "text-indigo-300"
                          : "text-zinc-600"
                  }`}
                >
                  {c.status === "pending" ? "queued" : c.status}
                </div>
              </div>
            </li>
          ))}
        </ul>

        <p className="text-xs text-zinc-600">
          Each clip takes about 1–2 minutes. This page auto-refreshes as each
          one lands.
        </p>

        <WaitGame />
      </div>
    </div>
  );
}

function StatusDot({ status }: { status: string }) {
  if (status === "done") {
    return (
      <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-emerald-500/20">
        <svg viewBox="0 0 12 12" className="h-3 w-3 text-emerald-400">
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
  if (status === "rendering") {
    return (
      <span className="relative flex h-5 w-5 flex-shrink-0 items-center justify-center">
        <span className="absolute h-full w-full animate-ping rounded-full bg-indigo-500/40" />
        <span className="relative h-2 w-2 rounded-full bg-indigo-400" />
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-red-500/20">
        <svg viewBox="0 0 12 12" className="h-3 w-3 text-red-400">
          <path
            d="M3 3l6 6M9 3l-6 6"
            stroke="currentColor"
            strokeWidth="2"
            fill="none"
            strokeLinecap="round"
          />
        </svg>
      </span>
    );
  }
  return (
    <span className="h-5 w-5 flex-shrink-0 rounded-full border border-zinc-800" />
  );
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s === 0 ? `${m}m` : `${m}m ${s}s`;
}
