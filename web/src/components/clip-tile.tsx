"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { markClipDownloaded } from "@/app/actions/projects";
import { PencilMark } from "@/components/mono/pencil-mark";
import { ratioOf } from "@/lib/aspect";

export type ClipTileData = {
  id: string;
  projectId: string;
  title: string;
  episode: string | null;
  duration: number;
  aspect: string | null;
  status: "ready" | "downloaded" | "posted" | "rendering" | "failed";
  videoUrl: string | null;
  caption: string | null;
};

const STATUS: Record<ClipTileData["status"], { label: string; cls: string } | null> = {
  ready: null,
  downloaded: { label: "■ Downloaded", cls: "bg-black/75 text-ce-ink" },
  posted: { label: "→ In Typefully", cls: "bg-black/75 text-ce-ink" },
  rendering: { label: "◐ Rendering…", cls: "bg-black/75 text-ce-ink" },
  failed: { label: "✕ Render failed", cls: "bg-black/75 text-ce-ink" },
};

/**
 * One rendered clip, shown as itself in its real shape. Hover plays a
 * muted preview; click opens it in the editor. Actions stay quiet so
 * the clips, not the buttons, carry the page.
 */
export function ClipTile({
  clip,
  onOpen,
  fresh,
}: {
  clip: ClipTileData;
  /** Open in place (project page) instead of navigating. */
  onOpen?: () => void;
  /** Just finished rendering while you watched: say so. */
  fresh?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [copied, setCopied] = useState(false);
  // Fade the first frame in; covers videos that loaded before hydration.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if ((videoRef.current?.readyState ?? 0) >= 2) setReady(true);
  }, []);
  const [dl, setDl] = useState<"idle" | "busy" | "done">(clip.status === "downloaded" ? "done" : "idle");
  const href = `/project/${clip.projectId}?clip=${clip.id}`;
  const st = fresh ? { label: "● Just finished", cls: "bg-ce-ink text-ce-bg" } : STATUS[clip.status];
  const openHere = onOpen
    ? (e: React.MouseEvent) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        onOpen();
      }
    : undefined;

  function preview(play: boolean) {
    const v = videoRef.current;
    if (!v) return;
    if (play) {
      v.muted = true;
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  }

  async function download() {
    if (!clip.videoUrl) return;
    setDl("busy");
    try {
      const blob = await (await fetch(clip.videoUrl)).blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${clip.title.replace(/[^a-z0-9]+/gi, "_").replace(/^_+|_+$/g, "")}.mp4`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setDl("done");
      markClipDownloaded(clip.id).catch(() => {});
    } catch {
      setDl("idle");
    }
  }

  return (
    <div className={`group relative flex min-w-0 flex-col gap-2 ${fresh ? "ce-arrive" : ""}`}>
      {fresh ? (
        // Just turned Ready while you watched: colour, then the mark.
        <PencilMark className="pointer-events-none absolute -inset-3 z-10 h-[calc(100%+24px)] w-[calc(100%+24px)] text-ce-ink" />
      ) : null}
      <Link
        href={href}
        onClick={openHere}
        onMouseEnter={() => preview(true)}
        onMouseLeave={() => preview(false)}
        onFocus={() => preview(true)}
        onBlur={() => preview(false)}
        style={{ aspectRatio: ratioOf(clip.aspect) }}
        className={`relative block w-full overflow-hidden rounded-[10px] bg-ce-surface-2 outline-none transition ${fresh ? "ring-2 ring-ce-rule-strong" : "ring-1 ring-white/5"} group-hover:ring-white/20 focus-visible:ring-2 focus-visible:ring-ce-ink`}
        aria-label={`Open ${clip.title}`}
      >
        {clip.videoUrl ? (
          <video
            ref={videoRef}
            src={`${clip.videoUrl}#t=0.5`}
            preload="metadata"
            onLoadedData={() => setReady(true)}
            muted
            playsInline
            loop
            className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-[160ms] ease-out ${ready ? "opacity-100" : "opacity-0"}`}
          />
        ) : (
          <div className="flex h-full items-center justify-center px-4 text-center text-xs text-ce-ink-3">
            {clip.status === "rendering" ? "Rendering…" : "No video yet"}
          </div>
        )}
        {st ? (
          <span className={`ce-meta absolute left-2 top-2 rounded-[2px] px-1.5 py-0.5 ${st.cls}`}>
            {st.label}
          </span>
        ) : null}
        <span className="absolute bottom-2 left-2 rounded-[2px] bg-black/70 px-1.5 py-0.5 font-mono text-[11px] text-ce-ink">
          {clock(clip.duration)}
        </span>
      </Link>
      <div className="flex min-w-0 items-start gap-2">
        <div className="min-w-0 flex-1">
          <Link
            href={href}
            onClick={openHere}
            className="line-clamp-2 text-[13px] font-medium leading-snug text-ce-ink outline-none hover:text-white focus-visible:underline"
          >
            {clip.title}
          </Link>
          {clip.episode ? <div className="mt-0.5 truncate text-xs text-ce-ink-3">{clip.episode}</div> : null}
        </div>
        {clip.videoUrl ? (
          <div className="flex flex-shrink-0 items-center gap-0.5 opacity-60 transition group-hover:opacity-100 focus-within:opacity-100">
            <IconButton
              label={dl === "done" ? "Downloaded" : "Download MP4"}
              onClick={download}
              disabled={dl === "busy"}
              active={dl === "done"}
            >
              {dl === "done" ? <path d="M5 12.5 9.5 17 19 7.5" /> : <path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14" />}
            </IconButton>
            {clip.caption ? (
              <IconButton
                label={copied ? "Caption copied" : "Copy caption"}
                active={copied}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(clip.caption!);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  } catch {
                    /* clipboard blocked */
                  }
                }}
              >
                {copied ? (
                  <path d="M5 12.5 9.5 17 19 7.5" />
                ) : (
                  <>
                    <rect x="8" y="8" width="12" height="12" rx="2" />
                    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
                  </>
                )}
              </IconButton>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  active,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={`flex h-8 w-8 items-center justify-center rounded-md outline-none transition hover:bg-ce-surface-3 focus-visible:ring-2 focus-visible:ring-ce-ink disabled:opacity-50 ${
        active ? "text-ce-ink" : "text-ce-ink-2 hover:text-white"
      }`}
    >
      <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {children}
      </svg>
    </button>
  );
}

function clock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}
