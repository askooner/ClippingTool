"use client";

import { useRouter, useSearchParams } from "next/navigation";
import {
  forwardRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";

import {
  cancelRender,
  getSourcePreviewUrl,
  markClipDownloaded,
  regenerateClipCaption,
  retryRenderClip,
  startRender,
  toggleClipSelected,
  updateClipCaption,
  updateClipStyle,
} from "@/app/actions/projects";
import { ClipPreview } from "@/components/clip-preview";
import { ClipTile } from "@/components/clip-tile";
import { downloadClip } from "@/lib/download";
import { PencilMark } from "@/components/mono/pencil-mark";
import {
  DEFAULT_STYLE,
  StylePanel,
  type RenderStyle,
} from "@/components/style-panel";
import { PushToTypefullyButton } from "@/components/push-to-typefully";
import { TrimWidget } from "@/components/trim-widget";
import { MAX_CLIP_SECONDS } from "@/lib/clip-limits";
import { justifiedStyle, ratioOf } from "@/lib/aspect";
import { clipStatus, TONE_OVERLAY } from "@/lib/status";
import { btn } from "@/lib/ui";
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
  transcript_segments: Array<{
    start: number;
    end: number;
    text: string;
  }> | null;
  pull_quote: string | null;
  selected: boolean;
  aspect_ratio: string | null;
  caption_style: Record<string, unknown> | null;
  style_locked: boolean;
  render_status: string;
  error_message: string | null;
  // Set by analyze when a clip hit the max duration; the end may have
  // been chosen by the cap, not the thought. A warning, never a block.
  boundary_flag: string | null;
  caption_x: string | null;
  // Claude's 1-5 strength estimate; null on older clips.
  score?: number | null;
  downloaded_at?: string | null;
  posted_at?: string | null;
  // Caption guide output: hook options (recommended first) and what a
  // human should verify before posting.
  caption_hooks?: string[] | null;
  caption_notes?: { checks?: string[]; sources?: string[] } | null;
  caption_instagram: string | null;
  caption_youtube: string | null;
  caption_linkedin: string | null;
};

type SourcePreview = {
  kind: "youtube_url" | "upload";
  source_ref: string;
  url: string | null;
};

/**
 * Two moods, two views. The gallery is for picking: every clip as a
 * card with its hook, a checkbox, and one render bar. The editor is
 * for polishing one clip at a time, in tabs. `?clip=<id>` opens the
 * editor so Back returns to the gallery.
 */
export function ClipsBoard({
  clips: initialClips,
  projectId,
  signedUrls,
  defaultStyle,
  episodeTitle,
}: {
  clips: BoardClip[];
  projectId: string;
  signedUrls: Record<string, string>;
  defaultStyle?: RenderStyle | null;
  episodeTitle?: string | null;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const focusedId = searchParams.get("clip");
  const [clips, setClips] = useState(initialClips);
  const [, startTransition] = useTransition();
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [style, setStyle] = useState<RenderStyle>(
    defaultStyle ?? DEFAULT_STYLE,
  );
  const [preview, setPreview] = useState<SourcePreview | null>(null);

  // The page re-polls every few seconds while rendering, and each poll
  // signs fresh URLs. Keep the first URL per clip so videos don't
  // reload (and hover previews don't restart) on every poll.
  // Signed URLs live 1 hour: keep each one for 40 minutes, then swap in
  // the fresh one from the latest poll/refresh so nothing goes dead.
  const [urls, setUrls] = useState(signedUrls);
  const urlAge = useRef<Record<string, number>>({});
  useEffect(() => {
    const now = Date.now();
    setUrls((prev) => {
      const next: Record<string, string> = { ...signedUrls };
      for (const [id, u] of Object.entries(prev)) {
        const born = urlAge.current[id] ?? now;
        if (signedUrls[id] && now - born < 40 * 60_000) next[id] = u;
        else urlAge.current[id] = now;
      }
      for (const id of Object.keys(signedUrls)) urlAge.current[id] ??= now;
      return next;
    });
  }, [signedUrls]);

  // Clips that finish while you're on the page get a moment of
  // recognition, and the tab title says so if you're elsewhere.
  const prevStatus = useRef<Record<string, string>>({});
  const [fresh, setFresh] = useState<Record<string, true>>({});
  useEffect(() => {
    const done: string[] = [];
    for (const c of initialClips) {
      const was = prevStatus.current[c.id];
      if (was && was !== "done" && c.render_status === "done") done.push(c.id);
      prevStatus.current[c.id] = c.render_status;
    }
    if (!done.length) return;
    setFresh((f) => ({ ...f, ...Object.fromEntries(done.map((id) => [id, true as const])) }));
    const base = document.title.replace(/^✓ \d+ ready · /, "");
    document.title = `✓ ${done.length} ready · ${base}`;
    const t = setTimeout(() => {
      document.title = base;
      setFresh({});
    }, 20_000);
    return () => clearTimeout(t);
  }, [initialClips]);

  useEffect(() => {
    setClips(initialClips);
    // A fresh server snapshot means the render request landed.
    setRendering(false);
  }, [initialClips]);

  // Source preview for the editor (YouTube iframe or signed upload).
  useEffect(() => {
    let cancelled = false;
    getSourcePreviewUrl(projectId).then((res) => {
      if (cancelled) return;
      if (res.ok && res.kind && res.source_ref) {
        setPreview({
          kind: res.kind as SourcePreview["kind"],
          source_ref: res.source_ref,
          url: res.url ?? null,
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const openClip = useCallback((id: string | null) => {
    const params = new URLSearchParams(window.location.search);
    if (id) params.set("clip", id);
    else params.delete("clip");
    const q = params.toString();
    window.history.pushState(null, "", q ? `?${q}` : window.location.pathname);
    window.scrollTo({ top: 0 });
  }, []);

  const focused = useMemo(
    () => (focusedId ? (clips.find((c) => c.id === focusedId) ?? null) : null),
    [clips, focusedId],
  );

  // j/k (or arrows) move between clips in the editor; Esc goes back.
  useEffect(() => {
    if (!focused) return;
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) ||
          t.isContentEditable)
      )
        return;
      if (e.key === "Escape") {
        openClip(null);
        return;
      }
      const step =
        e.key === "j" || e.key === "ArrowDown"
          ? 1
          : e.key === "k" || e.key === "ArrowUp"
            ? -1
            : 0;
      if (!step || !focused) return;
      e.preventDefault();
      const idx = clips.findIndex((c) => c.id === focused.id);
      const next = clips[Math.max(0, Math.min(clips.length - 1, idx + step))];
      if (next && next.id !== focused.id) openClip(next.id);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [clips, focused, openClip]);

  // Once sent to render, a clip leaves the picking list and shows up
  // under "Rendering", then "Ready": one place per stage.
  const isRendering = (c: BoardClip) =>
    c.render_status === "rendering" || (c.selected && c.render_status === "pending" && rendering);
  const candidates = clips.filter((c) => c.render_status !== "done" && !isRendering(c));
  const inRender = clips.filter(isRendering);
  const selectedCount = clips.filter(
    (c) =>
      c.selected &&
      c.render_status !== "done" &&
      c.render_status !== "rendering",
  ).length;
  const inFlight = clips.filter(
    (c) =>
      c.render_status === "rendering" ||
      (c.selected && c.render_status === "pending" && rendering),
  ).length;

  // Captions are written on demand (one Claude call each), only for
  // clips someone actually wants. Ticking a clip without one starts it.
  const [writing, setWriting] = useState<Record<string, true>>({});
  const [captionError, setCaptionError] = useState<string | null>(null);
  const writeCaption = useCallback(async (clipId: string) => {
    setWriting((w) => ({ ...w, [clipId]: true }));
    const res = await regenerateClipCaption(clipId);
    setWriting((w) => {
      const { [clipId]: _, ...rest } = w;
      return rest;
    });
    if (res.ok && res.caption) {
      setClips((prev) => prev.map((c) => (c.id === clipId ? { ...c, caption_x: res.caption! } : c)));
    } else {
      setCaptionError(
        /credit balance/i.test(res.error ?? "")
          ? "Couldn't write the caption: your Anthropic credits ran out."
          : (res.error ?? "Couldn't write the caption."),
      );
    }
  }, []);

  function toggle(clipId: string, next: boolean) {
    setClips((prev) =>
      prev.map((c) => (c.id === clipId ? { ...c, selected: next } : c)),
    );
    const clip = clips.find((c) => c.id === clipId);
    if (next && clip && !(clip.caption_x ?? "").trim() && !writing[clipId]) {
      void writeCaption(clipId);
    }
    startTransition(async () => {
      await toggleClipSelected(clipId, next);
    });
  }

  function bulkToggle(next: boolean) {
    const targets = candidates.filter(
      (c) => c.render_status !== "rendering" && !(next && c.boundary_flag),
    );
    const ids = new Set(targets.map((c) => c.id));
    setClips((prev) =>
      prev.map((c) => (ids.has(c.id) ? { ...c, selected: next } : c)),
    );
    startTransition(async () => {
      await Promise.all(targets.map((c) => toggleClipSelected(c.id, next)));
    });
    if (next) {
      const queue = targets.filter((c) => !(c.caption_x ?? "").trim() && !writing[c.id]);
      const run = async () => {
        while (queue.length) await writeCaption(queue.shift()!.id);
      };
      void Promise.all([run(), run()]);
    }
  }

  function patchClip(clipId: string, patch: Partial<BoardClip>) {
    setClips((prev) =>
      prev.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
    );
  }

  function saveClipStyle(clipId: string, next: RenderStyle) {
    patchClip(clipId, {
      style_locked: true,
      aspect_ratio: next.aspect_ratio,
      caption_style: next.caption_style as unknown as Record<string, unknown>,
    });
    startTransition(async () => {
      await updateClipStyle(clipId, {
        aspect_ratio: next.aspect_ratio,
        caption_style: next.caption_style as unknown as Record<string, unknown>,
      });
    });
  }

  function resetClipStyle(clipId: string) {
    patchClip(clipId, { style_locked: false });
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
    if (selectedCount === 0) return;
    setError(null);
    setRendering(true);
    const result = await startRender(projectId, style);
    if (!result.ok) {
      setError(result.error ?? "The render didn't start. Try again.");
      setRendering(false);
      return;
    }
    // Optimistic: selected clips show "Queued" until the poll lands.
    setClips((prev) =>
      prev.map((c) =>
        c.selected && c.render_status !== "done"
          ? { ...c, render_status: "rendering" }
          : c,
      ),
    );
    router.refresh();
  }

  if (focused) {
    const idx = clips.findIndex((c) => c.id === focused.id);
    // Shaping a clip: the working register (presentation only).
    return (
      <div data-register="working">
      <ClipEditor
        key={focused.id}
        episodeTitle={episodeTitle ?? null}
        clip={focused}
        index={idx}
        total={clips.length}
        prevId={clips[idx - 1]?.id ?? null}
        nextId={clips[idx + 1]?.id ?? null}
        onOpen={openClip}
        videoUrl={urls[focused.id]}
        preview={preview}
        batchStyle={style}
        onToggle={(next) => toggle(focused.id, next)}
        onClipStyleChange={(next) => saveClipStyle(focused.id, next)}
        onClipStyleReset={() => resetClipStyle(focused.id)}
        onCaptionChange={(cap) => patchClip(focused.id, { caption_x: cap })}
        onRangeChange={(s, e) =>
          patchClip(focused.id, {
            start_seconds: s,
            end_seconds: e,
            boundary_flag: null,
          })
        }
        onRendered={() => router.refresh()}
        disabled={rendering}
      />
      </div>
    );
  }

  const allSelected =
    candidates.length > 0 && candidates.every((c) => c.selected);
  const ready = clips.filter((c) => c.render_status === "done");
  const barVisible = selectedCount > 0 || inFlight > 0 || !!error;

  return (
    // Bar clearance lives inside the pick list (so the sticky player's
    // grid row reaches the page bottom). Only boards without a pick list
    // need it here.
    <div className={`flex flex-col gap-12 ${barVisible && candidates.length === 0 ? "pb-[var(--ce-bottom-bar-space)]" : ""}`}>
      {inRender.length ? (
        <RenderingSection clips={inRender} firstRender={ready.length === 0} />
      ) : null}

      {ready.length ? (
        <section>
          <div className="mb-4 flex items-baseline justify-between gap-3">
            <h2 className="text-lg font-semibold">
              Ready
              <span className="ml-2 text-sm font-normal text-ce-ink-3">{ready.length}</span>
            </h2>
            <span className="text-[13px] text-ce-ink-3">Download or copy the caption right here. Click a clip to post or tweak it.</span>
          </div>
          {/* Justified rows: each rendered clip keeps its real shape. */}
          <ul className="flex flex-wrap gap-x-4 gap-y-6">
            {ready.map((c) => (
              <li key={c.id} className="min-w-0" style={justifiedStyle(ratioOf(c.aspect_ratio), 220)}>
                <ClipTile
                  clip={{
                    id: c.id,
                    projectId,
                    title: c.title,
                    episode: null,
                    duration: c.end_seconds - c.start_seconds,
                    aspect: c.aspect_ratio ?? style.aspect_ratio,
                    status: c.posted_at ? "posted" : c.downloaded_at ? "downloaded" : "ready",
                    videoUrl: urls[c.id] ?? null,
                    caption: c.caption_x,
                  }}
                  onOpen={() => openClip(c.id)}
                  fresh={!!fresh[c.id]}
                />
              </li>
            ))}
            <li aria-hidden className="h-0" style={{ flexGrow: 10, flexBasis: 0 }} />
          </ul>
        </section>
      ) : null}

      {candidates.length ? (
        <ReviewList
          candidates={candidates}
          allSelected={allSelected}
          onBulkToggle={bulkToggle}
          onOpen={openClip}
          onToggle={toggle}
          writing={writing}
          captionError={captionError}
          onRangeChange={(id, st, en) =>
            patchClip(id, { start_seconds: st, end_seconds: en, boundary_flag: null })
          }
          preview={preview}
          style={style}
          disabled={rendering}
        />
      ) : null}

      {barVisible ? (
        <RenderBar
          selectedCount={selectedCount}
          firstRender={ready.length === 0}
          inFlight={inFlight}
          error={error}
          rendering={rendering}
          style={style}
          onStyleChange={setStyle}
          onRender={onRender}
          onStop={async () => {
            const res = await cancelRender(projectId);
            if (!res.ok) setError(res.error ?? "Couldn't stop the render.");
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}

/** Clips on their way: one card each, with honest timing. */
function RenderingSection({ clips, firstRender }: { clips: BoardClip[]; firstRender: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  // When this browser first saw each clip rendering (survives reloads).
  const [since, setSince] = useState<Record<string, number>>({});
  useEffect(() => {
    setSince((prev) => {
      const next = { ...prev };
      for (const c of clips) {
        if (next[c.id]) continue;
        const key = `clipengine.render.${c.id}`;
        let t = Date.now();
        try {
          const saved = Number(window.sessionStorage.getItem(key));
          if (saved) t = saved;
          else window.sessionStorage.setItem(key, String(t));
        } catch {
          /* storage blocked */
        }
        next[c.id] = t;
      }
      return next;
    });
  }, [clips]);

  return (
    <section>
      <div className="mb-4">
        <h2 className="text-lg font-semibold">
          Rendering
          <span className="ml-2 text-sm font-normal text-ce-ink-3">{clips.length}</span>
        </h2>
        <p className="mt-0.5 text-[13px] text-ce-ink-3">
          {firstRender
            ? "The first render downloads the episode once, so it takes a few minutes. After that, about a minute per clip. You can leave; they'll be under Ready."
            : "About a minute per clip. You can leave; they'll be under Ready."}
        </p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {clips.map((c) => {
          const secs = since[c.id] ? Math.max(0, Math.floor((now - since[c.id]) / 1000)) : 0;
          return (
            <li key={c.id} className="rounded-[10px] border border-ce-rule bg-ce-surface p-4">
              <div className="flex items-baseline justify-between gap-3">
                <span className="truncate text-[15px] font-medium">{c.title}</span>
                <span className="flex-shrink-0 font-mono text-[12px] tabular-nums text-ce-ink-3">
                  {formatClock(c.end_seconds - c.start_seconds)}
                </span>
              </div>
              <div className="mt-3 h-0.5 overflow-hidden bg-ce-rule">
                <div className="h-full w-1/3 animate-[slide_1.6s_ease-in-out_infinite] bg-ce-ink motion-reduce:animate-none" />
              </div>
              <div className="mt-2 font-mono text-[11px] tabular-nums text-ce-ink-3">
                <span aria-hidden className="ce-spin mr-1.5 inline-block">◐</span>
                {c.render_status === "pending" ? "Starting…" : `Rendering · ${formatClock(secs)}`}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const TOO_SHORT_S = 15;

// DESIGN-TODO: brief 4.6 wants found clips as a 9:16 Frame contact sheet with a
// 9:16 Monitor. Unrendered clips have no frames (only the 16:9 YouTube source),
// so that needs per-clip thumbnails from the worker: a data change, not a reskin.
/**
 * The picking view. Strongest clips first (when the analyze scored
 * them), weak or broken ones tucked away, missing captions called out
 * with a one-click fix.
 */
function ReviewList({
  candidates,
  allSelected,
  onBulkToggle,
  onOpen,
  onToggle,
  writing,
  captionError,
  onRangeChange,
  preview,
  style,
  disabled,
}: {
  candidates: BoardClip[];
  allSelected: boolean;
  onBulkToggle: (next: boolean) => void;
  onOpen: (id: string) => void;
  onToggle: (id: string, next: boolean) => void;
  writing: Record<string, true>;
  captionError: string | null;
  onRangeChange: (id: string, start: number, end: number) => void;
  preview: SourcePreview | null;
  style: RenderStyle;
  disabled: boolean;
}) {
  const usable = candidates.filter((c) => c.end_seconds - c.start_seconds >= TOO_SHORT_S);
  const tooShort = candidates.filter((c) => c.end_seconds - c.start_seconds < TOO_SHORT_S);
  // A short list needs no "Top picks" split; only older long lists do.
  const scored = usable.length > 8 && usable.some((c) => typeof c.score === "number");
  const top = usable.filter((c) => (c.score ?? 0) >= 4);
  const [view, setView] = useState<"top" | "all">(scored && top.length ? "top" : "all");
  const [showShort, setShowShort] = useState(false);
  const shown = view === "top" ? top : usable;
  const listed = showShort ? [...shown, ...tooShort] : shown;
  const speakers = new Set(candidates.map((c) => c.speaker_label).filter(Boolean));
  const showSpeaker = speakers.size > 1;

  // The clip playing in the side pane. Desktop reviews in place;
  // phones (no pane) open the full editor instead.
  const [activeId, setActiveId] = useState<string | null>(shown[0]?.id ?? null);
  // If the playing clip leaves the list (sent to render), move to the
  // one that took its place instead of jumping back to the top.
  const lastIdx = useRef(0);
  const found = listed.findIndex((c) => c.id === activeId);
  if (found >= 0) lastIdx.current = found;
  const active =
    (found >= 0 ? listed[found] : listed[Math.min(lastIdx.current, listed.length - 1)]) ?? null;
  const rowRefs = useRef<Record<string, HTMLLIElement | null>>({});

  function pick(id: string) {
    if (window.matchMedia("(min-width: 1024px)").matches) setActiveId(id);
    else onOpen(id);
  }

  // j/k or arrows move, x or space ticks, Enter opens the editor.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.isContentEditable)) return;
      if (!active || e.metaKey || e.ctrlKey || e.altKey) return;
      const idx = listed.findIndex((c) => c.id === active.id);
      const step = e.key === "j" || e.key === "ArrowDown" ? 1 : e.key === "k" || e.key === "ArrowUp" ? -1 : 0;
      if (step) {
        e.preventDefault();
        const next = listed[Math.max(0, Math.min(listed.length - 1, idx + step))];
        if (next) {
          setActiveId(next.id);
          rowRefs.current[next.id]?.scrollIntoView({ block: "nearest" });
        }
      } else if (e.key === "x" || (e.key === " " && t?.tagName !== "BUTTON")) {
        e.preventDefault();
        if (active.render_status !== "rendering") onToggle(active.id, !active.selected);
      } else if (e.key === "Enter" && t?.tagName !== "BUTTON") {
        onOpen(active.id);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, listed, onOpen, onToggle]);

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            Pick your clips
            <span className="ml-2 text-sm font-normal text-ce-ink-3">{usable.length}</span>
          </h2>
          <p className="mt-0.5 text-[13px] text-ce-ink-3">
            Watch, tick the keepers, render. <Kbd>J</Kbd>/<Kbd>K</Kbd> to move, <Kbd>X</Kbd> to tick.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {scored && top.length ? (
            <div role="tablist" aria-label="Which clips" className="inline-flex rounded-md border border-ce-rule p-0.5">
              {(
                [
                  ["top", `Top picks · ${top.length}`],
                  ["all", `All · ${usable.length}`],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={view === k}
                  onClick={() => setView(k)}
                  className={`rounded-md px-3 py-1 text-[13px] font-medium transition ${
                    view === k ? "bg-ce-surface-3 text-white" : "text-ce-ink-2 hover:text-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
          <button type="button" onClick={() => onBulkToggle(!allSelected)} className={btn.secondaryS}>
            {allSelected ? "Clear selection" : "Select all"}
          </button>
        </div>
      </div>

      {captionError ? <p className="ce-error ce-error text-[13px] text-ce-ink">{captionError}</p> : null}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="flex min-w-0 flex-col gap-3 pb-[var(--ce-bottom-bar-space)]">
          <ul className="flex flex-col gap-[var(--ce-density)]">
            {listed.map((c) => (
              <ClipRow
                key={c.id}
                ref={(el) => {
                  rowRefs.current[c.id] = el;
                }}
                clip={c}
                active={active?.id === c.id}
                dim={tooShort.includes(c)}
                showSpeaker={showSpeaker}
                onPick={() => pick(c.id)}
                onToggle={(next) => onToggle(c.id, next)}
                disabled={disabled}
              />
            ))}
          </ul>
          <div className="flex flex-col items-start gap-1 px-3">
            {view === "top" && usable.length > top.length ? (
              <button type="button" onClick={() => setView("all")} className="text-[13px] text-ce-ink-2 hover:text-white">
                Show {usable.length - top.length} more clips
              </button>
            ) : null}
            {tooShort.length ? (
              <button
                type="button"
                onClick={() => setShowShort((v) => !v)}
                aria-expanded={showShort}
                className="text-[13px] text-ce-ink-3 hover:text-ce-ink-2"
              >
                {showShort ? "Hide" : "Show"} {tooShort.length} clip{tooShort.length === 1 ? "" : "s"} under {TOO_SHORT_S}s
              </button>
            ) : null}
          </div>
        </div>

        {active ? (
          <ReviewPane
            key={active.id}
            clip={active}
            preview={preview}
            style={style}
            onToggle={(next) => onToggle(active.id, next)}
            onOpen={() => onOpen(active.id)}
            onRangeChange={(s, e) => onRangeChange(active.id, s, e)}
            writing={!!writing[active.id]}
            disabled={disabled}
          />
        ) : null}
      </div>
    </section>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="mx-0.5 rounded border border-ce-rule-strong bg-ce-surface-2 px-1 font-sans text-[11px] text-ce-ink-2">
      {children}
    </kbd>
  );
}

/** Right-hand pane: watch the clip and read the post before you tick. */
function ReviewPane({
  clip,
  preview,
  style,
  onToggle,
  onOpen,
  onRangeChange,
  writing,
  disabled,
}: {
  clip: BoardClip;
  preview: SourcePreview | null;
  style: RenderStyle;
  onToggle: (next: boolean) => void;
  onOpen: () => void;
  onRangeChange: (start: number, end: number) => void;
  writing: boolean;
  disabled: boolean;
}) {
  const effective: RenderStyle =
    clip.style_locked && clip.caption_style
      ? {
          aspect_ratio: (clip.aspect_ratio ?? style.aspect_ratio) as RenderStyle["aspect_ratio"],
          caption_style: clip.caption_style as unknown as RenderStyle["caption_style"],
        }
      : style;
  const caption = cleanCaption(clip.caption_x ?? "");
  const busy = clip.render_status === "rendering";
  const duration = clip.end_seconds - clip.start_seconds;

  return (
    <aside className="hidden min-w-0 self-start lg:sticky lg:top-6 lg:block">
      {/* Capped to the viewport: the player is pinned, the details scroll
          inside (and never hand their scroll to the page). */}
      <div className="ce-pane flex flex-col rounded-[10px] border border-ce-rule bg-ce-surface p-4">
        <div className="ce-monitor flex-none">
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
            style={effective}
            onRangeChange={onRangeChange}
            disabled={disabled}
          />
        ) : (
          <div className="aspect-video ce-pulse rounded-[10px] bg-ce-surface-2" />
        )}
        </div>

        <div className="mt-4 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-[17px] font-semibold leading-snug">{clip.title}</h3>
            <p className="mt-0.5 font-mono text-[12px] tabular-nums text-ce-ink-3">
              {formatClock(duration)} long · starts at {formatTime(clip.start_seconds)}
              {duration > LONG_FOR_X_S ? <span className="text-ce-ink"> · long for X</span> : null}
            </p>
          </div>
          {busy ? null : (
            <button
              type="button"
              onClick={() => onToggle(!clip.selected)}
              disabled={disabled}
              className={btn.secondaryM}
            >
              {clip.selected ? "● Added" : "○ Add to render"}
            </button>
          )}
        </div>

        <div className="rounded-[10px] bg-ce-surface-2/60 p-4">
          {caption ? (
            <p className="whitespace-pre-line text-[14px] leading-relaxed text-ce-ink">{caption}</p>
          ) : (
            <p className="text-[13px] text-ce-ink-2">
              {writing
                ? "Writing the caption… about 30 seconds."
                : "The post caption is written when you add this clip, so you only pay for clips you keep."}
            </p>
          )}
        </div>

        <button type="button" onClick={onOpen} className="self-start text-[13px] text-ce-ink-2 hover:text-white">
          Edit caption, style, or transcript →
        </button>
        </div>
      </div>
    </aside>
  );
}

const LONG_FOR_X_S = 140;

/** One clip in the list. Click to watch it in the pane. */
const ClipRow = forwardRef<
  HTMLLIElement,
  {
    clip: BoardClip;
    active: boolean;
    dim: boolean;
    showSpeaker: boolean;
    onPick: () => void;
    onToggle: (next: boolean) => void;
    disabled: boolean;
  }
>(function ClipRow({ clip, active, dim, showSpeaker, onPick, onToggle, disabled }, ref) {
  const busy = clip.render_status === "rendering";
  // Ticked clips are also "pending"; only call it queued while a
  // render request is actually in flight.
  const queued = clip.render_status === "pending" && clip.selected && disabled;
  const st = clipStatus(clip);
  const noCaption = !(clip.caption_x ?? "").trim();
  const duration = clip.end_seconds - clip.start_seconds;
  const long = duration > LONG_FOR_X_S;

  return (
    <li
      ref={ref}
      className={`group relative flex gap-3 rounded-[10px] px-3 py-3 transition ${
        active ? "bg-ce-surface-2 ring-1 ring-inset ring-ce-rule-strong" : "hover:bg-ce-surface-2/50"
      } ${dim ? "opacity-60" : ""}`}
    >
      {busy ? (
        <span className="mt-0.5 h-5 w-5 flex-shrink-0" />
      ) : (
        <button
          type="button"
          role="checkbox"
          aria-checked={clip.selected}
          aria-label={clip.selected ? `Remove ${clip.title} from render` : `Add ${clip.title} to render`}
          onClick={() => onToggle(!clip.selected)}
          disabled={disabled}
          className={`relative z-10 mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-md border-2 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ce-ink ${
            clip.selected
              ? "border-ce-ink bg-ce-ink text-ce-bg"
              : "border-ce-rule-strong text-transparent hover:border-ce-rule-strong"
          }`}
        >
          <svg viewBox="0 0 12 12" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2 6.5l2.5 2.5L10 3" />
          </svg>
        </button>
      )}

      <button
        type="button"
        onClick={onPick}
        aria-current={active ? "true" : undefined}
        className="min-w-0 flex-1 text-left outline-none after:absolute after:inset-0 after:rounded-[10px] focus-visible:after:ring-2 focus-visible:after:ring-ce-ink"
      >
        <span className="flex items-baseline justify-between gap-3">
          <span className={`truncate text-[15px] font-medium ${active ? "text-white" : "text-ce-ink"}`}>
            {clip.title}
          </span>
          <span className={`flex-shrink-0 font-mono text-[12px] tabular-nums ${long ? "text-ce-ink" : "text-ce-ink-2"} ${clip.selected ? "" : "ce-unchosen"}`}>
            {formatClock(duration)}
          </span>
        </span>
        <span className={`mt-1 line-clamp-2 text-[13px] leading-snug text-ce-ink-2`}>
          {noCaption
            ? clip.pull_quote
              ? `“${clip.pull_quote}”`
              : (clip.transcript_excerpt ?? "")
            : hookLine(clip)}
        </span>
        {clip.selected || (clip.score ?? 0) >= 5 || busy || queued || st || (showSpeaker && clip.speaker_label) ? (
          <span className={`mt-2 flex flex-wrap items-center gap-2 text-[11px] font-medium ${clip.selected ? "" : "ce-unchosen"}`}>
            {clip.selected && !busy && !queued ? (
              <span className="ce-meta text-ce-ink">● Kept</span>
            ) : null}
            {(clip.score ?? 0) >= 5 ? (
              <span className="rounded-[3px] bg-ce-surface-2 px-2 py-0.5 text-ce-ink">Top pick</span>
            ) : null}
            {busy || queued ? (
              <span className="rounded-[3px] bg-ce-surface-2 px-2 py-0.5 text-ce-ink">
                {busy ? "Rendering…" : "Queued"}
              </span>
            ) : st ? (
              <span
                className={`rounded-[3px] px-2 py-0.5 ${
                  st.tone === "bad" ? "bg-ce-surface-2 text-ce-ink" : "bg-ce-surface-2 text-ce-ink"
                }`}
              >
                {st.label}
              </span>
            ) : null}
            {showSpeaker && clip.speaker_label ? (
              <span className="font-normal text-ce-ink-2">{clip.speaker_label}</span>
            ) : null}
          </span>
        ) : null}
      </button>
    </li>
  );
});

/** Strip guide markup (leading dashes, quote markers) for display. */
function cleanCaption(s: string): string {
  return s
    .split("\n")
    .map((l) => l.replace(/^\s*[-–—>]\s?/, ""))
    .join("\n")
    .trim();
}

function hookLine(c: BoardClip): string {
  const fromHooks = c.caption_hooks?.[0];
  if (fromHooks) return cleanCaption(fromHooks);
  const first = cleanCaption((c.caption_x ?? "").split(/\n\s*\n/)[0] ?? "");
  if (first) return first;
  return c.pull_quote ? `“${c.pull_quote}”` : (c.transcript_excerpt ?? "");
}

function RenderBar({
  selectedCount,
  firstRender,
  inFlight,
  error,
  rendering,
  style,
  onStyleChange,
  onRender,
  onStop,
}: {
  selectedCount: number;
  firstRender: boolean;
  inFlight: number;
  error: string | null;
  rendering: boolean;
  style: RenderStyle;
  onStyleChange: (next: RenderStyle) => void;
  onRender: () => void;
  onStop: () => Promise<void>;
}) {
  const [styleOpen, setStyleOpen] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  // Style popover: anchored to its button; Esc or an outside click closes it.
  const styleRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!styleOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setStyleOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (styleRef.current && !styleRef.current.contains(e.target as Node)) setStyleOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [styleOpen]);
  const [stopping, setStopping] = useState(false);
  const cs = style.caption_style;
  const fontName =
    { anton: "Anton", inter: "Bold", "sans-bold": "Sans Bold", sans: "Sans" }[
      cs.font
    ] ?? cs.font;
  return (
    // Right-aligned with the content's right edge (page gutter), not
    // centred on the viewport.
    <div className="fixed bottom-4 left-4 right-4 z-30 lg:left-auto lg:right-8 lg:w-[min(768px,calc(100vw-232px-64px))]">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-ce-rule-strong bg-ce-surface-2 p-3 pl-4">
        <div className="min-w-0 text-sm" aria-live="polite">
          {error ? (
            <span className="ce-error text-ce-ink">{error}</span>
          ) : selectedCount > 0 ? (
            <span className="text-ce-ink-2">
              <span className="font-semibold text-white">
                {selectedCount} selected
              </span>{" "}
              · about {firstRender ? 4 + selectedCount : Math.max(1, selectedCount)} min
            </span>
          ) : confirmStop ? (
            <span className="text-ce-ink-2">
              Stop and go back to picking? A clip already mid-render may still finish.
            </span>
          ) : (
            <span className="text-ce-ink-2">
              Rendering {inFlight} clip{inFlight === 1 ? "" : "s"}. You can keep
              browsing or leave.
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {selectedCount > 0 ? (
            <span ref={styleRef} className="relative">
            <button
              type="button"
              onClick={() => setStyleOpen((v) => !v)}
              aria-expanded={styleOpen}
              className={btn.secondaryM}
              title="Change the look for this render"
            >
              {style.aspect_ratio} · {fontName}
              <svg
                aria-hidden
                viewBox="0 0 12 12"
                className="h-3 w-3"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
              >
                <path d={styleOpen ? "m3 7.5 3-3 3 3" : "m3 4.5 3 3 3-3"} />
              </svg>
            </button>
              {styleOpen ? (
                <div
                  role="dialog"
                  aria-label="Style for this render"
                  className="ce-pop absolute bottom-full right-0 z-40 mb-2 max-h-[calc(100dvh-200px)] w-[min(640px,calc(100vw-32px))] overflow-y-auto overscroll-contain rounded-[10px] border border-ce-rule-strong bg-ce-surface-2 p-4"
                >
          <div className="mb-3 flex items-center justify-between">
            <div>
              <div className="text-[15px] font-semibold">
                Style for this render
              </div>
              <div className="text-xs text-ce-ink-2">
                Applies to every selected clip, except clips you styled one by
                one. Change your default in Settings.
              </div>
            </div>
            <button
              type="button"
              onClick={() => setStyleOpen(false)}
              className={btn.secondaryS}
            >
              Done
            </button>
          </div>
          <StylePanel style={style} onChange={onStyleChange} />
        </div>
      ) : null}
            </span>
          ) : null}
          {inFlight > 0 && selectedCount === 0 ? (
            confirmStop ? (
              <>
                <button type="button" onClick={() => setConfirmStop(false)} className={btn.secondaryM} disabled={stopping}>
                  Keep going
                </button>
                <button
                  type="button"
                  disabled={stopping}
                  onClick={async () => {
                    setStopping(true);
                    await onStop();
                    setStopping(false);
                    setConfirmStop(false);
                  }}
                  className={btn.secondaryM}
                >
                  <span aria-hidden>■</span>
                  {stopping ? "Stopping…" : "Yes, stop"}
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setConfirmStop(true)} className={btn.secondaryM}>
                Stop rendering
              </button>
            )
          ) : null}
          {selectedCount > 0 ? (
            <button
              type="button"
              onClick={onRender}
              disabled={rendering}
              className={btn.primaryM}
            >
              {rendering
                ? "Starting…"
                : `Render ${selectedCount} clip${selectedCount === 1 ? "" : "s"}`}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

type Tab = "caption" | "style" | "transcript";

function ClipEditor({
  episodeTitle,
  clip,
  index,
  total,
  prevId,
  nextId,
  onOpen,
  videoUrl,
  preview,
  batchStyle,
  onToggle,
  onClipStyleChange,
  onClipStyleReset,
  onCaptionChange,
  onRangeChange,
  onRendered,
  disabled,
}: {
  episodeTitle?: string | null;
  clip: BoardClip;
  index: number;
  total: number;
  prevId: string | null;
  nextId: string | null;
  onOpen: (id: string | null) => void;
  videoUrl: string | undefined;
  preview: SourcePreview | null;
  batchStyle: RenderStyle;
  onToggle: (next: boolean) => void;
  onClipStyleChange: (next: RenderStyle) => void;
  onClipStyleReset: () => void;
  onCaptionChange: (next: string) => void;
  onRangeChange: (start: number, end: number) => void;
  onRendered: () => void;
  disabled: boolean;
}) {
  const [tab, setTab] = useState<Tab>("caption");
  const rendered = clip.render_status === "done";
  // A finished clip opens loud (the payoff). Editing switches to the
  // working layout below: same components, same handlers.
  const [editing, setEditing] = useState(false);
  const busy = clip.render_status === "rendering";
  const duration = clip.end_seconds - clip.start_seconds;
  const ownStyle = rendered || (clip.style_locked && !!clip.caption_style);
  const effectiveStyle: RenderStyle =
    ownStyle && clip.caption_style
      ? {
          aspect_ratio:
            (clip.aspect_ratio as RenderStyle["aspect_ratio"]) ??
            batchStyle.aspect_ratio,
          caption_style: {
            ...batchStyle.caption_style,
            ...(clip.caption_style as Partial<RenderStyle["caption_style"]>),
          },
        }
      : batchStyle;

  // Remember the starting look/range of a rendered clip so we can say
  // "Re-render with changes" only when something actually changed.
  const baseline = useRef(
    JSON.stringify([effectiveStyle, clip.start_seconds, clip.end_seconds]),
  );
  const changed =
    rendered &&
    baseline.current !==
      JSON.stringify([effectiveStyle, clip.start_seconds, clip.end_seconds]);

  const checks = clip.caption_notes?.checks?.length ?? 0;
  const tabs: Array<{ key: Tab; label: string; badge?: number }> = [
    { key: "caption", label: "Caption", badge: checks || undefined },
    { key: "style", label: "Style" },
    { key: "transcript", label: "Transcript" },
  ];

  if (rendered && !editing) {
    return (
      <LoudClip
        clip={clip}
        episodeTitle={episodeTitle ?? null}
        videoUrl={videoUrl}
        aspect={effectiveStyle.aspect_ratio}
        index={index}
        total={total}
        prevId={prevId}
        nextId={nextId}
        onOpen={onOpen}
        onEdit={() => setEditing(true)}
        actions={
          <ClipActions
            clip={clip}
            videoUrl={videoUrl}
            busy={busy}
            changed={changed}
            onToggle={onToggle}
            onRendered={onRendered}
            disabled={disabled}
          />
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onOpen(null)}
          className={btn.secondaryS}
        >
          ← All clips
        </button>
        <div className="flex items-center gap-2">
          <span className="text-[13px] text-ce-ink-3">
            Clip {index + 1} of {total}
          </span>
          <button
            type="button"
            onClick={() => prevId && onOpen(prevId)}
            disabled={!prevId}
            className={btn.secondaryS}
            aria-label="Previous clip"
          >
            ↑ Prev
          </button>
          <button
            type="button"
            onClick={() => nextId && onOpen(nextId)}
            disabled={!nextId}
            className={btn.secondaryS}
            aria-label="Next clip"
          >
            ↓ Next
          </button>
        </div>
      </div>

      <div>
        <h2 className="text-balance text-xl font-semibold leading-snug sm:text-2xl">
          {clip.title}
        </h2>
        <div className="mt-1 text-[13px] text-ce-ink-3">
          {formatTime(clip.start_seconds)}–{formatTime(clip.end_seconds)} ·{" "}
          {formatDuration(duration)}
          {clip.speaker_label ? ` · ${clip.speaker_label}` : ""}
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-[minmax(320px,440px)_1fr] lg:gap-10">
        <div className="flex flex-col gap-4 lg:sticky lg:top-6 lg:self-start">
          {rendered ? (
            <RenderedLeftPane
              videoUrl={videoUrl}
              preview={preview}
              clip={clip}
              effectiveStyle={effectiveStyle}
              onRangeChange={onRangeChange}
              disabled={disabled}
            />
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
            <TrimWidget
              clipId={clip.id}
              startSeconds={clip.start_seconds}
              endSeconds={clip.end_seconds}
              onChange={onRangeChange}
              disabled={disabled}
            />
          )}

          {clip.boundary_flag && !rendered ? (
            <p className="rounded-[10px] border border-ce-rule-strong bg-ce-surface-2 px-3 py-2.5 text-[13px] text-ce-ink">
              <span className="font-semibold">Check the ending.</span> This clip
              hit the {MAX_CLIP_SECONDS / 60}-minute cap, so the end may cut off
              mid-thought. Trim it, or render it as is.
            </p>
          ) : null}

          <ClipActions
            clip={clip}
            videoUrl={videoUrl}
            busy={busy}
            changed={changed}
            onToggle={onToggle}
            onRendered={onRendered}
            disabled={disabled}
          />
          {clip.render_status === "failed" ? (
            <FailureBox clipId={clip.id} errorMessage={clip.error_message} />
          ) : null}
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <div
            role="tablist"
            aria-label="Clip details"
            className="flex gap-6 border-b border-ce-rule"
          >
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={`-mb-px flex items-center gap-1.5 border-b-2 pb-2.5 text-sm font-medium transition ${
                  tab === t.key
                    ? "border-ce-ink text-ce-ink"
                    : "border-transparent text-ce-ink-2 hover:text-ce-ink"
                }`}
              >
                {t.label}
                {t.badge ? (
                  <span className="font-mono text-[12px] tabular-nums text-ce-ink-3">
                    {t.badge}
                  </span>
                ) : null}
              </button>
            ))}
          </div>

          {tab === "caption" ? (
            <CaptionEditor
              clipId={clip.id}
              initial={clip.caption_x ?? ""}
              hooks={clip.caption_hooks ?? null}
              notes={clip.caption_notes ?? null}
              onChange={onCaptionChange}
              pullQuote={clip.pull_quote}
              rows={14}
            />
          ) : tab === "style" ? (
            <div className="flex flex-col gap-4">
              <p className="text-[13px] text-ce-ink-2">
                {rendered
                  ? "Change the look, preview it on the left, then press Re-render with changes."
                  : clip.style_locked
                    ? "This clip has its own look. Other clips keep the render style."
                    : "This clip uses the render style. Changing anything here gives it its own look."}
                {clip.style_locked && !rendered ? (
                  <>
                    {" "}
                    <button
                      type="button"
                      onClick={onClipStyleReset}
                      className="text-ce-ink underline-offset-2 hover:underline"
                    >
                      Use the render style again
                    </button>
                  </>
                ) : null}
              </p>
              <StylePanel
                style={effectiveStyle}
                onChange={onClipStyleChange}
                disabled={disabled}
              />
            </div>
          ) : (
            <TranscriptTab
              pullQuote={clip.pull_quote}
              rawTranscript={clip.transcript_raw}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function ratioNum(aspect: string): number {
  const [w, h] = aspect.split(":").map(Number);
  return w > 0 && h > 0 ? w / h : 9 / 16;
}

/** Mark draws once per clip per page view (no storage). */
const drawnMarks = new Set<string>();

/**
 * The loud register: a finished clip, ready to post. Footage fills the
 * screen (darkened only, kept sharp), display type, the mark draws in.
 */
function LoudClip({
  clip,
  episodeTitle,
  videoUrl,
  aspect,
  index,
  total,
  prevId,
  nextId,
  onOpen,
  onEdit,
  actions,
}: {
  clip: BoardClip;
  episodeTitle: string | null;
  videoUrl: string | undefined;
  aspect: string;
  index: number;
  total: number;
  prevId: string | null;
  nextId: string | null;
  onOpen: (id: string | null) => void;
  onEdit: () => void;
  actions: React.ReactNode;
}) {
  const [draw] = useState(() => !drawnMarks.has(clip.id));
  // Load one copy first: the player. The darkened background reuses the
  // same (now cached) file once the player has a frame, instead of two
  // full downloads racing and showing nothing.
  const playerRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const v = playerRef.current?.querySelector("video");
    if (!v) return;
    if (v.readyState >= 2) {
      setReady(true);
      return;
    }
    const on = () => setReady(true);
    v.addEventListener("loadeddata", on);
    return () => v.removeEventListener("loadeddata", on);
  }, [videoUrl]);
  useEffect(() => {
    drawnMarks.add(clip.id);
  }, [clip.id]);
  const duration = clip.end_seconds - clip.start_seconds;
  const ratio = ratioOf(aspect);

  return (
    <div data-register="loud" className="relative">
      {/* Background: the clip itself, darkened. */}
      <div aria-hidden className="pointer-events-none fixed inset-y-0 left-0 right-0 -z-10 overflow-hidden lg:left-[232px]">
        {videoUrl && ready ? (
          <video src={`${videoUrl}#t=1`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
        ) : null}
        <div className="absolute inset-0 bg-black/55" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={() => onOpen(null)} className={btn.secondaryS}>
          ← All clips
        </button>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[12px] tabular-nums text-ce-ink-2">
            {index + 1} / {total}
          </span>
          <button type="button" onClick={() => prevId && onOpen(prevId)} disabled={!prevId} className={btn.secondaryS} aria-label="Previous clip">
            ↑ Prev
          </button>
          <button type="button" onClick={() => nextId && onOpen(nextId)} disabled={!nextId} className={btn.secondaryS} aria-label="Next clip">
            ↓ Next
          </button>
        </div>
      </div>

      <div className="ce-loud-grid mt-8">
        <div className="ce-loud-copy flex min-w-0 flex-col gap-5">
          <div className="ce-meta text-ce-ink">
            ■ Ready · <span className="tabular-nums">{formatClock(duration)}</span> · {aspect}
          </div>
          <h2 className="ce-display ce-title line-clamp-3 text-ce-ink">{clip.title}</h2>
          {episodeTitle ? <p className="text-[14px] text-ce-ink-2">{episodeTitle}</p> : null}
          <div className="flex flex-col gap-3">
            {actions}
            <button type="button" onClick={onEdit} className={`${btn.secondaryM} self-start`}>
              Edit trim, caption, style
            </button>
          </div>
        </div>

        <div
          ref={playerRef}
          className="ce-loud-player relative mx-auto"
          // True shape, as tall as min(80dvh, 760px) allows without
          // overflowing its column (a 16:9 render gets a wider, shorter box).
          style={{ aspectRatio: ratio, ["--ce-ratio" as string]: ratioNum(aspect) }}
        >
          {videoUrl ? (
            <>
              <VideoPlayer src={videoUrl} />
              {!ready ? (
                // Honest loading state instead of a black 0:00 player.
                <div className="ce-pulse pointer-events-none absolute inset-0 flex items-center justify-center rounded-[3px] bg-ce-surface-2 font-mono text-[12px] text-ce-ink-2">
                  Loading clip…
                </div>
              ) : null}
            </>
          ) : (
            <div className="flex h-full items-center justify-center rounded-[3px] bg-ce-surface-2 text-xs text-ce-ink-2">
              Preview unavailable. Reload the page.
            </div>
          )}
          <PencilMark className={`absolute -inset-5 h-[calc(100%+40px)] w-[calc(100%+40px)] text-ce-ink ${draw ? "" : "ce-mark-static"}`} />
        </div>
      </div>
    </div>
  );
}

function ClipActions({
  clip,
  videoUrl,
  busy,
  changed,
  onToggle,
  onRendered,
  disabled,
}: {
  clip: BoardClip;
  videoUrl: string | undefined;
  busy: boolean;
  changed: boolean;
  onToggle: (next: boolean) => void;
  onRendered: () => void;
  disabled: boolean;
}) {
  const [rerendering, setRerendering] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function rerender() {
    setErr(null);
    setRerendering(true);
    const res = await retryRenderClip(clip.id);
    setRerendering(false);
    if (!res.ok) {
      setErr(res.error ?? "The render didn't start. Try again.");
      return;
    }
    onRendered();
  }

  if (busy) {
    return (
      <div className="flex items-center gap-2 rounded-[10px] bg-ce-surface-2 px-3 py-2.5 text-[13px] text-ce-ink ring-1 ring-inset ring-ce-rule-strong">
        <span className="h-3.5 w-3.5 animate-spin rounded-[3px] border-2 border-ce-rule-strong border-t-ce-rule-strong motion-reduce:animate-none" />
        Rendering. About 2 minutes. You can open other clips meanwhile.
      </div>
    );
  }

  if (clip.render_status !== "done") {
    return (
      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={() => onToggle(!clip.selected)}
          disabled={disabled}
          className={clip.selected ? btn.secondaryM : btn.primaryM}
        >
          {clip.selected ? "✓ Selected for render" : "Select for render"}
        </button>
        <p className="text-xs text-ce-ink-3">
          {clip.selected
            ? "Go back to All clips and press Render when you've picked the rest."
            : "Selected clips render together from the All clips view."}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {changed ? (
          <button
            type="button"
            onClick={rerender}
            disabled={rerendering}
            className={btn.secondaryM}
          >
            {rerendering ? "Starting…" : "Re-render with changes"}
          </button>
        ) : (
          <DownloadButton
            clipId={clip.id}
            videoUrl={videoUrl}
            filename={buildFilename(clip)}
          />
        )}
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
      </div>
      {changed ? (
        <p className="text-xs text-ce-ink-3">
          You changed the look or the trim. The downloadable file updates after
          the re-render.
        </p>
      ) : (
        <button
          type="button"
          onClick={rerender}
          disabled={rerendering}
          className="self-start text-xs text-ce-ink-3 underline-offset-2 hover:text-ce-ink-2 hover:underline"
        >
          {rerendering ? "Starting…" : "Render again"}
        </button>
      )}
      {err ? <p className="ce-error text-xs text-ce-ink">{err}</p> : null}
    </div>
  );
}

function TranscriptTab({
  pullQuote,
  rawTranscript,
}: {
  pullQuote: string | null;
  rawTranscript: string | null;
}) {
  if (!rawTranscript) {
    return (
      <p className="text-sm text-ce-ink-3">
        No transcript is stored for this clip.
      </p>
    );
  }
  const pq = (pullQuote || "").trim();
  const matched = pq
    ? normalizeForMatch(rawTranscript).includes(
        normalizeForMatch(pq).slice(0, 80),
      )
    : true;
  return (
    <div className="flex flex-col gap-3">
      <p
        className={`text-[13px] ${matched ? "text-ce-ink-3" : "text-ce-ink"}`}
      >
        {matched
          ? "What's said in this clip, from the transcript. The key line is highlighted."
          : "The key line isn't in this clip's transcript. Check the caption's quotes before posting."}
      </p>
      <p className="whitespace-pre-wrap rounded-[10px] border border-ce-rule bg-ce-surface p-4 text-[15px] leading-relaxed text-ce-ink-2">
        {highlight(rawTranscript, pq)}
      </p>
    </div>
  );
}

function highlight(text: string, quote: string): React.ReactNode {
  if (!quote) return text;
  const at = text.toLowerCase().indexOf(quote.toLowerCase().slice(0, 60));
  if (at < 0) return text;
  const end = Math.min(text.length, at + quote.length);
  return (
    <>
      {text.slice(0, at)}
      <mark className="rounded bg-ce-surface-2 px-0.5 text-white">
        {text.slice(at, end)}
      </mark>
      {text.slice(end)}
    </>
  );
}

function formatClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function VideoPane({ videoUrl }: { videoUrl: string | undefined }) {
  if (!videoUrl) {
    return (
      <div className="flex aspect-video items-center justify-center rounded-md border border-ce-rule bg-black text-xs text-ce-ink-3">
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
    <section className="rounded-md border border-ce-rule/70 bg-ce-surface/50">
      <div className="flex items-center justify-between px-3 py-2">
        <span className="text-[11px] font-medium uppercase tracking-wide text-ce-ink-3">
          Caption
        </span>
        <span className="text-[11px] text-ce-ink-3">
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
        className="block w-full resize-y bg-transparent px-3 py-2 text-sm leading-relaxed text-ce-ink placeholder:text-ce-ink-3 focus:outline-none disabled:opacity-60"
        placeholder="Caption goes here…"
      />
      {pullQuote ? (
        <div className="border-t border-ce-rule px-3 py-2 text-[11px] italic text-ce-ink-3">
          Key line: &ldquo;{pullQuote}&rdquo;
        </div>
      ) : null}
      {hooks.length > 1 ? (
        <div className="border-t border-ce-rule px-3 py-2">
          <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-ce-ink-3">
            Hook options
          </div>
          <ul className="flex flex-col gap-1.5">
            {hooks.map((h, i) => {
              const inUse = value.trimStart().startsWith(h.trim());
              return (
                <li
                  key={i}
                  className="flex items-start gap-2 text-xs text-ce-ink-2"
                >
                  <span className="min-w-0 flex-1 leading-relaxed">
                    {h}
                    {i === 0 ? (
                      <span className="ml-1.5 text-[10px] text-ce-ink-3">
                        recommended
                      </span>
                    ) : null}
                  </span>
                  <button
                    type="button"
                    onClick={() => applyHook(h)}
                    disabled={inUse || regenerating}
                    className="flex-shrink-0 rounded border border-ce-rule px-2 py-0.5 text-[11px] text-ce-ink-2 hover:border-ce-rule-strong disabled:opacity-40"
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
        // Proof card: fact-check notes on paper.
        <div className="border-t border-ce-paper-rule bg-ce-paper px-4 py-3 text-ce-paper-ink">
          <div className="ce-meta mb-2 text-ce-paper-ink-2">
            Check before posting
          </div>
          {notes?.checks?.length ? (
            <ul className="flex flex-col gap-1.5 text-[13px] leading-relaxed">
              {notes.checks.map((c, i) => (
                <li key={i} className="border-l border-ce-paper-rule pl-2.5 underline decoration-dotted decoration-ce-paper-ink-2 underline-offset-4">{c}</li>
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
                  className="truncate font-mono text-[11px] text-ce-paper-ink-2 hover:text-ce-paper-ink"
                >
                  {u}
                </a>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      {regenError ? (
        <div className="ce-error border-t border-ce-rule-strong bg-ce-surface-2 px-3 py-2 text-[11px] text-ce-ink">
          {regenError}
        </div>
      ) : null}
      <div className="flex items-center justify-between border-t border-ce-rule px-3 py-2">
        <button
          type="button"
          onClick={onRegenerate}
          disabled={regenerating}
          title="Rewrite the caption with the caption guide (researches context; ~30-90s)"
          className="flex items-center gap-1.5 rounded border border-ce-rule px-2.5 py-1 text-xs text-ce-ink-2 hover:border-ce-rule-strong disabled:opacity-50"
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
          className="rounded border border-ce-rule-strong px-2.5 py-1 text-xs text-ce-ink hover:border-ce-rule-strong"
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
      className={btn.secondaryM}
    >
      {copied ? "Link copied ✓" : "Copy link"}
    </button>
  );
}

function DownloadButton({
  clipId,
  videoUrl,
  filename,
}: {
  clipId: string;
  videoUrl: string | undefined;
  filename: string;
}) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [dlError, setDlError] = useState<string | null>(null);

  async function onClick() {
    if (!videoUrl) return;
    setState("busy");
    setDlError(null);
    try {
      await downloadClip(clipId, videoUrl, filename);
      setState("done");
      markClipDownloaded(clipId).catch(() => {});
    } catch (e) {
      setState("idle");
      setDlError(e instanceof Error ? e.message : "Download failed.");
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={onClick}
        disabled={state === "busy" || !videoUrl}
        className={btn.primaryM}
      >
        {state === "busy"
          ? "Downloading…"
          : state === "done"
            ? "Downloaded ✓"
            : "Download MP4"}
      </button>
      {dlError ? <span className="ce-error text-[12px]">{dlError}</span> : null}
    </>
  );
}

function normalizeForMatch(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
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
      <div className="inline-flex self-start rounded-md border border-ce-rule bg-ce-surface p-0.5">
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
        <div className="rounded-md border border-ce-rule bg-ce-surface p-6 text-center text-sm text-ce-ink-3">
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
        active ? "bg-ce-ink text-ce-bg" : "text-ce-ink-2 hover:text-white"
      }`}
    >
      {children}
    </button>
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
    <div className="rounded-md border border-ce-rule-strong bg-ce-surface-2 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-ce-ink">
          This clip failed to render
        </span>
        <button
          type="button"
          onClick={onRetry}
          disabled={busy}
          className="rounded bg-ce-surface-2 px-2.5 py-1 text-ce-ink hover:bg-ce-surface-2 disabled:opacity-50"
        >
          {busy ? "Retrying…" : "Retry render"}
        </button>
      </div>
      {note ? <div className="mt-2 text-ce-ink">{note}</div> : null}
      {errorMessage ? (
        <details className="mt-3">
          <summary className="cursor-pointer text-ce-ink">
            Show last error
          </summary>
          <pre className="mt-2 whitespace-pre-wrap break-all font-mono text-[11px] text-ce-ink">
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
