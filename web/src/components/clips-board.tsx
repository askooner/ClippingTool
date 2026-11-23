"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";

import {
  getSourcePreviewUrl,
  regenerateClipCaption,
  retryRenderClip,
  startRender,
  toggleClipSelected,
  updateClipCaption,
  updateClipStyle,
} from "@/app/actions/projects";
import { ClipPreview } from "@/components/clip-preview";
import { DEFAULT_STYLE, StylePanel, type RenderStyle } from "@/components/style-panel";
import { PushToTypefullyButton } from "@/components/push-to-typefully";
import { TrimWidget } from "@/components/trim-widget";
import { MAX_CLIP_SECONDS } from "@/lib/clip-limits";
import { VideoPlayer } from "@/components/video-player";

export type BoardClip = {
  id: string;
  candidate_index: number;
  title: string;
  start_seconds: number;
  end_seconds: number;
  speaker_label: string | null;
  transcript_excerpt: string | null;
  transcript_raw: string | null;
  transcript_segments: Array<{ start: number; end: number; text: string }> | null;
  pull_quote: string | null;
  selected: boolean;
  aspect_ratio: string | null;
  caption_style: Record<string, unknown> | null;
  style_locked: boolean;
  render_status: string;
  error_message: string | null;
  // Set by analyze when a clip lands on / over the max duration —
  // almost always means the end was chosen by the cap, not the
  // thought. Flagged clips can't be rendered until retrimmed.
  boundary_flag: string | null;
  caption_x: string | null;
  // Caption guide output: hook options (recommended first) and what a
  // human should verify before posting.
  caption_hooks: string[] | null;
  caption_notes: { checks?: string[]; sources?: string[] } | null;
  caption_instagram: string | null;
  caption_youtube: string | null;
  caption_linkedin: string | null;
};

/**
 * Focus-mode layout for a project.
 * - Left rail: compact list of every clip, with checkbox + status.
 * - Main pane: the focused clip only — video (if rendered) or
 *   style controls (if candidate), caption editor, fidelity pill.
 * - Sticky action bar: render-selected control when anything is
 *   ticked.
 * Style panel is shared across all candidates in one render batch,
 * so it lives at the top of the main pane when a candidate is
 * focused. Rendered clips have their style baked in — the panel
 * disappears for them.
 */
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
  const [focusedId, setFocusedId] = useState<string>(
    initialClips.find((c) => c.render_status === "done")?.id ??
      initialClips[0]?.id ??
      "",
  );

  // Fetch the source preview once per project so the candidate
  // editor can scrub against real video (YouTube iframe or signed
  // upload URL). Cheap: one server round-trip per page load.
  const [preview, setPreview] = useState<{
    kind: "youtube_url" | "upload";
    source_ref: string;
    url: string | null;
  } | null>(null);
  useEffect(() => {
    let cancelled = false;
    getSourcePreviewUrl(projectId).then((res) => {
      if (cancelled) return;
      if (res.ok && res.kind && res.source_ref) {
        setPreview({
          kind: res.kind as "youtube_url" | "upload",
          source_ref: res.source_ref,
          url: res.url ?? null,
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  // Keyboard nav: j/k or ↑/↓ move between clips in the rail. Skip
  // when the user is typing in an input/textarea so we don't hijack
  // the caption editor.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      const tag = t?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        t?.isContentEditable
      ) {
        return;
      }
      const step =
        e.key === "j" || e.key === "ArrowDown"
          ? 1
          : e.key === "k" || e.key === "ArrowUp"
            ? -1
            : 0;
      if (!step) return;
      e.preventDefault();
      setClips((current) => {
        const idx = current.findIndex((c) => c.id === focusedId);
        if (idx === -1) return current;
        const next = current[Math.max(0, Math.min(current.length - 1, idx + step))];
        if (next) setFocusedId(next.id);
        return current;
      });
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focusedId]);

  // Keep local state in sync when the parent hands us fresh clips
  // (after router.refresh).
  useEffect(() => {
    setClips(initialClips);
  }, [initialClips]);

  const focused = useMemo(
    () => clips.find((c) => c.id === focusedId) ?? clips[0] ?? null,
    [clips, focusedId],
  );

  const selectedCandidateCount = clips.filter(
    (c) => c.selected && c.render_status !== "done",
  ).length;

  function toggle(clipId: string, next: boolean) {
    setClips((prev) =>
      prev.map((c) => (c.id === clipId ? { ...c, selected: next } : c)),
    );
    startTransition(async () => {
      await toggleClipSelected(clipId, next);
    });
  }

  function bulkToggle(next: boolean) {
    // Only apply to candidates — never touch already-rendered clips.
    const candidates = clips.filter(
      (c) => c.render_status !== "done" && !(next && c.boundary_flag),
    );
    const ids = new Set(candidates.map((c) => c.id));
    setClips((prev) =>
      prev.map((c) => (ids.has(c.id) ? { ...c, selected: next } : c)),
    );
    startTransition(async () => {
      await Promise.all(candidates.map((c) => toggleClipSelected(c.id, next)));
    });
  }

  function updateCaption(clipId: string, captionX: string) {
    setClips((prev) =>
      prev.map((c) => (c.id === clipId ? { ...c, caption_x: captionX } : c)),
    );
  }

  function updateRange(clipId: string, start: number, end: number) {
    setClips((prev) =>
      prev.map((c) =>
        c.id === clipId
          ? { ...c, start_seconds: start, end_seconds: end, boundary_flag: null }
          : c,
      ),
    );
  }

  function saveClipStyle(clipId: string, next: RenderStyle) {
    // Optimistic: mark this clip as locked + its style is `next`.
    setClips((prev) =>
      prev.map((c) =>
        c.id === clipId
          ? {
              ...c,
              style_locked: true,
              aspect_ratio: next.aspect_ratio,
              caption_style: next.caption_style as unknown as Record<
                string,
                unknown
              >,
            }
          : c,
      ),
    );
    startTransition(async () => {
      await updateClipStyle(clipId, {
        aspect_ratio: next.aspect_ratio,
        caption_style: next.caption_style as unknown as Record<string, unknown>,
      });
    });
  }

  function unlockClipStyle(clipId: string) {
    setClips((prev) =>
      prev.map((c) =>
        c.id === clipId ? { ...c, style_locked: false } : c,
      ),
    );
    startTransition(async () => {
      await updateClipStyle(
        clipId,
        {
          aspect_ratio: style.aspect_ratio,
          caption_style: style.caption_style as unknown as Record<
            string,
            unknown
          >,
        },
        { unlock: true },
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

  if (!focused) {
    return (
      <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-8 text-center text-zinc-400">
        No clips found.
      </div>
    );
  }

  const barVisible = selectedCandidateCount > 0 || !!error;
  return (
    <div className={`flex flex-col gap-4 ${barVisible ? "pb-24" : ""}`}>
      {/* Mobile: horizontal-scrolling rail at the top so users don't
          have to scroll 20 vertical cards to reach the focused clip. */}
      <div className="lg:hidden">
        <MobileRail
          clips={clips}
          focusedId={focused.id}
          onFocus={setFocusedId}
          onToggle={toggle}
          onBulkToggle={bulkToggle}
          disabled={rendering}
        />
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[240px_1fr] lg:gap-10">
        {/* Desktop: full vertical rail sidebar. */}
        <div className="hidden lg:block">
          <ClipRail
            clips={clips}
            focusedId={focused.id}
            onFocus={setFocusedId}
            onToggle={toggle}
            onBulkToggle={bulkToggle}
            disabled={rendering}
          />
        </div>

        <MainPane
          clip={focused}
          videoUrl={signedUrls[focused.id]}
          preview={preview}
          style={style}
          onStyleChange={setStyle}
          onClipStyleChange={(next) => saveClipStyle(focused.id, next)}
          onClipStyleUnlock={() => unlockClipStyle(focused.id)}
          onCaptionChange={(cap) => updateCaption(focused.id, cap)}
          onRangeChange={(s, e) => updateRange(focused.id, s, e)}
          onToggle={(next) => toggle(focused.id, next)}
          disabled={rendering}
        />
      </div>

      {barVisible ? (
        <div className="fixed inset-x-4 bottom-4 z-20 mx-auto flex w-auto max-w-3xl items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-950/95 p-3 shadow-2xl backdrop-blur sm:inset-x-0 sm:w-full sm:px-4">
          <div className="text-sm">
            {error ? (
              <span className="text-red-300">{error}</span>
            ) : (
              <span className="text-zinc-400">
                <span className="font-semibold text-white">
                  {selectedCandidateCount}
                </span>{" "}
                clip{selectedCandidateCount === 1 ? "" : "s"} selected · style
                applies to all
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onRender}
            disabled={selectedCandidateCount === 0 || rendering}
            className="rounded-md bg-indigo-500 px-5 py-2.5 text-sm font-medium text-white shadow transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {rendering
              ? "Kicking off render…"
              : `Render ${selectedCandidateCount} →`}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function ClipRail({
  clips,
  focusedId,
  onFocus,
  onToggle,
  onBulkToggle,
  disabled,
}: {
  clips: BoardClip[];
  focusedId: string;
  onFocus: (id: string) => void;
  onToggle: (id: string, next: boolean) => void;
  onBulkToggle: (next: boolean) => void;
  disabled: boolean;
}) {
  const candidates = clips.filter((c) => c.render_status !== "done");
  const allSelected =
    candidates.length > 0 && candidates.every((c) => c.selected);
  const anySelected = candidates.some((c) => c.selected);

  return (
    <aside className="lg:sticky lg:top-6 lg:h-[calc(100vh-3rem)] lg:overflow-y-auto">
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500">
          {clips.length} clip{clips.length === 1 ? "" : "s"}
        </span>
        {candidates.length > 0 ? (
          <button
            type="button"
            onClick={() => onBulkToggle(!allSelected)}
            disabled={disabled}
            className="text-[11px] text-zinc-500 hover:text-zinc-200 disabled:opacity-50"
          >
            {allSelected ? "Clear all" : "Select all"}
          </button>
        ) : null}
      </div>
      <ul className="flex flex-col gap-0.5">
        {clips.map((c) => (
          <li key={c.id}>
            <RailRow
              clip={c}
              focused={c.id === focusedId}
              onFocus={() => onFocus(c.id)}
              onToggle={(next) => onToggle(c.id, next)}
              disabled={disabled}
            />
          </li>
        ))}
      </ul>
    </aside>
  );
}

function MobileRail({
  clips,
  focusedId,
  onFocus,
  onToggle,
  onBulkToggle,
  disabled,
}: {
  clips: BoardClip[];
  focusedId: string;
  onFocus: (id: string) => void;
  onToggle: (id: string, next: boolean) => void;
  onBulkToggle: (next: boolean) => void;
  disabled: boolean;
}) {
  const candidates = clips.filter((c) => c.render_status !== "done");
  const allSelected =
    candidates.length > 0 && candidates.every((c) => c.selected);

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-950">
      <div className="flex items-center justify-between gap-2 border-b border-zinc-900 px-3 py-2">
        <span className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">
          {clips.length} clip{clips.length === 1 ? "" : "s"}
        </span>
        {candidates.length > 0 ? (
          <button
            type="button"
            onClick={() => onBulkToggle(!allSelected)}
            disabled={disabled}
            className="rounded border border-zinc-800 px-2 py-1 text-[10px] font-medium text-zinc-300 hover:border-zinc-600 disabled:opacity-50"
          >
            {allSelected ? "Clear all" : "Select all"}
          </button>
        ) : null}
      </div>
      <div className="flex snap-x snap-mandatory gap-2 overflow-x-auto p-3">
        {clips.map((c) => {
          const focused = c.id === focusedId;
          const isDone = c.render_status === "done";
          return (
            <div
              key={c.id}
              className={`flex min-w-[220px] max-w-[240px] snap-start flex-col gap-1 rounded-md border p-2 transition ${
                focused
                  ? "border-indigo-500 bg-indigo-500/10"
                  : "border-zinc-800 bg-zinc-950"
              }`}
            >
              <div className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={c.selected}
                  onChange={(e) => onToggle(c.id, e.target.checked)}
                  disabled={disabled || isDone}
                  title={
                    isDone
                      ? "Already rendered"
                      : c.boundary_flag
                        ? `${flagLabel(c.boundary_flag)} — you can still render it`
                        : "Include in render"
                  }
                  className="mt-1 h-4 w-4 flex-shrink-0 cursor-pointer accent-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
                />
                <button
                  type="button"
                  onClick={() => onFocus(c.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-1 text-[10px] font-mono text-zinc-500">
                    <span>{formatTime(c.start_seconds)}</span>
                    <span>·</span>
                    <span>{formatDuration(c.end_seconds - c.start_seconds)}</span>
                    {c.boundary_flag ? <FlagDot flag={c.boundary_flag} /> : null}
                    <StatusDot status={c.render_status} />
                  </div>
                  <div
                    className={`mt-0.5 line-clamp-2 text-xs ${
                      focused ? "font-semibold text-white" : "text-zinc-300"
                    }`}
                  >
                    {c.candidate_index}. {c.title}
                  </div>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function RailRow({
  clip,
  focused,
  onFocus,
  onToggle,
  disabled,
}: {
  clip: BoardClip;
  focused: boolean;
  onFocus: () => void;
  onToggle: (next: boolean) => void;
  disabled: boolean;
}) {
  const status = clip.render_status;
  const duration = clip.end_seconds - clip.start_seconds;

  return (
    <div
      className={`group flex items-start gap-3 rounded-lg px-3 py-2.5 transition ${
        focused
          ? "bg-zinc-900 ring-1 ring-inset ring-indigo-500/40"
          : "hover:bg-zinc-900/60"
      }`}
    >
      <input
        type="checkbox"
        checked={clip.selected}
        onChange={(e) => onToggle(e.target.checked)}
        disabled={disabled || status === "done"}
        title={
          status === "done"
            ? "Already rendered"
            : clip.boundary_flag
              ? `${flagLabel(clip.boundary_flag)} — you can still render it`
              : "Include in render"
        }
        className="mt-1 h-3.5 w-3.5 flex-shrink-0 cursor-pointer accent-indigo-500 disabled:cursor-not-allowed disabled:opacity-30"
      />
      <button type="button" onClick={onFocus} className="flex-1 text-left">
        <div
          className={`line-clamp-2 text-[13px] leading-snug ${
            focused ? "font-semibold text-white" : "text-zinc-300"
          }`}
        >
          <span className="text-zinc-600">{clip.candidate_index}.</span>{" "}
          {clip.title}
        </div>
        <div className="mt-1 flex items-center gap-1.5 text-[10px] font-mono text-zinc-600">
          <span>{formatTime(clip.start_seconds)}</span>
          <span>·</span>
          <span>{formatDuration(duration)}</span>
          {clip.boundary_flag ? <FlagDot flag={clip.boundary_flag} /> : null}
          <StatusDot status={status} />
        </div>
      </button>
    </div>
  );
}

function StatusDot({ status }: { status: string }) {
  if (status === "done") {
    return (
      <span className="ml-auto flex items-center gap-1 text-emerald-400">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
        ready
      </span>
    );
  }
  if (status === "rendering") {
    return (
      <span className="ml-auto flex items-center gap-1 text-indigo-300">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-indigo-400" />
        rendering
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="ml-auto flex items-center gap-1 text-red-400">
        <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
        failed
      </span>
    );
  }
  return null;
}

function MainPane({
  clip,
  videoUrl,
  preview,
  style,
  onStyleChange,
  onClipStyleChange,
  onClipStyleUnlock,
  onCaptionChange,
  onRangeChange,
  onToggle,
  disabled,
}: {
  clip: BoardClip;
  videoUrl: string | undefined;
  preview: {
    kind: "youtube_url" | "upload";
    source_ref: string;
    url: string | null;
  } | null;
  style: RenderStyle;
  onStyleChange: (next: RenderStyle) => void;
  onClipStyleChange: (next: RenderStyle) => void;
  onClipStyleUnlock: () => void;
  onCaptionChange: (next: string) => void;
  onRangeChange: (start: number, end: number) => void;
  onToggle: (next: boolean) => void;
  disabled: boolean;
}) {
  const rendered = clip.render_status === "done";
  const duration = clip.end_seconds - clip.start_seconds;
  // Open the style panel by default for first-time users so they
  // realize it's customizable. Remember the choice per browser.
  const [styleOpen, setStyleOpen] = useState<boolean>(true);

  // A rendered clip always shows its actual rendered style (that's
  // the source of truth for what's baked into the MP4). A candidate
  // shows its per-clip override when style_locked, otherwise the
  // batch style.
  const hasClipStyle = !!clip.caption_style;
  const showClipStyle = rendered || (clip.style_locked && hasClipStyle);
  const scope: "batch" | "clip" = showClipStyle ? "clip" : "batch";
  const effectiveStyle: RenderStyle =
    showClipStyle && hasClipStyle
      ? {
          aspect_ratio:
            (clip.aspect_ratio as RenderStyle["aspect_ratio"]) ??
            style.aspect_ratio,
          caption_style: {
            ...style.caption_style,
            ...(clip.caption_style as Partial<RenderStyle["caption_style"]>),
          },
        }
      : style;

  function onStyleEdit(next: RenderStyle) {
    if (scope === "clip") onClipStyleChange(next);
    else onStyleChange(next);
  }

  function onScopeChange(next: "batch" | "clip") {
    if (next === scope) return;
    if (next === "clip") onClipStyleChange(style);
    else onClipStyleUnlock();
  }
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem("clipengine.styleOpen");
      if (stored === "false") setStyleOpen(false);
    } catch {
      /* private mode etc. */
    }
  }, []);
  useEffect(() => {
    try {
      window.localStorage.setItem(
        "clipengine.styleOpen",
        styleOpen ? "true" : "false",
      );
    } catch {
      /* private mode etc. */
    }
  }, [styleOpen]);

  const header = (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-1">
        <h2 className="text-lg font-semibold leading-tight text-white">
          <span className="text-zinc-500">{clip.candidate_index}.</span>{" "}
          {clip.title}
        </h2>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500">
          <span className="font-mono">
            {formatTime(clip.start_seconds)}–{formatTime(clip.end_seconds)}
          </span>
          <span aria-hidden>·</span>
          <span>{formatDuration(duration)}</span>
          {clip.aspect_ratio ? (
            <>
              <span aria-hidden>·</span>
              <span>{clip.aspect_ratio}</span>
            </>
          ) : null}
          {clip.speaker_label ? (
            <>
              <span aria-hidden>·</span>
              <span>{clip.speaker_label}</span>
            </>
          ) : null}
        </div>
        {clip.boundary_flag && !rendered ? (
          <p className="mt-2 rounded-md border border-amber-700/60 bg-amber-950/40 px-2.5 py-1.5 text-xs text-amber-200">
            {flagLabel(clip.boundary_flag)}. The end may have been set by
            the length cap rather than the thought ending. Watch the end
            and trim if it cuts off — or render it as is.
          </p>
        ) : null}
      </div>
      {rendered ? (
        <div className="flex flex-shrink-0 flex-wrap items-center gap-2">
          <PushToTypefullyButton
            clipId={clip.id}
            captionText={clip.caption_x ?? ""}
            shareUrl={
              typeof window !== "undefined"
                ? `${window.location.origin}/clip/${clip.id}`
                : `/clip/${clip.id}`
            }
          />
          <ShareButton clipId={clip.id} />
          <DownloadButton videoUrl={videoUrl} filename={buildFilename(clip)} />
        </div>
      ) : (
        <IncludeToggle
          selected={clip.selected}
          onToggle={onToggle}
          disabled={disabled}
        />
      )}
    </header>
  );

  const failureBox =
    clip.render_status === "failed" ? (
      <FailureBox clipId={clip.id} errorMessage={clip.error_message} />
    ) : null;

  // Rendered layout: rendered video (or live editor preview) on
  // the LEFT, style + caption + fidelity on the RIGHT. Fully
  // editable — change fonts, colors, position, aspect, whatever,
  // preview it in real time on the source, then hit "Re-render
  // with changes" to bake a new MP4.
  if (rendered) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <div className="grid gap-6 lg:grid-cols-[minmax(320px,440px)_1fr]">
          <div className="lg:sticky lg:top-4 lg:self-start">
            <RenderedLeftPane
              videoUrl={videoUrl}
              preview={preview}
              clip={clip}
              effectiveStyle={effectiveStyle}
              onRangeChange={onRangeChange}
              disabled={disabled}
            />
          </div>
          <div className="flex min-h-0 flex-col gap-3">
            <StyleStrip
              style={effectiveStyle}
              onStyleChange={onStyleEdit}
              disabled={disabled}
              open={styleOpen}
              onOpenChange={setStyleOpen}
              scope={scope}
              onScopeChange={onScopeChange}
            />
            <RerenderStrip clipId={clip.id} />
            <CaptionEditor
              clipId={clip.id}
              initial={clip.caption_x ?? ""}
              hooks={clip.caption_hooks}
              notes={clip.caption_notes}
              onChange={onCaptionChange}
              pullQuote={clip.pull_quote}
              rows={12}
            />
            <FidelityPanel
              pullQuote={clip.pull_quote}
              rawTranscript={clip.transcript_raw}
            />
          </div>
        </div>
        {failureBox}
      </div>
    );
  }

  // Candidate layout: editor mode. Video preview + timeline + trim
  // sit sticky on the LEFT so they stay visible while you tweak
  // style / caption / fidelity on the RIGHT column. On mobile, they
  // stack (video on top, everything else below).
  return (
    <div className="flex flex-col gap-8">
      {header}
      <div className="grid gap-8 lg:grid-cols-[minmax(360px,540px)_1fr] lg:gap-12">
        <div className="lg:sticky lg:top-6 lg:self-start">
          {preview ? (
            <ClipPreview
              clipId={clip.id}
              sourceKind={preview.kind}
              sourceRef={preview.source_ref}
              uploadUrl={preview.url}
              startSeconds={clip.start_seconds}
              endSeconds={clip.end_seconds}
              pullQuote={clip.pull_quote}
              transcriptSegments={clip.transcript_segments}
              style={effectiveStyle}
              onRangeChange={onRangeChange}
              disabled={disabled}
            />
          ) : (
            <TrimWidget
              clipId={clip.id}
              startSeconds={clip.start_seconds}
              endSeconds={clip.end_seconds}
              onChange={onRangeChange}
              disabled={disabled}
            />
          )}
        </div>
        <div className="flex min-h-0 flex-col gap-8">
          <StyleStrip
            style={effectiveStyle}
            onStyleChange={onStyleEdit}
            disabled={disabled}
            open={styleOpen}
            onOpenChange={setStyleOpen}
            scope={scope}
            onScopeChange={onScopeChange}
          />
          <CaptionEditor
            clipId={clip.id}
            initial={clip.caption_x ?? ""}
            hooks={clip.caption_hooks}
            notes={clip.caption_notes}
            onChange={onCaptionChange}
            pullQuote={clip.pull_quote}
          />
          <FidelityPanel
            pullQuote={clip.pull_quote}
            rawTranscript={clip.transcript_raw}
          />
        </div>
      </div>
      {failureBox}
    </div>
  );
}

function MetaChip({ label, mono }: { label: string; mono?: boolean }) {
  return (
    <span
      className={`rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-zinc-400 ${
        mono ? "font-mono" : ""
      }`}
    >
      {label}
    </span>
  );
}

function flagLabel(flag: string): string {
  if (flag === "hit_max_duration") {
    return `Flagged: hit the ${MAX_CLIP_SECONDS / 60}-min max — no clear end found`;
  }
  return `Flagged: ${flag}`;
}

function FlagDot({ flag }: { flag: string }) {
  return (
    <span
      title={flagLabel(flag)}
      className="rounded bg-amber-500/20 px-1 text-[9px] font-semibold uppercase tracking-wide text-amber-300"
    >
      flag
    </span>
  );
}

function IncludeToggle({
  selected,
  onToggle,
  disabled,
}: {
  selected: boolean;
  onToggle: (next: boolean) => void;
  disabled: boolean;
}) {
  return (
    <button
      type="button"
      onClick={() => onToggle(!selected)}
      disabled={disabled}
      className={`flex flex-shrink-0 items-center gap-2 rounded-md px-4 py-2.5 text-sm font-medium transition disabled:opacity-50 ${
        selected
          ? "bg-indigo-500 text-white hover:bg-indigo-400"
          : "border border-zinc-700 text-zinc-200 hover:border-zinc-500"
      }`}
    >
      <span
        className={`flex h-4 w-4 items-center justify-center rounded-sm border ${
          selected
            ? "border-white/70 bg-white/20"
            : "border-zinc-600"
        }`}
      >
        {selected ? (
          <svg viewBox="0 0 12 12" className="h-3 w-3 text-white">
            <path
              d="M2 6.5l2.5 2.5L10 3"
              stroke="currentColor"
              strokeWidth="2"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : null}
      </span>
      {selected ? "Selected for render" : "Add to render"}
    </button>
  );
}

function StyleStrip({
  style,
  onStyleChange,
  disabled,
  open,
  onOpenChange,
  scope,
  onScopeChange,
}: {
  style: RenderStyle;
  onStyleChange: (next: RenderStyle) => void;
  disabled: boolean;
  open: boolean;
  onOpenChange: (next: boolean) => void;
  scope: "batch" | "clip";
  onScopeChange: (next: "batch" | "clip") => void;
}) {
  const cs = style.caption_style;
  const summary = `${style.aspect_ratio} · ${cs.font} · ${cs.size_px}px · ${cs.position}`;

  return (
    <section>
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        className="flex w-full items-center justify-between gap-4 py-2 text-left"
      >
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">
            Style
          </div>
          <div className="mt-0.5 truncate text-sm text-zinc-200">{summary}</div>
        </div>
        <span className="text-xs text-zinc-500 hover:text-zinc-300">
          {open ? "Hide" : "Edit"}
        </span>
      </button>
      {open ? (
        <>
          <div className="flex flex-wrap items-center gap-3 pt-2 text-xs">
            <span className="text-zinc-500">Apply to</span>
            <div className="inline-flex rounded-md border border-zinc-800 bg-black p-0.5">
              <ScopeChip
                active={scope === "batch"}
                onClick={() => onScopeChange("batch")}
              >
                All selected
              </ScopeChip>
              <ScopeChip
                active={scope === "clip"}
                onClick={() => onScopeChange("clip")}
              >
                Just this clip
              </ScopeChip>
            </div>
            {scope === "clip" ? (
              <span className="text-zinc-500">
                Locked for this clip.
              </span>
            ) : null}
          </div>
          <div className="pt-3">
            <StylePanel style={style} onChange={onStyleChange} disabled={disabled} />
          </div>
        </>
      ) : null}
    </section>
  );
}

function ScopeChip({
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
      className={`rounded px-2 py-1 text-xs font-medium transition ${
        active
          ? "bg-indigo-500 text-white"
          : "text-zinc-300 hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}

function VideoPane({ videoUrl }: { videoUrl: string | undefined }) {
  if (!videoUrl) {
    return (
      <div className="flex aspect-video items-center justify-center rounded-lg border border-zinc-800 bg-black text-xs text-zinc-500">
        Preview unavailable — reload the page.
      </div>
    );
  }
  return <VideoPlayer src={videoUrl} />;
}

function CaptionEditor({
  clipId,
  initial,
  hooks: initialHooks,
  notes: initialNotes,
  onChange,
  pullQuote,
  rows = 6,
}: {
  clipId: string;
  initial: string;
  hooks: string[] | null;
  notes: { checks?: string[]; sources?: string[] } | null;
  onChange: (next: string) => void;
  pullQuote: string | null;
  rows?: number;
}) {
  const [value, setValue] = useState(initial);
  const [hooks, setHooks] = useState(initialHooks ?? []);
  const [notes, setNotes] = useState(initialNotes);

  useEffect(() => {
    setHooks(initialHooks ?? []);
    setNotes(initialNotes);
  }, [initialHooks, initialNotes]);

  // Swap the caption's first paragraph (the hook) for another option.
  function applyHook(hook: string) {
    const rest = value.replace(/^[\s\S]*?(\n\s*\n|$)/, "");
    const next = rest ? `${hook}\n\n${rest}` : hook;
    setValue(next);
    persist(next);
  }
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(
    "idle",
  );
  const [copied, setCopied] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [regenError, setRegenError] = useState<string | null>(null);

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

  async function onRegenerate() {
    if (regenerating) return;
    setRegenError(null);
    setRegenerating(true);
    try {
      const res = await regenerateClipCaption(clipId);
      if (!res.ok || !res.caption) {
        setRegenError(res.error ?? "Regenerate failed.");
        return;
      }
      setValue(res.caption);
      setHooks(res.hooks ?? []);
      setNotes(res.notes ?? null);
      onChange(res.caption);
      setStatus("saved");
      setTimeout(() => setStatus("idle"), 1200);
    } finally {
      setRegenerating(false);
    }
  }

  return (
    <section className="rounded-md border border-zinc-800/70 bg-zinc-950/50">
      <div className="flex items-center justify-between px-3 py-2">
        <span className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">
          Caption
        </span>
        <span className="text-[11px] text-zinc-600">
          {regenerating
            ? "Regenerating…"
            : status === "saving"
              ? "Saving…"
              : status === "saved"
                ? "Saved ✓"
                : status === "error"
                  ? "Save failed"
                  : `${value.length} chars`}
        </span>
      </div>
      <textarea
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => {
          if (value !== initial) persist(value);
        }}
        rows={rows}
        disabled={regenerating}
        className="block w-full resize-y bg-transparent px-3 py-2 text-sm leading-relaxed text-zinc-200 placeholder:text-zinc-600 focus:outline-none disabled:opacity-60"
        placeholder="Caption goes here…"
      />
      {pullQuote ? (
        <div className="border-t border-zinc-900 px-3 py-2 text-[11px] italic text-zinc-500">
          Key line: &ldquo;{pullQuote}&rdquo;
        </div>
      ) : null}
      {hooks.length > 1 ? (
        <div className="border-t border-zinc-900 px-3 py-2">
          <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-zinc-500">
            Hook options
          </div>
          <ul className="flex flex-col gap-1.5">
            {hooks.map((h, i) => {
              const inUse = value.trimStart().startsWith(h.trim());
              return (
                <li key={i} className="flex items-start gap-2 text-xs text-zinc-300">
                  <span className="min-w-0 flex-1 leading-relaxed">
                    {h}
                    {i === 0 ? (
                      <span className="ml-1.5 text-[10px] text-zinc-500">recommended</span>
                    ) : null}
                  </span>
                  <button
                    type="button"
                    onClick={() => applyHook(h)}
                    disabled={inUse || regenerating}
                    className="flex-shrink-0 rounded border border-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300 hover:border-zinc-600 disabled:opacity-40"
                  >
                    {inUse ? "In use" : "Use"}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {notes?.checks?.length || notes?.sources?.length ? (
        <div className="border-t border-zinc-900 bg-amber-950/10 px-3 py-2">
          <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-amber-500/80">
            Check before posting
          </div>
          {notes?.checks?.length ? (
            <ul className="flex list-disc flex-col gap-1 pl-4 text-xs leading-relaxed text-zinc-300">
              {notes.checks.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          ) : null}
          {notes?.sources?.length ? (
            <div className="mt-2 flex flex-col gap-0.5">
              {notes.sources.map((u, i) => (
                <a
                  key={i}
                  href={u}
                  target="_blank"
                  rel="noreferrer"
                  className="truncate text-[11px] text-indigo-400 hover:text-indigo-300"
                >
                  {u}
                </a>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      {regenError ? (
        <div className="border-t border-red-900/60 bg-red-950/20 px-3 py-2 text-[11px] text-red-300">
          {regenError}
        </div>
      ) : null}
      <div className="flex items-center justify-between border-t border-zinc-800 px-3 py-2">
        <button
          type="button"
          onClick={onRegenerate}
          disabled={regenerating}
          title="Rewrite the caption with the caption guide (researches context; ~30-90s)"
          className="flex items-center gap-1.5 rounded border border-zinc-800 px-2.5 py-1 text-xs text-zinc-300 hover:border-zinc-600 disabled:opacity-50"
        >
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            className={`h-3 w-3 ${regenerating ? "animate-spin" : ""}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M4 4v6h6M20 20v-6h-6M20 8A8 8 0 0 0 6 5.3M4 16a8 8 0 0 0 14 2.7"
            />
          </svg>
          {regenerating ? "Regenerating…" : "Regenerate"}
        </button>
        <button
          type="button"
          onClick={onCopy}
          className="rounded border border-zinc-700 px-2.5 py-1 text-xs text-zinc-200 hover:border-zinc-500"
        >
          {copied ? "Copied ✓" : "Copy caption"}
        </button>
      </div>
    </section>
  );
}

function ShareButton({ clipId }: { clipId: string }) {
  const [copied, setCopied] = useState(false);
  async function onClick() {
    const url = `${window.location.origin}/clip/${clipId}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      /* older browsers */
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <button
      type="button"
      onClick={onClick}
      title="Copy public share link"
      className="rounded border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-200 hover:border-zinc-500"
    >
      {copied ? "Link copied ✓" : "Share link"}
    </button>
  );
}

function DownloadButton({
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
      const res = await fetch(videoUrl);
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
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
      className="rounded-md bg-indigo-500 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-400 disabled:opacity-60"
    >
      {busy ? "Downloading…" : "Download MP4"}
    </button>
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
      className={`rounded-md border text-xs ${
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

function RenderedLeftPane({
  videoUrl,
  preview,
  clip,
  effectiveStyle,
  onRangeChange,
  disabled,
}: {
  videoUrl: string | undefined;
  preview: {
    kind: "youtube_url" | "upload";
    source_ref: string;
    url: string | null;
  } | null;
  clip: BoardClip;
  effectiveStyle: RenderStyle;
  onRangeChange: (start: number, end: number) => void;
  disabled: boolean;
}) {
  // Default to the finished render since that's what most users
  // land on the done view to look at. Edit → they flip to preview.
  const [mode, setMode] = useState<"render" | "preview">("render");

  // If user has diverged the style from what was actually rendered,
  // nudge them into preview mode automatically.
  const renderedStyleKey = JSON.stringify({
    aspect: clip.aspect_ratio,
    caption: clip.caption_style ?? {},
  });
  const currentStyleKey = JSON.stringify({
    aspect: effectiveStyle.aspect_ratio,
    caption: effectiveStyle.caption_style,
  });
  const dirty = renderedStyleKey !== currentStyleKey;
  useEffect(() => {
    if (dirty) setMode("preview");
  }, [dirty]);

  return (
    <div className="flex flex-col gap-2">
      <div className="inline-flex self-start rounded-md border border-zinc-800 bg-zinc-950 p-0.5">
        <ViewChip active={mode === "render"} onClick={() => setMode("render")}>
          Current render
        </ViewChip>
        <ViewChip
          active={mode === "preview"}
          onClick={() => setMode("preview")}
        >
          Preview edits {dirty ? "•" : ""}
        </ViewChip>
      </div>
      {mode === "render" ? (
        <VideoPane videoUrl={videoUrl} />
      ) : preview ? (
        <ClipPreview
          clipId={clip.id}
          sourceKind={preview.kind}
          sourceRef={preview.source_ref}
          uploadUrl={preview.url}
          startSeconds={clip.start_seconds}
          endSeconds={clip.end_seconds}
          pullQuote={clip.pull_quote}
          transcriptSegments={clip.transcript_segments}
          style={effectiveStyle}
          onRangeChange={onRangeChange}
          disabled={disabled}
        />
      ) : (
        <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-6 text-center text-sm text-zinc-500">
          Loading source preview…
        </div>
      )}
    </div>
  );
}

function ViewChip({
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
      className={`rounded px-3 py-1 text-xs font-medium transition ${
        active
          ? "bg-indigo-500 text-white"
          : "text-zinc-400 hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}

function RerenderStrip({ clipId }: { clipId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onClick() {
    setError(null);
    setBusy(true);
    const res = await retryRenderClip(clipId);
    setBusy(false);
    if (!res.ok) {
      setError(res.error ?? "Re-render failed.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-indigo-500/40 bg-indigo-500/10 px-3 py-2 text-xs">
      <div className="text-indigo-100">
        Tweaked something? Bake a fresh MP4 with the current style.
      </div>
      <div className="flex items-center gap-2">
        {error ? <span className="text-red-300">{error}</span> : null}
        <button
          type="button"
          onClick={onClick}
          disabled={busy}
          className="rounded-md bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-400 disabled:opacity-50"
        >
          {busy ? "Kicking render…" : "Re-render with changes"}
        </button>
      </div>
    </div>
  );
}

function FailureBox({
  clipId,
  errorMessage,
}: {
  clipId: string;
  errorMessage: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function onRetry() {
    setBusy(true);
    setNote(null);
    const res = await retryRenderClip(clipId);
    setBusy(false);
    if (!res.ok) {
      setNote(res.error ?? "Retry failed.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="rounded-md border border-red-900/60 bg-red-950/20 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-red-300">This clip failed to render</span>
        <button
          type="button"
          onClick={onRetry}
          disabled={busy}
          className="rounded bg-red-500/20 px-2.5 py-1 text-red-200 hover:bg-red-500/30 disabled:opacity-50"
        >
          {busy ? "Retrying…" : "Retry render"}
        </button>
      </div>
      {note ? <div className="mt-2 text-red-200">{note}</div> : null}
      {errorMessage ? (
        <details className="mt-3">
          <summary className="cursor-pointer text-red-300">
            Show last error
          </summary>
          <pre className="mt-2 whitespace-pre-wrap break-all font-mono text-[11px] text-red-200/90">
            {errorMessage}
          </pre>
        </details>
      ) : null}
    </div>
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
