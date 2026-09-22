"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { startRender, toggleClipSelected } from "@/app/actions/projects";
import { DEFAULT_STYLE, StylePanel, type RenderStyle } from "@/components/style-panel";
import { StylePreview } from "@/components/style-preview";

export type ClipRow = {
  id: string;
  candidate_index: number;
  title: string;
  start_seconds: number;
  end_seconds: number;
  speaker_label: string | null;
  transcript_excerpt: string | null;
  pull_quote: string | null;
  selected: boolean;
  caption_x: string | null;
  caption_instagram: string | null;
  caption_youtube: string | null;
  caption_linkedin: string | null;
};

export function ClipsPicker({
  clips: initialClips,
  projectId,
}: {
  clips: ClipRow[];
  projectId: string;
}) {
  const router = useRouter();
  const [clips, setClips] = useState(initialClips);
  const [isPending, startTransition] = useTransition();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [style, setStyle] = useState<RenderStyle>(DEFAULT_STYLE);

  const selectedCount = clips.filter((c) => c.selected).length;

  function toggle(clipId: string, next: boolean) {
    setClips((prev) =>
      prev.map((c) => (c.id === clipId ? { ...c, selected: next } : c)),
    );
    startTransition(async () => {
      await toggleClipSelected(clipId, next);
    });
  }

  function selectAll() {
    const next = !clips.every((c) => c.selected);
    setClips((prev) => prev.map((c) => ({ ...c, selected: next })));
    startTransition(async () => {
      await Promise.all(clips.map((c) => toggleClipSelected(c.id, next)));
    });
  }

  async function onRender() {
    if (selectedCount === 0) return;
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
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between rounded-md border border-zinc-800 bg-zinc-950 px-4 py-3 text-sm">
        <span>
          <span className="font-semibold text-white">{selectedCount}</span>
          <span className="text-zinc-400"> of {clips.length} selected</span>
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={selectAll}
            disabled={isPending || rendering}
            className="rounded border border-zinc-700 px-3 py-1 text-xs hover:border-zinc-500 disabled:opacity-50"
          >
            {clips.every((c) => c.selected) ? "Clear all" : "Select all"}
          </button>
        </div>
      </div>

      {clips.map((clip) => (
        <ClipCard
          key={clip.id}
          clip={clip}
          expanded={expanded === clip.id}
          onToggleExpand={() =>
            setExpanded((prev) => (prev === clip.id ? null : clip.id))
          }
          onToggleSelect={(next) => toggle(clip.id, next)}
          disabled={rendering}
        />
      ))}

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[1fr_minmax(280px,360px)]">
        <StylePanel style={style} onChange={setStyle} disabled={rendering} />
        <div className="lg:sticky lg:top-4 lg:self-start">
          <StylePreview style={style} />
        </div>
      </div>

      {error ? (
        <p className="rounded-md border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-300">
          {error}
        </p>
      ) : null}

      <div className="sticky bottom-4 mt-6 flex justify-end">
        <button
          type="button"
          onClick={onRender}
          disabled={selectedCount === 0 || rendering}
          className="rounded-md bg-indigo-500 px-6 py-3 font-medium text-white shadow-lg transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {rendering
            ? "Kicking off render…"
            : `Render ${selectedCount} clip${selectedCount === 1 ? "" : "s"} →`}
        </button>
      </div>
    </div>
  );
}

function ClipCard({
  clip,
  expanded,
  onToggleExpand,
  onToggleSelect,
  disabled,
}: {
  clip: ClipRow;
  expanded: boolean;
  onToggleExpand: () => void;
  onToggleSelect: (next: boolean) => void;
  disabled: boolean;
}) {
  const duration = clip.end_seconds - clip.start_seconds;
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
          onChange={(e) => onToggleSelect(e.target.checked)}
          disabled={disabled}
          className="mt-1 h-5 w-5 cursor-pointer accent-indigo-500 disabled:opacity-50"
        />
        <div className="flex-1">
          <div className="flex items-center gap-2 text-sm text-zinc-400">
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
            <p className="mt-3 text-sm text-zinc-400">
              {clip.transcript_excerpt}
            </p>
          ) : null}

          {clip.caption_x ? (
            <button
              type="button"
              onClick={onToggleExpand}
              className="mt-3 text-xs text-zinc-500 hover:text-zinc-300"
            >
              {expanded ? "Hide caption" : "Show caption"}
            </button>
          ) : null}

          {expanded && clip.caption_x ? (
            <div className="mt-3 rounded border border-zinc-800 bg-black p-3">
              <p className="whitespace-pre-line text-sm text-zinc-300">
                {clip.caption_x}
              </p>
            </div>
          ) : null}
        </div>
      </div>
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
