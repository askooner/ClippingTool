"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import {
  startRender,
  toggleClipSelected,
  updateClipCaption,
} from "@/app/actions/projects";
import { DEFAULT_STYLE, StylePanel, type RenderStyle } from "@/components/style-panel";
import { StylePreview } from "@/components/style-preview";

export type BoardClip = {
  id: string;
  candidate_index: number;
  title: string;
  start_seconds: number;
  end_seconds: number;
  speaker_label: string | null;
  transcript_excerpt: string | null;
  transcript_raw: string | null;
  pull_quote: string | null;
  selected: boolean;
  aspect_ratio: string | null;
  render_status: string;
  error_message: string | null;
  caption_x: string | null;
  caption_instagram: string | null;
  caption_youtube: string | null;
  caption_linkedin: string | null;
};

export function ClipsBoard({
  clips: initialClips,
  projectId,
  signedUrls,
}: {
  clips: BoardClip[];
  projectId: string;
  signedUrls: Record<string, string>;
}) {
  const router = useRouter();
  const [clips, setClips] = useState(initialClips);
  const [isPending, startTransition] = useTransition();
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [style, setStyle] = useState<RenderStyle>(DEFAULT_STYLE);

  const rendered = clips.filter((c) => c.render_status === "done");
  const candidates = clips.filter((c) => c.render_status !== "done");
  const selectedCandidateCount = candidates.filter((c) => c.selected).length;

  function toggle(clipId: string, next: boolean) {
    setClips((prev) =>
      prev.map((c) => (c.id === clipId ? { ...c, selected: next } : c)),
    );
    startTransition(async () => {
      await toggleClipSelected(clipId, next);
    });
  }

  function updateCaption(clipId: string, captionX: string) {
    setClips((prev) =>
      prev.map((c) => (c.id === clipId ? { ...c, caption_x: captionX } : c)),
    );
  }

  function selectAllCandidates() {
    const allSelected = candidates.every((c) => c.selected);
    const next = !allSelected;
    setClips((prev) =>
      prev.map((c) =>
        c.render_status !== "done" ? { ...c, selected: next } : c,
      ),
    );
    startTransition(async () => {
      await Promise.all(
        candidates.map((c) => toggleClipSelected(c.id, next)),
      );
    });
  }

  async function onRender() {
    if (selectedCandidateCount === 0) return;
    setError(null);
    setRendering(true);
    const result = await startRender(projectId, style);
    if (!result.ok) {
      setError(result.error ?? "Something went wrong.");
      setRendering(false);
      return;
    }
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-8">
      {rendered.length > 0 ? (
        <section>
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg font-semibold">
              {rendered.length} clip{rendered.length === 1 ? "" : "s"} ready to ship
            </h2>
            <span className="text-xs text-zinc-500">
              Preview, tweak the caption, download.
            </span>
          </div>
          <div className="mt-4 grid gap-6">
            {rendered.map((c) => (
              <RenderedClipCard
                key={c.id}
                clip={c}
                videoUrl={signedUrls[c.id]}
                onCaptionChange={(cap) => updateCaption(c.id, cap)}
              />
            ))}
          </div>
        </section>
      ) : null}

      {candidates.length > 0 ? (
        <section>
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg font-semibold">
              {rendered.length > 0
                ? `More from this episode (${candidates.length})`
                : `${candidates.length} clip candidates`}
            </h2>
            <button
              type="button"
              onClick={selectAllCandidates}
              disabled={isPending || rendering}
              className="rounded border border-zinc-700 px-3 py-1 text-xs hover:border-zinc-500 disabled:opacity-50"
            >
              {candidates.every((c) => c.selected) ? "Clear all" : "Select all"}
            </button>
          </div>
          <p className="mt-1 text-xs text-zinc-500">
            Tick the ones you want next. Style below applies to whatever you render.
          </p>

          <div className="mt-4 grid gap-3">
            {candidates.map((c) => (
              <CandidateRow
                key={c.id}
                clip={c}
                onToggle={(next) => toggle(c.id, next)}
                onCaptionChange={(cap) => updateCaption(c.id, cap)}
                disabled={rendering}
              />
            ))}
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-[1fr_minmax(280px,360px)]">
            <StylePanel style={style} onChange={setStyle} disabled={rendering} />
            <div className="lg:sticky lg:top-4 lg:self-start">
              <StylePreview style={style} />
            </div>
          </div>

          {error ? (
            <p className="mt-4 rounded-md border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-300">
              {error}
            </p>
          ) : null}

          <div className="sticky bottom-4 mt-6 flex justify-end">
            <button
              type="button"
              onClick={onRender}
              disabled={selectedCandidateCount === 0 || rendering}
              className="rounded-md bg-indigo-500 px-6 py-3 font-medium text-white shadow-lg transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {rendering
                ? "Kicking off render…"
                : `Render ${selectedCandidateCount} more →`}
            </button>
          </div>
        </section>
      ) : rendered.length > 0 ? (
        <p className="rounded-md border border-zinc-800 bg-zinc-950 p-4 text-sm text-zinc-400">
          All candidates from this project have been rendered. Nice.
        </p>
      ) : null}
    </div>
  );
}

function RenderedClipCard({
  clip,
  videoUrl,
  onCaptionChange,
}: {
  clip: BoardClip;
  videoUrl: string | undefined;
  onCaptionChange: (nextCaption: string) => void;
}) {
  const duration = clip.end_seconds - clip.start_seconds;
  return (
    <div className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
      <div className="grid gap-0 md:grid-cols-[minmax(260px,340px)_1fr]">
        <div className="bg-black">
          {videoUrl ? (
            <video
              src={videoUrl}
              controls
              playsInline
              preload="metadata"
              className="block h-full max-h-[520px] w-full object-contain"
            />
          ) : (
            <div className="flex aspect-[9/16] items-center justify-center text-xs text-zinc-500">
              Preview unavailable — reload the page.
            </div>
          )}
        </div>
        <div className="flex min-w-0 flex-col p-5">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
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
              <h3 className="mt-1 truncate text-base font-semibold text-white">
                {clip.candidate_index}. {clip.title}
              </h3>
            </div>
            <ForceDownloadButton
              videoUrl={videoUrl}
              filename={buildFilename(clip)}
            />
          </div>

          <div className="mt-4 flex-1">
            <CaptionEditor
              clipId={clip.id}
              initial={clip.caption_x ?? ""}
              onChange={onCaptionChange}
            />
          </div>

          <FidelityPanel
            pullQuote={clip.pull_quote}
            rawTranscript={clip.transcript_raw}
          />
        </div>
      </div>
    </div>
  );
}

function CandidateRow({
  clip,
  onToggle,
  onCaptionChange,
  disabled,
}: {
  clip: BoardClip;
  onToggle: (next: boolean) => void;
  onCaptionChange: (nextCaption: string) => void;
  disabled: boolean;
}) {
  const [showCaption, setShowCaption] = useState(false);
  const duration = clip.end_seconds - clip.start_seconds;
  const failed = clip.render_status === "failed";

  return (
    <div
      className={`rounded-lg border bg-zinc-950 transition ${
        clip.selected ? "border-indigo-500" : "border-zinc-800"
      }`}
    >
      <div className="flex items-start gap-4 p-5">
        <input
          type="checkbox"
          checked={clip.selected}
          onChange={(e) => onToggle(e.target.checked)}
          disabled={disabled}
          className="mt-1 h-5 w-5 cursor-pointer accent-indigo-500 disabled:opacity-50"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-sm text-zinc-400">
            <span className="font-mono">
              {formatTime(clip.start_seconds)} – {formatTime(clip.end_seconds)}
            </span>
            <span>·</span>
            <span>{formatDuration(duration)}</span>
            {clip.speaker_label ? (
              <>
                <span>·</span>
                <span>{clip.speaker_label}</span>
              </>
            ) : null}
            {failed ? (
              <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-xs text-red-300">
                previous render failed
              </span>
            ) : null}
          </div>
          <h3 className="mt-1 text-lg font-semibold text-white">
            {clip.candidate_index}. {clip.title}
          </h3>
          {clip.pull_quote ? (
            <blockquote className="mt-3 border-l-2 border-indigo-500 pl-3 italic text-zinc-300">
              &ldquo;{clip.pull_quote}&rdquo;
            </blockquote>
          ) : null}
          {clip.transcript_excerpt ? (
            <p className="mt-3 text-sm text-zinc-400">{clip.transcript_excerpt}</p>
          ) : null}

          <button
            type="button"
            onClick={() => setShowCaption((prev) => !prev)}
            className="mt-3 text-xs text-zinc-500 hover:text-zinc-300"
          >
            {showCaption ? "Hide caption editor" : "Edit caption"}
          </button>

          {showCaption ? (
            <div className="mt-3">
              <CaptionEditor
                clipId={clip.id}
                initial={clip.caption_x ?? ""}
                onChange={onCaptionChange}
              />
            </div>
          ) : null}

          <FidelityPanel
            pullQuote={clip.pull_quote}
            rawTranscript={clip.transcript_raw}
          />

          {failed && clip.error_message ? (
            <details className="mt-3 rounded border border-red-900/60 bg-red-950/20 p-2 text-xs">
              <summary className="cursor-pointer text-red-300">
                Show last error
              </summary>
              <pre className="mt-2 whitespace-pre-wrap break-all font-mono text-[11px] text-red-200/90">
                {clip.error_message}
              </pre>
            </details>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function normalizeForMatch(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function FidelityPanel({
  pullQuote,
  rawTranscript,
}: {
  pullQuote: string | null;
  rawTranscript: string | null;
}) {
  const [open, setOpen] = useState(false);
  if (!rawTranscript) return null;

  const pq = (pullQuote || "").trim();
  const rawN = normalizeForMatch(rawTranscript);
  const pqN = normalizeForMatch(pq).slice(0, 80);
  const matched = pq ? (pqN ? rawN.includes(pqN) : true) : true;

  return (
    <div
      className={`mt-4 rounded-md border text-xs ${
        matched
          ? "border-zinc-800 bg-zinc-950"
          : "border-amber-800/70 bg-amber-950/20"
      }`}
    >
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left"
      >
        <span
          className={
            matched ? "text-zinc-400" : "font-medium text-amber-300"
          }
        >
          {matched
            ? "Actual transcript matches caption"
            : "⚠ Caption may not match audio — verify below"}
        </span>
        <span className="text-zinc-500">
          {open ? "Hide" : "Show"} raw transcript
        </span>
      </button>
      {open ? (
        <div className="border-t border-zinc-800 px-3 py-3">
          <p className="whitespace-pre-wrap text-zinc-300">{rawTranscript}</p>
        </div>
      ) : null}
    </div>
  );
}

function CaptionEditor({
  clipId,
  initial,
  onChange,
}: {
  clipId: string;
  initial: string;
  onChange: (next: string) => void;
}) {
  const [value, setValue] = useState(initial);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(
    "idle",
  );
  const [copied, setCopied] = useState(false);

  // Bring local state back into sync if the parent replaces the clip
  // (e.g. after a refresh).
  useEffect(() => {
    setValue(initial);
  }, [initial]);

  async function persist(next: string) {
    setStatus("saving");
    const result = await updateClipCaption(clipId, next);
    if (result.ok) {
      setStatus("saved");
      onChange(next);
      setTimeout(() => setStatus("idle"), 1200);
    } else {
      setStatus("error");
    }
  }

  async function onCopy() {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="rounded-md border border-zinc-800 bg-black">
      <textarea
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => {
          if (value !== initial) persist(value);
        }}
        rows={8}
        className="block w-full resize-y rounded-md bg-transparent px-3 py-2 text-sm text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
        placeholder="Caption goes here…"
      />
      <div className="flex items-center justify-between border-t border-zinc-800 px-3 py-2 text-[11px] text-zinc-500">
        <span>
          {status === "saving"
            ? "Saving…"
            : status === "saved"
              ? "Saved ✓"
              : status === "error"
                ? "Save failed — try again"
                : `${value.length} chars`}
        </span>
        <button
          type="button"
          onClick={onCopy}
          className="rounded border border-zinc-700 px-2.5 py-1 text-xs text-zinc-200 hover:border-zinc-500"
        >
          {copied ? "Copied ✓" : "Copy caption"}
        </button>
      </div>
    </div>
  );
}

function ForceDownloadButton({
  videoUrl,
  filename,
}: {
  videoUrl: string | undefined;
  filename: string;
}) {
  const [busy, setBusy] = useState(false);

  async function onClick() {
    if (!videoUrl) return;
    setBusy(true);
    try {
      // Fetch to blob so the browser actually saves the file instead
      // of navigating to a signed URL and opening its own preview tab.
      const res = await fetch(videoUrl);
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Free the blob after a beat.
      setTimeout(() => URL.revokeObjectURL(objUrl), 5_000);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy || !videoUrl}
      className="flex-shrink-0 rounded bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-400 disabled:opacity-60"
    >
      {busy ? "Downloading…" : "Download MP4"}
    </button>
  );
}

function buildFilename(clip: BoardClip): string {
  const slug = clip.title.replace(/[^a-z0-9]+/gi, "_").replace(/^_+|_+$/g, "");
  return `${String(clip.candidate_index).padStart(2, "0")}_${slug}.mp4`;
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
