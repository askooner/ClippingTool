"use client";

import { useEffect, useState, useTransition } from "react";

import { pushClipToTypefully } from "@/app/actions/integrations";

type Schedule = "now" | "next-slot" | "custom";

export function PushToTypefullyButton({
  clipId,
  captionText,
  shareUrl,
}: {
  clipId: string;
  captionText: string;
  shareUrl: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Push caption to Typefully"
        className="flex items-center gap-1.5 rounded border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-200 hover:border-zinc-500"
      >
        <span className="flex h-4 w-4 items-center justify-center rounded-sm bg-black text-[9px] font-bold text-indigo-300">
          T
        </span>
        Push to Typefully
      </button>
      {open ? (
        <PushDialog
          clipId={clipId}
          captionText={captionText}
          shareUrl={shareUrl}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

function PushDialog({
  clipId,
  captionText,
  shareUrl,
  onClose,
}: {
  clipId: string;
  captionText: string;
  shareUrl: string;
  onClose: () => void;
}) {
  const [schedule, setSchedule] = useState<Schedule>("next-slot");
  const [customIso, setCustomIso] = useState(defaultCustomIso());
  const [threadify, setThreadify] = useState(true);
  const [includeShareLink, setIncludeShareLink] = useState(false);
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    shareUrl: string | undefined;
    draftId: string | undefined;
  } | null>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  function onPush() {
    setError(null);
    const opts: {
      schedule?: string;
      threadify: boolean;
      extraTail?: string;
    } = { threadify };
    if (schedule === "next-slot") opts.schedule = "next-free-slot";
    if (schedule === "custom") {
      const d = new Date(customIso);
      if (Number.isNaN(d.getTime())) {
        setError("Enter a valid date/time.");
        return;
      }
      opts.schedule = d.toISOString();
    }
    if (includeShareLink) opts.extraTail = shareUrl;

    startTransition(async () => {
      const res = await pushClipToTypefully(clipId, opts);
      if (!res.ok) {
        setError(res.error ?? "Push failed.");
        return;
      }
      setResult({ shareUrl: res.shareUrl, draftId: res.draftId });
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        role="button"
        tabIndex={-1}
        aria-label="Close"
        onClick={() => (busy ? null : onClose())}
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
      />
      <div
        role="dialog"
        aria-modal="true"
        className="relative w-full max-w-lg overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl"
      >
        <div className="border-b border-zinc-900 px-5 py-3">
          <h2 className="text-sm font-semibold text-white">
            Push to Typefully
          </h2>
        </div>

        {result ? (
          <div className="flex flex-col gap-4 p-5 text-sm">
            <div className="flex items-start gap-3 rounded-md border border-emerald-900/60 bg-emerald-500/10 p-3">
              <span className="mt-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/25">
                <svg viewBox="0 0 12 12" className="h-3 w-3 text-emerald-300">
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
              <div>
                <div className="font-semibold text-emerald-200">
                  Draft created
                </div>
                <div className="mt-0.5 text-xs text-emerald-100/80">
                  Open the draft in Typefully to attach the MP4 and schedule.
                </div>
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {result.shareUrl ? (
                <a
                  href={result.shareUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-md bg-indigo-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-400"
                >
                  Open in Typefully →
                </a>
              ) : (
                <a
                  href="https://typefully.com/drafts"
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-md bg-indigo-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-400"
                >
                  Open Typefully →
                </a>
              )}
              <button
                type="button"
                onClick={onClose}
                className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 hover:border-zinc-500"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-4 p-5 text-sm">
              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wide text-zinc-500">
                  Caption
                </label>
                <div className="mt-2 max-h-40 overflow-y-auto rounded-md border border-zinc-800 bg-black px-3 py-2 text-xs text-zinc-300 whitespace-pre-wrap">
                  {captionText || (
                    <span className="italic text-zinc-600">No caption yet.</span>
                  )}
                </div>
                <p className="mt-1 text-[10px] text-zinc-600">
                  Sent as-is to Typefully. Edit in the caption editor before
                  pushing if you want changes.
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wide text-zinc-500">
                  Schedule
                </label>
                <div className="mt-2 flex flex-wrap gap-1">
                  <SchedChip
                    active={schedule === "next-slot"}
                    onClick={() => setSchedule("next-slot")}
                  >
                    Next free slot
                  </SchedChip>
                  <SchedChip
                    active={schedule === "custom"}
                    onClick={() => setSchedule("custom")}
                  >
                    Custom time
                  </SchedChip>
                  <SchedChip
                    active={schedule === "now"}
                    onClick={() => setSchedule("now")}
                  >
                    Just save draft
                  </SchedChip>
                </div>
                {schedule === "custom" ? (
                  <input
                    type="datetime-local"
                    value={customIso}
                    onChange={(e) => setCustomIso(e.target.value)}
                    className="mt-2 w-full rounded-md border border-zinc-800 bg-black px-3 py-1.5 text-sm text-white focus:border-indigo-400 focus:outline-none"
                  />
                ) : null}
              </div>

              <div className="flex flex-col gap-1.5 text-xs">
                <label className="flex cursor-pointer items-center gap-2 text-zinc-300">
                  <input
                    type="checkbox"
                    checked={threadify}
                    onChange={(e) => setThreadify(e.target.checked)}
                    className="h-3.5 w-3.5 accent-indigo-500"
                  />
                  Threadify (split into a thread when it hits X&rsquo;s
                  character limit)
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-zinc-300">
                  <input
                    type="checkbox"
                    checked={includeShareLink}
                    onChange={(e) => setIncludeShareLink(e.target.checked)}
                    className="h-3.5 w-3.5 accent-indigo-500"
                  />
                  Append Clip Engine share link so you can preview the clip
                  from the draft
                </label>
              </div>

              {error ? (
                <div className="rounded border border-red-900/60 bg-red-950/30 px-3 py-2 text-xs text-red-300">
                  {error}
                </div>
              ) : null}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-900 bg-zinc-950/60 p-3">
              <button
                type="button"
                onClick={onClose}
                disabled={busy}
                className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 hover:border-zinc-500 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onPush}
                disabled={busy || !captionText.trim()}
                className="rounded-md bg-indigo-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-400 disabled:opacity-50"
              >
                {busy ? "Pushing…" : "Push to Typefully"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function SchedChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded px-2.5 py-1 text-xs font-medium transition ${
        active
          ? "bg-indigo-500 text-white"
          : "border border-zinc-800 text-zinc-300 hover:border-zinc-600"
      }`}
    >
      {children}
    </button>
  );
}

function defaultCustomIso(): string {
  // datetime-local wants YYYY-MM-DDTHH:MM in local time. Default to
  // "tomorrow at 09:00 local".
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
