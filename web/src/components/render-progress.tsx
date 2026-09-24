"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { cancelRender } from "@/app/actions/projects";
import { WaitGame } from "@/components/wait-game";

type Clip = {
  id: string;
  index: number;
  title: string;
  status: string;
};

const APPROX_SEC_PER_CLIP = 90; // T4 render + reframe + burn + upload

export function RenderProgress({
  projectId,
  clips,
}: {
  projectId: string;
  clips: Clip[];
}) {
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
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="text-xl font-semibold text-white">
              Rendering clips
            </h2>
            <div className="flex flex-wrap items-center gap-3">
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
              <CancelRenderButton projectId={projectId} />
            </div>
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

function CancelRenderButton({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onConfirm() {
    setError(null);
    startTransition(async () => {
      const res = await cancelRender(projectId);
      if (!res.ok) {
        setError(res.error ?? "Cancel failed.");
        return;
      }
      setConfirming(false);
      router.refresh();
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="rounded-md border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:border-zinc-500 hover:text-white"
      >
        Cancel render
      </button>
      {confirming ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            role="button"
            tabIndex={-1}
            aria-label="Close"
            onClick={() => !busy && setConfirming(false)}
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
          />
          <div
            role="dialog"
            aria-modal="true"
            className="relative w-full max-w-md overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl"
          >
            <div className="p-5">
              <h2 className="text-lg font-semibold text-white">
                Cancel this render?
              </h2>
              <p className="mt-2 text-sm text-zinc-400">
                Sends you back to the candidate view so you can re-select or
                retune. Clips that are{" "}
                <span className="text-zinc-200">already in flight</span> on the
                worker will still finish and show up as ready in the project
                — we can&rsquo;t stop them mid-render. You can delete those or
                use them if they turn out fine.
              </p>
              {error ? (
                <div className="mt-3 rounded border border-red-900/60 bg-red-950/30 px-3 py-2 text-xs text-red-300">
                  {error}
                </div>
              ) : null}
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-zinc-900 bg-zinc-950/60 p-3">
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={busy}
                className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 hover:border-zinc-500 disabled:opacity-50"
              >
                Keep going
              </button>
              <button
                type="button"
                onClick={onConfirm}
                disabled={busy}
                className="rounded-md bg-red-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-400 disabled:opacity-50"
              >
                {busy ? "Cancelling…" : "Cancel render"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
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
