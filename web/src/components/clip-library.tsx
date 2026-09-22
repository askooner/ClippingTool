"use client";

import { useState } from "react";

import { getClipDownloadUrl } from "@/app/actions/projects";

export type LibraryClip = {
  id: string;
  candidate_index: number;
  title: string;
  start_seconds: number;
  end_seconds: number;
  speaker_label: string | null;
  aspect_ratio: string | null;
  render_status: string;
  caption_x: string | null;
  error_message: string | null;
};

export function ClipLibrary({ clips }: { clips: LibraryClip[] }) {
  return (
    <div className="grid gap-3">
      {clips.map((c) => (
        <ClipRow key={c.id} clip={c} />
      ))}
    </div>
  );
}

function ClipRow({ clip }: { clip: LibraryClip }) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const duration = clip.end_seconds - clip.start_seconds;

  async function onDownload() {
    setBusy(true);
    const url = await getClipDownloadUrl(clip.id);
    setBusy(false);
    if (!url) {
      alert("Clip not ready yet.");
      return;
    }
    // Open in new tab so the browser saves it
    const a = document.createElement("a");
    a.href = url;
    a.download = `${clip.candidate_index}_${clip.title.replace(/[^a-z0-9]+/gi, "_")}.mp4`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  async function onCopyCaption() {
    if (!clip.caption_x) return;
    await navigator.clipboard.writeText(clip.caption_x);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const ready = clip.render_status === "done";
  const failed = clip.render_status === "failed";

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs text-zinc-500">
            <span className="font-mono">
              {formatTime(clip.start_seconds)} – {formatTime(clip.end_seconds)}
            </span>
            <span>·</span>
            <span>{formatDuration(duration)}</span>
            {clip.aspect_ratio ? (
              <>
                <span>·</span>
                <span>{clip.aspect_ratio}</span>
              </>
            ) : null}
            {clip.speaker_label ? (
              <>
                <span>·</span>
                <span>{clip.speaker_label}</span>
              </>
            ) : null}
          </div>
          <h3 className="mt-1 font-semibold text-white">
            {clip.candidate_index}. {clip.title}
          </h3>
        </div>

        <div className="flex flex-shrink-0 items-center gap-2">
          {failed ? (
            <span className="rounded-full bg-red-500/20 px-2.5 py-1 text-xs text-red-300">
              failed
            </span>
          ) : !ready ? (
            <span className="rounded-full bg-indigo-500/20 px-2.5 py-1 text-xs text-indigo-300">
              rendering…
            </span>
          ) : (
            <>
              {clip.caption_x ? (
                <button
                  type="button"
                  onClick={onCopyCaption}
                  className="rounded border border-zinc-700 px-3 py-1.5 text-xs hover:border-zinc-500"
                >
                  {copied ? "Copied ✓" : "Copy caption"}
                </button>
              ) : null}
              <button
                type="button"
                onClick={onDownload}
                disabled={busy}
                className="rounded bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-400 disabled:opacity-60"
              >
                {busy ? "…" : "Download"}
              </button>
            </>
          )}
        </div>
      </div>

      {failed && clip.error_message ? (
        <details className="mt-3 rounded border border-red-900/60 bg-red-950/20 p-3 text-xs">
          <summary className="cursor-pointer text-red-300">
            Show why it failed
          </summary>
          <pre className="mt-2 whitespace-pre-wrap break-all font-mono text-[11px] text-red-200/90">
            {clip.error_message}
          </pre>
        </details>
      ) : null}
    </div>
  );
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  if (m === 0) return `${s}s`;
  return `${m}m ${s}s`;
}
