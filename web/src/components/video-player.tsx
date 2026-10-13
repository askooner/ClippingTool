"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Minimal custom video player. No third-party lib. Consistent
 * across browsers, hides the "download" and PIP controls that
 * come with the native chrome (we have our own Download button).
 *
 * Controls: play/pause, scrub, current time, mute, fullscreen.
 * Space toggles play/pause when the player has focus.
 */
export function VideoPlayer({ src }: { src: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [duration, setDuration] = useState(0);
  const [current, setCurrent] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [showControls, setShowControls] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onTime = () => setCurrent(v.currentTime);
    const onDur = () => setDuration(v.duration || 0);
    const onProg = () => {
      if (v.buffered.length && v.duration) {
        setBuffered(v.buffered.end(v.buffered.length - 1) / v.duration);
      }
    };
    const onVol = () => setMuted(v.muted);
    v.addEventListener("play", onPlay);
    v.addEventListener("pause", onPause);
    v.addEventListener("timeupdate", onTime);
    v.addEventListener("loadedmetadata", onDur);
    v.addEventListener("durationchange", onDur);
    v.addEventListener("progress", onProg);
    v.addEventListener("volumechange", onVol);
    return () => {
      v.removeEventListener("play", onPlay);
      v.removeEventListener("pause", onPause);
      v.removeEventListener("timeupdate", onTime);
      v.removeEventListener("loadedmetadata", onDur);
      v.removeEventListener("durationchange", onDur);
      v.removeEventListener("progress", onProg);
      v.removeEventListener("volumechange", onVol);
    };
  }, [src]);

  // Track pending play() so pause() awaits it. Prevents Chrome's
  // "The play() request was interrupted by a call to pause()" error
  // when the user mashes space / click-click.
  const pendingPlayRef = useRef<Promise<void> | null>(null);
  function toggle() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      try {
        const p = v.play();
        if (p && typeof p.then === "function") {
          pendingPlayRef.current = p
            .catch((err: unknown) => {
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
        /* ignore */
      }
    } else {
      const pending = pendingPlayRef.current;
      if (pending) {
        pending.then(() => {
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
    }
  }

  function seek(pctFromLeft: number) {
    const v = videoRef.current;
    if (!v || !v.duration) return;
    v.currentTime = Math.max(0, Math.min(v.duration, v.duration * pctFromLeft));
  }

  function nudgeControls() {
    setShowControls(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    if (playing) {
      hideTimer.current = setTimeout(() => setShowControls(false), 2200);
    }
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === " " || e.key === "k") {
      e.preventDefault();
      toggle();
    } else if (e.key === "m") {
      const v = videoRef.current;
      if (v) v.muted = !v.muted;
    } else if (e.key === "f") {
      toggleFullscreen();
    } else if (e.key === "ArrowLeft") {
      const v = videoRef.current;
      if (v) v.currentTime = Math.max(0, v.currentTime - 5);
    } else if (e.key === "ArrowRight") {
      const v = videoRef.current;
      if (v) v.currentTime = Math.min(v.duration || 0, v.currentTime + 5);
    }
  }

  function toggleFullscreen() {
    const el = wrapRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      el.requestFullscreen();
    }
  }

  const pct = duration > 0 ? current / duration : 0;

  return (
    <div
      ref={wrapRef}
      tabIndex={0}
      onKeyDown={onKey}
      onMouseMove={nudgeControls}
      onMouseLeave={() => {
        if (playing) setShowControls(false);
      }}
      className="group relative overflow-hidden rounded-lg border border-zinc-800 bg-black focus:outline-none"
    >
      <video
        ref={videoRef}
        src={src}
        playsInline
        preload="metadata"
        onClick={toggle}
        disablePictureInPicture
        controlsList="nodownload noremoteplayback noplaybackrate"
        className="block h-auto w-full max-h-[560px] cursor-pointer object-contain"
      />

      {/* Big center play button when paused */}
      {!playing ? (
        <button
          type="button"
          aria-label="Play"
          onClick={toggle}
          className="absolute inset-0 flex items-center justify-center bg-black/20 transition hover:bg-black/30"
        >
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white/90 text-black shadow-xl backdrop-blur">
            <svg viewBox="0 0 24 24" className="h-7 w-7" fill="currentColor">
              <path d="M8 5v14l11-7z" />
            </svg>
          </span>
        </button>
      ) : null}

      {/* Bottom control strip */}
      <div
        className={`pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-3 transition-opacity duration-200 ${
          showControls ? "opacity-100" : "opacity-0"
        }`}
      >
        <div className="pointer-events-auto">
          <Scrubber
            pct={pct}
            buffered={buffered}
            onSeek={seek}
          />
          <div className="mt-2 flex items-center justify-between text-xs text-white/90">
            <div className="flex items-center gap-2">
              <IconButton onClick={toggle} label={playing ? "Pause" : "Play"}>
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
              </IconButton>
              <IconButton
                onClick={() => {
                  const v = videoRef.current;
                  if (v) v.muted = !v.muted;
                }}
                label={muted ? "Unmute" : "Mute"}
              >
                {muted ? (
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5 6 9H3v6h3l5 4V5zM19 9l-6 6M13 9l6 6" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 5 6 9H3v6h3l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M18 6a8 8 0 0 1 0 12" />
                  </svg>
                )}
              </IconButton>
              <span className="font-mono text-[11px] tabular-nums text-white/70">
                {formatTime(current)} / {formatTime(duration)}
              </span>
            </div>
            <IconButton onClick={toggleFullscreen} label="Fullscreen">
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
              </svg>
            </IconButton>
          </div>
        </div>
      </div>
    </div>
  );
}

function Scrubber({
  pct,
  buffered,
  onSeek,
}: {
  pct: number;
  buffered: number;
  onSeek: (pct: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  function pctFromEvent(clientX: number): number {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  }

  useEffect(() => {
    if (!dragging) return;
    function onMove(e: MouseEvent) {
      onSeek(pctFromEvent(e.clientX));
    }
    function onUp() {
      setDragging(false);
    }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [dragging, onSeek]);

  return (
    <div
      ref={trackRef}
      onMouseDown={(e) => {
        setDragging(true);
        onSeek(pctFromEvent(e.clientX));
      }}
      className="group/scrub relative h-1.5 w-full cursor-pointer rounded-full bg-white/15"
    >
      <div
        className="absolute inset-y-0 left-0 rounded-full bg-white/25"
        style={{ width: `${buffered * 100}%` }}
      />
      <div
        className="absolute inset-y-0 left-0 rounded-full bg-indigo-500"
        style={{ width: `${pct * 100}%` }}
      />
      <div
        className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow transition-all ${
          dragging ? "h-3.5 w-3.5" : "h-2.5 w-2.5 group-hover/scrub:h-3.5 group-hover/scrub:w-3.5"
        }`}
        style={{ left: `${pct * 100}%` }}
      />
    </div>
  );
}

function IconButton({
  onClick,
  label,
  children,
}: {
  onClick: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="flex h-8 w-8 items-center justify-center rounded-full text-white/90 transition hover:bg-white/10"
    >
      {children}
    </button>
  );
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}
