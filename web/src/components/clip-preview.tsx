"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { updateClipRange } from "@/app/actions/projects";
import { MAX_CLIP_SECONDS } from "@/lib/clip-limits";
import type { RenderStyle } from "@/components/style-panel";

/**
 * Full clip preview + trim editor for candidate clips.
 *
 * URL projects: YouTube iframe embed with API control.
 * Upload projects: <video> with signed URL to source in Supabase.
 *
 * Timeline: two draggable trim handles + playhead. Click to seek.
 * Play/pause loops between the trim handles when "Loop clip" is on
 * (default), so a hit-play preview shows the clip you'd render.
 *
 * Caption overlay: sits above the player, styled with the current
 * RenderStyle (font, size, color, position), showing the pull-quote
 * (chunked by words_per_chunk) so you see what the burned caption
 * will look like on the actual footage.
 */
export function ClipPreview({
  clipId,
  sourceKind,
  sourceRef,
  uploadUrl,
  startSeconds,
  endSeconds,
  pullQuote,
  transcriptSegments,
  style,
  onRangeChange,
  disabled,
}: {
  clipId: string;
  sourceKind: "youtube_url" | "upload";
  sourceRef: string;
  uploadUrl: string | null;
  startSeconds: number;
  endSeconds: number;
  pullQuote: string | null;
  transcriptSegments: Array<{ start: number; end: number; text: string }> | null;
  style: RenderStyle;
  onRangeChange: (start: number, end: number) => void;
  disabled?: boolean;
}) {
  // Local editable range — pushed to the server (debounced) on
  // release so scrubbing feels instant.
  const [start, setStart] = useState(startSeconds);
  const [end, setEnd] = useState(endSeconds);
  const [current, setCurrent] = useState(startSeconds);
  const [playing, setPlaying] = useState(false);
  const [loopClip, setLoopClip] = useState(true);
  const [saveState, setSaveState] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // User-tunable caption sync offset (seconds). Positive = captions
  // appear earlier. Perception varies so we expose a small dial.
  const [captionOffsetSec, setCaptionOffsetSec] = useState<number>(0.25);
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem("clipengine.captionOffset");
      if (stored != null) {
        const n = parseFloat(stored);
        if (Number.isFinite(n)) setCaptionOffsetSec(n);
      }
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    try {
      window.localStorage.setItem(
        "clipengine.captionOffset",
        String(captionOffsetSec),
      );
    } catch {
      /* ignore */
    }
  }, [captionOffsetSec]);

  useEffect(() => {
    setStart(startSeconds);
    setEnd(endSeconds);
    setCurrent(startSeconds);
  }, [clipId, startSeconds, endSeconds]);

  function commitRange(nextStart: number, nextEnd: number) {
    let s = Math.max(0, Math.round(nextStart * 10) / 10);
    let e = Math.max(0, Math.round(nextEnd * 10) / 10);
    if (e - s < 5) {
      if (nextStart !== start) s = Math.max(0, e - 5);
      else e = s + 5;
    }
    if (e - s > MAX_CLIP_SECONDS) {
      if (nextStart !== start) s = e - MAX_CLIP_SECONDS;
      else e = s + MAX_CLIP_SECONDS;
    }
    setStart(s);
    setEnd(e);
    if (current < s) setCurrent(s);
    if (current > e) setCurrent(e);

    setSaveError(null);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      setSaveState("saving");
      const res = await updateClipRange(clipId, s, e);
      if (!res.ok) {
        setSaveError(res.error ?? "Save failed.");
        setSaveState("error");
        return;
      }
      onRangeChange(s, e);
      setSaveState("saved");
      setTimeout(() => setSaveState("idle"), 1200);
    }, 400);
  }

  // Duration to display in the timeline. For URL: unknown-until-
  // loaded; we default to endSeconds+30s as a working scale, then
  // update when the player reports duration.
  const [sourceDuration, setSourceDuration] = useState<number>(
    Math.max(endSeconds + 30, 60),
  );

  // Player refs / handlers (delegated to child by kind).
  const playerHandleRef = useRef<{
    seek: (s: number) => void;
    play: () => void;
    pause: () => void;
  } | null>(null);

  function seek(s: number) {
    setCurrent(s);
    playerHandleRef.current?.seek(s);
  }
  function play() {
    playerHandleRef.current?.play();
  }
  function pause() {
    playerHandleRef.current?.pause();
  }

  // Loop enforcement: when current time steps outside [start,end]
  // and loopClip is on, seek back to start. When playing past end
  // without loop, we pause.
  useEffect(() => {
    if (!playing) return;
    if (current > end + 0.1) {
      if (loopClip) seek(start);
      else pause();
    } else if (current < start - 0.1) {
      seek(start);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, playing]);

  const aspectRatio = style.aspect_ratio;
  const hasLiveCaptions = !!(transcriptSegments && transcriptSegments.length > 0);
  // We show the source at its NATURAL ratio (16:9 for most YouTube)
  // but position captions using the same math the ffmpeg render
  // will use on the target aspect.
  return (
    <div className="flex flex-col gap-3">
      <div className="relative overflow-hidden rounded-lg bg-black">
        <div className="relative w-full">
          <div
            className="relative w-full"
            style={{ aspectRatio: "16 / 9" }}
          >
            {sourceKind === "youtube_url" ? (
              <YouTubePlayer
                sourceRef={sourceRef}
                start={start}
                end={end}
                loopClip={loopClip}
                onReady={(handle) => {
                  playerHandleRef.current = handle;
                }}
                onTime={setCurrent}
                onDuration={setSourceDuration}
                onPlayingChange={setPlaying}
              />
            ) : (
              <NativeVideoPlayer
                src={uploadUrl ?? ""}
                start={start}
                end={end}
                loopClip={loopClip}
                onReady={(handle) => {
                  playerHandleRef.current = handle;
                }}
                onTime={setCurrent}
                onDuration={setSourceDuration}
                onPlayingChange={setPlaying}
              />
            )}
            <CaptionOverlay
              pullQuote={pullQuote}
              segments={transcriptSegments}
              style={style}
              currentInClip={Math.max(0, current - start)}
              clipDuration={end - start}
              leadOffset={captionOffsetSec}
            />
            <div className="pointer-events-none absolute inset-0 border-2 border-transparent">
              <AspectFrame aspect={aspectRatio} />
            </div>
          </div>
        </div>
      </div>

      <TransportBar
        current={current}
        start={start}
        end={end}
        playing={playing}
        onTogglePlay={() => (playing ? pause() : play())}
        loopClip={loopClip}
        onLoopChange={setLoopClip}
        saveState={saveState}
        saveError={saveError}
        captionOffsetSec={captionOffsetSec}
        onCaptionOffsetChange={setCaptionOffsetSec}
      />
      {!hasLiveCaptions ? (
        <div className="rounded border border-amber-800/50 bg-amber-950/20 px-3 py-2 text-[11px] text-amber-300/90">
          Live-synced captions aren&rsquo;t stored for this project. Re-analyze
          it (or start a new one) after applying migration 0012 to see word-
          by-word captions here. Style + position preview still works.
        </div>
      ) : null}

      <Timeline
        duration={sourceDuration}
        current={current}
        start={start}
        end={end}
        disabled={disabled}
        onSeek={(s) => seek(s)}
        onChangeStart={(s) => commitRange(s, end)}
        onChangeEnd={(e) => commitRange(start, e)}
      />

      <div className="divide-y divide-zinc-900 rounded-md border border-zinc-900 bg-zinc-950/50 px-3">
        <NudgeRow
          label="Start"
          seconds={start}
          onCommit={(v) => commitRange(v, end)}
          disabled={disabled}
        />
        <NudgeRow
          label="End"
          seconds={end}
          onCommit={(v) => commitRange(start, v)}
          disabled={disabled}
        />
      </div>
    </div>
  );
}

function AspectFrame({ aspect }: { aspect: string }) {
  // Letterbox effect: darken the parts of the 16:9 source that fall
  // OUTSIDE the render aspect crop. Real-editor style — shows you
  // exactly what will end up in the burned MP4.
  const r = aspectToRatio(aspect);
  const sourceR = 16 / 9;
  if (Math.abs(r - sourceR) < 0.02) return null; // 16:9 render = no crop needed

  // Percentage of the source frame that the crop leaves visible.
  const isPortraitCrop = r < sourceR;
  const bandPct = isPortraitCrop
    ? (1 - r / sourceR) * 50 // % on EACH side (left+right)
    : (1 - sourceR / r) * 50; // % on top+bottom

  return (
    <>
      {/* Dark bands on the sides (portrait crops like 9:16, 1:1, 4:5) */}
      {isPortraitCrop ? (
        <>
          <div
            className="absolute inset-y-0 left-0 bg-black/55"
            style={{ width: `${bandPct}%` }}
          />
          <div
            className="absolute inset-y-0 right-0 bg-black/55"
            style={{ width: `${bandPct}%` }}
          />
        </>
      ) : (
        <>
          <div
            className="absolute inset-x-0 top-0 bg-black/55"
            style={{ height: `${bandPct}%` }}
          />
          <div
            className="absolute inset-x-0 bottom-0 bg-black/55"
            style={{ height: `${bandPct}%` }}
          />
        </>
      )}
      <div className="pointer-events-none absolute left-2 top-2 rounded border border-white/25 bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white/80 backdrop-blur">
        {aspect} crop
      </div>
    </>
  );
}

type TimedChunk = { text: string; start: number; end: number };

/**
 * Build word-level chunks from either the real transcript segments
 * (preferred: each word gets its actual whisper start/end) or a
 * fallback pull-quote spread across the clip duration. Grouped into
 * `chunkSize` word chunks for TikTok-style burn.
 *
 * Word timings within a segment are proportional to character count
 * (rough proxy for speech duration) rather than a naive equal-split.
 * "and so I" and "understood" no longer get the same slot — captions
 * track speech much better in the preview.
 */
function buildTimedChunks(
  segments: Array<{ start: number; end: number; text: string }> | null,
  fallbackText: string,
  clipDuration: number,
  chunkSize: number,
): TimedChunk[] {
  const size = Math.max(1, chunkSize);
  const words: Array<{ word: string; start: number; end: number }> = [];

  const distributeWithinSegment = (
    ws: string[],
    segStart: number,
    segEnd: number,
  ) => {
    const dur = Math.max(0.05, segEnd - segStart);
    // Slight length floor: single-char words shouldn't collapse to
    // nothing. Add 1 to every char count so "I" ≈ 2 units, "text"
    // ≈ 5 units, keeping "I" from getting a 20ms slot.
    const weights = ws.map((w) => Math.max(2, w.length + 1));
    const total = weights.reduce((a, b) => a + b, 0);
    let cursor = segStart;
    for (let i = 0; i < ws.length; i++) {
      const share = (weights[i] / total) * dur;
      words.push({
        word: ws[i],
        start: cursor,
        end: cursor + share,
      });
      cursor += share;
    }
  };

  if (segments && segments.length > 0) {
    for (const seg of segments) {
      const ws = seg.text.split(/\s+/).filter(Boolean);
      if (ws.length === 0) continue;
      distributeWithinSegment(ws, seg.start, seg.end);
    }
  } else {
    const ws = (fallbackText || "").split(/\s+/).filter(Boolean);
    if (ws.length === 0 || clipDuration <= 0) return [];
    distributeWithinSegment(ws, 0, clipDuration);
  }

  const chunks: TimedChunk[] = [];
  for (let i = 0; i < words.length; i += size) {
    const group = words.slice(i, i + size);
    chunks.push({
      text: group.map((w) => w.word).join(" "),
      start: group[0].start,
      end: group[group.length - 1].end,
    });
  }
  return chunks;
}

function CaptionOverlay({
  pullQuote,
  segments,
  style,
  currentInClip,
  clipDuration,
  leadOffset,
}: {
  pullQuote: string | null;
  segments: Array<{ start: number; end: number; text: string }> | null;
  style: RenderStyle;
  currentInClip: number;
  clipDuration: number;
  leadOffset: number;
}) {
  const cs = style.caption_style;
  const hasLive = !!segments && segments.length > 0;

  // Live path: word-chunks timed from real whisper segments.
  const liveChunks = useMemo(
    () =>
      hasLive
        ? buildTimedChunks(segments!, "", clipDuration, cs.words_per_chunk)
        : [],
    [hasLive, segments, clipDuration, cs.words_per_chunk],
  );

  // User-tunable lead-time offset (default 250ms). Positive means
  // captions appear earlier than the raw whisper timestamp — useful
  // to compensate for YT iframe polling + browser render lag.
  const LEAD = leadOffset;

  let chunk = "";
  if (hasLive) {
    const active =
      liveChunks.find(
        (c) =>
          currentInClip >= c.start - LEAD && currentInClip < c.end - LEAD,
      ) ?? null;
    if (active) chunk = active.text;
    // else: gap between segments → show nothing (natural pause)
  } else {
    // Fallback: static pull-quote so you at least see font/size/
    // color/position. Doesn't try to fake live sync.
    const raw = pullQuote || "Live captions preview";
    const first = raw.split(/\s+/).slice(0, cs.words_per_chunk).join(" ");
    chunk = first || "Preview";
  }

  if (!chunk) return null;

  const fontFamily =
    cs.font === "anton"
      ? "var(--font-anton), Impact, 'Arial Narrow Bold', sans-serif"
      : cs.font === "inter"
        ? "var(--font-geist-sans), system-ui, sans-serif"
        : "system-ui, -apple-system, sans-serif";
  const fontWeight = cs.font === "anton" || cs.font === "sans-bold" ? 700 : 500;
  const letterSpacing = cs.font === "anton" ? "0.03em" : "0";
  const textTransform = cs.font === "anton" ? ("uppercase" as const) : ("none" as const);

  const o = cs.color_outline;
  const outline = [
    `-2px -2px 0 ${o}`, `2px -2px 0 ${o}`,
    `-2px 2px 0 ${o}`, `2px 2px 0 ${o}`,
    `0 -2px 0 ${o}`, `0 2px 0 ${o}`,
    `-2px 0 0 ${o}`, `2px 0 0 ${o}`,
    `0 3px 6px rgba(0,0,0,0.55)`,
  ].join(", ");

  const positionClass =
    cs.position === "top"
      ? "items-start pt-[8%]"
      : cs.position === "middle"
        ? "items-center"
        : "items-end pb-[10%]";

  // Font size scales relative to the container's rendered height
  // (cqh — % of container height).
  const sizeCqh = (cs.size_px / (style.aspect_ratio === "9:16" ? 1920 : 1080)) * 100;

  return (
    <div
      className={`pointer-events-none absolute inset-0 flex justify-center px-[4%] ${positionClass}`}
      style={{ containerType: "size" }}
    >
      <div
        className="text-center leading-[1.05]"
        style={{
          fontFamily,
          fontSize: `${sizeCqh}cqh`,
          color: cs.color_text,
          fontWeight,
          letterSpacing,
          textTransform,
          textShadow: outline,
          maxWidth: "92%",
          wordBreak: "break-word",
        }}
      >
        {chunk}
      </div>
    </div>
  );
}

function TransportBar({
  current,
  start,
  end,
  playing,
  onTogglePlay,
  loopClip,
  onLoopChange,
  saveState,
  saveError,
  captionOffsetSec,
  onCaptionOffsetChange,
}: {
  current: number;
  start: number;
  end: number;
  playing: boolean;
  onTogglePlay: () => void;
  loopClip: boolean;
  onLoopChange: (next: boolean) => void;
  saveState: "idle" | "saving" | "saved" | "error";
  saveError: string | null;
  captionOffsetSec: number;
  onCaptionOffsetChange: (next: number) => void;
}) {
  const duration = end - start;
  const offsetMs = Math.round(captionOffsetSec * 1000);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={playing ? "Pause" : "Play"}
          className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-black hover:bg-white/90"
        >
          {playing ? (
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">
              <rect x="6" y="5" width="4" height="14" rx="1" />
              <rect x="14" y="5" width="4" height="14" rx="1" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">
              <path d="M8 5v14l11-7z" />
            </svg>
          )}
        </button>
        <span className="font-mono text-[11px] tabular-nums text-zinc-300">
          {formatTime(current)}{" "}
          <span className="text-zinc-600">
            / clip {formatTime(start)}–{formatTime(end)} ({formatDurationLong(duration)})
          </span>
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex cursor-pointer items-center gap-1.5 text-zinc-400 hover:text-white">
          <input
            type="checkbox"
            checked={loopClip}
            onChange={(e) => onLoopChange(e.target.checked)}
            className="h-3.5 w-3.5 accent-indigo-500"
          />
          Loop clip
        </label>
        <div className="flex items-center gap-1 rounded border border-zinc-800 bg-black px-2 py-0.5">
          <span className="text-[10px] uppercase tracking-wide text-zinc-500">
            Cap sync
          </span>
          <button
            type="button"
            onClick={() =>
              onCaptionOffsetChange(
                Math.max(-0.5, Math.round((captionOffsetSec - 0.05) * 100) / 100),
              )
            }
            className="rounded px-1 font-mono text-[11px] text-zinc-300 hover:text-white"
            title="Delay captions 50ms"
          >
            −
          </button>
          <span className="min-w-[36px] text-center font-mono text-[11px] text-zinc-200">
            {offsetMs >= 0 ? `+${offsetMs}` : offsetMs}ms
          </span>
          <button
            type="button"
            onClick={() =>
              onCaptionOffsetChange(
                Math.min(1, Math.round((captionOffsetSec + 0.05) * 100) / 100),
              )
            }
            className="rounded px-1 font-mono text-[11px] text-zinc-300 hover:text-white"
            title="Advance captions 50ms"
          >
            +
          </button>
        </div>
        <span
          className={`text-[11px] ${
            saveState === "error" ? "text-red-400" : "text-zinc-600"
          }`}
        >
          {saveState === "saving"
            ? "Saving trim…"
            : saveState === "saved"
              ? "Trim saved ✓"
              : saveState === "error"
                ? saveError ?? "Save failed"
                : ""}
        </span>
      </div>
    </div>
  );
}

function Timeline({
  duration,
  current,
  start,
  end,
  disabled,
  onSeek,
  onChangeStart,
  onChangeEnd,
}: {
  duration: number;
  current: number;
  start: number;
  end: number;
  disabled?: boolean;
  onSeek: (s: number) => void;
  onChangeStart: (s: number) => void;
  onChangeEnd: (e: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<null | "start" | "end" | "seek">(null);

  function toSec(clientX: number): number {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return pct * duration;
  }

  useEffect(() => {
    if (!drag) return;
    function onMove(e: MouseEvent) {
      const t = toSec(e.clientX);
      if (drag === "seek") onSeek(t);
      else if (drag === "start") onChangeStart(t);
      else if (drag === "end") onChangeEnd(t);
    }
    function onUp() {
      setDrag(null);
    }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag]);

  const startPct = duration > 0 ? (start / duration) * 100 : 0;
  const endPct = duration > 0 ? (end / duration) * 100 : 0;
  const currentPct = duration > 0 ? (current / duration) * 100 : 0;

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-[10px] font-mono uppercase tracking-wide text-zinc-500">
        <span>0:00</span>
        <span>Source</span>
        <span>{formatTime(duration)}</span>
      </div>
      <div
        ref={trackRef}
        onMouseDown={(e) => {
          if (disabled) return;
          setDrag("seek");
          onSeek(toSec(e.clientX));
        }}
        className="relative h-10 cursor-pointer select-none rounded bg-zinc-900"
      >
        {/* Selected clip band */}
        <div
          className="absolute top-0 h-full rounded bg-indigo-500/25"
          style={{ left: `${startPct}%`, width: `${endPct - startPct}%` }}
        />
        {/* Start handle */}
        <div
          onMouseDown={(e) => {
            if (disabled) return;
            e.stopPropagation();
            setDrag("start");
          }}
          className="absolute top-0 flex h-full w-3 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-l bg-indigo-500"
          style={{ left: `${startPct}%` }}
        >
          <span className="h-4 w-0.5 rounded-full bg-white/80" />
        </div>
        {/* End handle */}
        <div
          onMouseDown={(e) => {
            if (disabled) return;
            e.stopPropagation();
            setDrag("end");
          }}
          className="absolute top-0 flex h-full w-3 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-r bg-indigo-500"
          style={{ left: `${endPct}%` }}
        >
          <span className="h-4 w-0.5 rounded-full bg-white/80" />
        </div>
        {/* Playhead */}
        <div
          className="pointer-events-none absolute top-0 h-full w-[2px] -translate-x-1/2 bg-white"
          style={{ left: `${currentPct}%` }}
        >
          <span className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-white shadow" />
        </div>
      </div>
    </div>
  );
}

function NudgeRow({
  label,
  seconds,
  onCommit,
  disabled,
}: {
  label: string;
  seconds: number;
  onCommit: (next: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2 py-1">
      <div className="flex items-baseline gap-2">
        <span className="text-[10px] uppercase tracking-wide text-zinc-500">
          {label}
        </span>
        <span className="font-mono text-sm text-zinc-200">
          {formatTimeExact(seconds)}
        </span>
      </div>
      <div className="flex flex-wrap gap-1">
        {[-5, -1, 1, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onCommit(seconds + n)}
            disabled={disabled}
            className="rounded border border-zinc-800 px-2 py-0.5 font-mono text-[11px] text-zinc-400 hover:border-zinc-600 hover:text-white disabled:opacity-50"
          >
            {n > 0 ? "+" : ""}
            {n}s
          </button>
        ))}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// YouTube iframe wrapper
// ─────────────────────────────────────────────────────────────────

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement,
        opts: Record<string, unknown>,
      ) => YTPlayer;
      PlayerState: { PLAYING: number; PAUSED: number; ENDED: number };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}
type YTPlayer = {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (s: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  destroy: () => void;
};

function extractYouTubeId(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hostname === "youtu.be") {
      const id = u.pathname.replace(/^\/+/, "").split("/")[0];
      return id || null;
    }
    if (u.hostname.endsWith("youtube.com")) {
      const v = u.searchParams.get("v");
      if (v) return v;
      const parts = u.pathname.split("/").filter(Boolean);
      const embedIdx = parts.indexOf("embed");
      if (embedIdx !== -1 && parts[embedIdx + 1]) return parts[embedIdx + 1];
      const shortsIdx = parts.indexOf("shorts");
      if (shortsIdx !== -1 && parts[shortsIdx + 1]) return parts[shortsIdx + 1];
    }
  } catch {
    /* fall through */
  }
  return null;
}

function YouTubePlayer({
  sourceRef,
  start,
  end,
  loopClip,
  onReady,
  onTime,
  onDuration,
  onPlayingChange,
}: {
  sourceRef: string;
  start: number;
  end: number;
  loopClip: boolean;
  onReady: (handle: {
    seek: (s: number) => void;
    play: () => void;
    pause: () => void;
  }) => void;
  onTime: (s: number) => void;
  onDuration: (s: number) => void;
  onPlayingChange: (playing: boolean) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  const [ready, setReady] = useState(false);
  const videoId = useMemo(() => extractYouTubeId(sourceRef), [sourceRef]);

  useEffect(() => {
    if (!videoId) return;
    if (window.YT?.Player) {
      setReady(true);
      return;
    }
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]',
    );
    if (existing) {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prev?.();
        setReady(true);
      };
      return;
    }
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    document.body.appendChild(s);
    window.onYouTubeIframeAPIReady = () => setReady(true);
  }, [videoId]);

  useEffect(() => {
    if (!ready || !videoId || !containerRef.current) return;
    const el = containerRef.current;
    // Clear anything from a previous mount.
    el.innerHTML = "";
    const inner = document.createElement("div");
    inner.style.width = "100%";
    inner.style.height = "100%";
    el.appendChild(inner);
    const player = new window.YT!.Player(inner, {
      width: "100%",
      height: "100%",
      videoId,
      playerVars: {
        controls: 0,
        modestbranding: 1,
        rel: 0,
        playsinline: 1,
        start: Math.floor(start),
        disablekb: 1,
      },
      events: {
        onReady: () => {
          playerRef.current = player;
          onDuration(player.getDuration());
          onReady({
            seek: (s: number) => player.seekTo(s, true),
            play: () => player.playVideo(),
            pause: () => player.pauseVideo(),
          });
        },
        onStateChange: (e: { data: number }) => {
          const st = window.YT!.PlayerState;
          if (e.data === st.PLAYING) onPlayingChange(true);
          if (e.data === st.PAUSED || e.data === st.ENDED) onPlayingChange(false);
        },
      },
    });
    return () => {
      try {
        player.destroy();
      } catch {
        /* ignore */
      }
      playerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, videoId]);

  // Poll currentTime while the player exists (YT API has no time
  // event; 100ms is enough for a smooth playhead).
  useEffect(() => {
    const id = setInterval(() => {
      const p = playerRef.current;
      if (!p) return;
      try {
        const t = p.getCurrentTime();
        if (Number.isFinite(t)) onTime(t);
      } catch {
        /* ignore */
      }
    }, 100);
    return () => clearInterval(id);
  }, [onTime]);

  if (!videoId) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-zinc-500">
        Couldn&rsquo;t parse a YouTube ID from this URL.
      </div>
    );
  }
  return <div ref={containerRef} className="absolute inset-0 bg-black" />;
}

// ─────────────────────────────────────────────────────────────────
// Native <video> wrapper (upload projects)
// ─────────────────────────────────────────────────────────────────

function NativeVideoPlayer({
  src,
  start,
  end,
  loopClip,
  onReady,
  onTime,
  onDuration,
  onPlayingChange,
}: {
  src: string;
  start: number;
  end: number;
  loopClip: boolean;
  onReady: (handle: {
    seek: (s: number) => void;
    play: () => void;
    pause: () => void;
  }) => void;
  onTime: (s: number) => void;
  onDuration: (s: number) => void;
  onPlayingChange: (playing: boolean) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  // Track the pending play() promise so pause() can await it. Without
  // this, Chrome throws "The play() request was interrupted by a call
  // to pause()" every time the user hits play then pause quickly, or
  // when the loop effect pauses right after a play.
  const pendingPlayRef = useRef<Promise<void> | null>(null);
  // Queue a play() that was requested before metadata loaded.
  const wantPlayRef = useRef(false);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    pendingPlayRef.current = null;
    wantPlayRef.current = false;
    try {
      v.currentTime = start;
    } catch {
      /* currentTime set before metadata — browser will apply on load */
    }

    const safePlay = () => {
      // readyState < 2 (HAVE_CURRENT_DATA) means we don't have a frame
      // yet; calling play() rejects. Queue it for when data arrives.
      if (v.readyState < 2) {
        wantPlayRef.current = true;
        return;
      }
      try {
        const p = v.play();
        if (p && typeof p.then === "function") {
          pendingPlayRef.current = p
            .catch((err: unknown) => {
              // AbortError is normal when paused mid-promise. Swallow
              // it so it doesn't poison the console; log anything else.
              const name = (err as { name?: string } | null)?.name;
              if (name && name !== "AbortError" && name !== "NotAllowedError") {
                console.warn("video play failed:", err);
              }
            })
            .finally(() => {
              pendingPlayRef.current = null;
            });
        }
      } catch {
        /* ignore sync errors */
      }
    };

    const safePause = () => {
      wantPlayRef.current = false;
      const p = pendingPlayRef.current;
      if (p) {
        // Pause only after the play promise settles — this is the
        // only reliable way to avoid the AbortError race.
        p.then(() => {
          try {
            v.pause();
          } catch {
            /* ignore */
          }
        });
      } else {
        try {
          v.pause();
        } catch {
          /* ignore */
        }
      }
    };

    onReady({
      seek: (s: number) => {
        try {
          v.currentTime = s;
        } catch {
          /* ignore */
        }
      },
      play: safePlay,
      pause: safePause,
    });

    const onLoaded = () => {
      onDuration(v.duration || 0);
      // Deferred play: user clicked Play before the video had a frame.
      if (wantPlayRef.current) {
        wantPlayRef.current = false;
        safePlay();
      }
    };
    const onCanPlay = () => {
      if (wantPlayRef.current) {
        wantPlayRef.current = false;
        safePlay();
      }
    };
    const onT = () => onTime(v.currentTime);
    const onP = () => onPlayingChange(true);
    const onPa = () => onPlayingChange(false);
    v.addEventListener("loadedmetadata", onLoaded);
    v.addEventListener("canplay", onCanPlay);
    v.addEventListener("timeupdate", onT);
    v.addEventListener("play", onP);
    v.addEventListener("pause", onPa);
    v.addEventListener("ended", onPa);
    return () => {
      v.removeEventListener("loadedmetadata", onLoaded);
      v.removeEventListener("canplay", onCanPlay);
      v.removeEventListener("timeupdate", onT);
      v.removeEventListener("play", onP);
      v.removeEventListener("pause", onPa);
      v.removeEventListener("ended", onPa);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  if (!src) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-zinc-500">
        No source URL.
      </div>
    );
  }
  return (
    <video
      ref={videoRef}
      src={src}
      preload="metadata"
      playsInline
      className="absolute inset-0 h-full w-full bg-black object-contain"
    />
  );
}

// ─────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────

function aspectToRatio(aspect: string): number {
  switch (aspect) {
    case "9:16":
      return 9 / 16;
    case "16:9":
      return 16 / 9;
    case "1:1":
      return 1;
    case "4:5":
      return 4 / 5;
    default:
      return 9 / 16;
  }
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function formatTimeExact(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const frac = Math.round((seconds - Math.floor(seconds)) * 10);
  return `${m}:${s.toString().padStart(2, "0")}${frac > 0 ? `.${frac}` : ""}`;
}

function formatDurationLong(seconds: number): string {
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds - m * 60);
  return s === 0 ? `${m}m` : `${m}m ${s}s`;
}
