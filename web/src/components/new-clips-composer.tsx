"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { createProject } from "@/app/actions/projects";
import { ClipLengthPicker } from "@/components/clip-length-picker";
import type { ClipLengthPref } from "@/lib/clip-limits";
import { createClient } from "@/lib/supabase/client";
import { btn } from "@/lib/ui";
import { FadeImg } from "@/components/mono/fade-img";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB
const ALLOWED_EXT = ["mp4", "mov", "m4v", "mp3", "wav", "m4a"];

type Preview = { title: string; thumbnail: string | null; author?: string };

/**
 * The one input that matters. Paste a link (or drop a file), see the
 * video card immediately, confirm, then Find clips.
 */
export function NewClipsComposer({
  defaultClipLength = "any",
}: {
  defaultClipLength?: ClipLengthPref;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [looking, setLooking] = useState(false);
  const [clipLength, setClipLength] = useState<ClipLengthPref>(defaultClipLength);
  const [showDetails, setShowDetails] = useState(false);
  const [title, setTitle] = useState("");
  const [speakers, setSpeakers] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  // Focus the input when arriving via "New clips".
  useEffect(() => {
    if (window.location.hash === "#new") inputRef.current?.focus();
    const onHash = () => {
      if (window.location.hash === "#new") inputRef.current?.focus();
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // URL → video card (oEmbed, no cost). Debounced.
  useEffect(() => {
    if (file) return;
    setPreview(null);
    const clean = url.trim();
    if (!/^https?:\/\//.test(clean)) return;
    const isYT = /(?:youtube\.com|youtu\.be)/i.test(clean);
    const isVimeo = /vimeo\.com/i.test(clean);
    if (!isYT && !isVimeo) {
      setPreview({ title: clean, thumbnail: null, author: "Direct video link" });
      return;
    }
    setLooking(true);
    const t = setTimeout(async () => {
      try {
        const endpoint = isYT
          ? `https://www.youtube.com/oembed?url=${encodeURIComponent(clean)}&format=json`
          : `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(clean)}`;
        const res = await fetch(endpoint);
        if (res.ok) {
          const data = await res.json();
          setPreview({
            title: data.title ?? clean,
            thumbnail: data.thumbnail_url ?? null,
            author: data.author_name,
          });
        } else {
          setPreview({ title: clean, thumbnail: null, author: "Couldn't load details — you can still continue" });
        }
      } catch {
        setPreview({ title: clean, thumbnail: null });
      } finally {
        setLooking(false);
      }
    }, 350);
    return () => {
      clearTimeout(t);
      setLooking(false);
    };
  }, [url, file]);

  // File → poster frame for the card.
  useEffect(() => {
    if (!file) return;
    setPreview({
      title: file.name.replace(/\.[^.]+$/, ""),
      thumbnail: null,
      author: `${(file.size / (1024 * 1024)).toFixed(1)} MB · uploaded file`,
    });
    if (!(file.type || "").startsWith("video/")) return;
    let cancelled = false;
    extractPosterFrame(file).then((thumb) => {
      if (!cancelled && thumb) setPreview((p) => (p ? { ...p, thumbnail: thumb } : p));
    });
    return () => {
      cancelled = true;
    };
  }, [file]);

  function pickFile(f: File | null) {
    setError(null);
    if (!f) return;
    const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
    if (!ALLOWED_EXT.includes(ext)) {
      setError(`That file type isn't supported. Use ${ALLOWED_EXT.join(", ")}.`);
      return;
    }
    if (f.size > MAX_UPLOAD_BYTES) {
      setError("That file is over 5 GB. Trim it or upload a shorter version.");
      return;
    }
    setUrl("");
    setFile(f);
  }

  async function onPaste() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setFile(null);
        setUrl(text.trim());
      }
    } catch {
      inputRef.current?.focus();
    }
  }

  function clear() {
    setUrl("");
    setFile(null);
    setPreview(null);
    setError(null);
    setProgress(null);
    inputRef.current?.focus();
  }

  async function start() {
    setError(null);
    if (!file) {
      if (!url.trim()) {
        setError("Paste a YouTube link or drop a video file first.");
        return;
      }
      setBusy(true);
      const result = await createProject({
        kind: "youtube_url",
        url: url.trim(),
        title: title || undefined,
        speakers: speakers || undefined,
        clipLength,
      });
      if (!result.ok) {
        setError(result.error);
        setBusy(false);
        return;
      }
      router.push(`/project/${result.projectId}`);
      return;
    }

    setBusy(true);
    setProgress(0);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setError("You've been signed out. Refresh and sign in again.");
      setBusy(false);
      return;
    }
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "mp4";
    const projectId = crypto.randomUUID();
    const path = `${user.id}/${projectId}/source.${ext}`;
    const thumb = preview?.thumbnail?.startsWith("data:") ? preview.thumbnail : undefined;
    const { error: uploadErr } = await supabase.storage.from("uploads").upload(path, file, {
      cacheControl: "3600",
      upsert: false,
      contentType: file.type || undefined,
    });
    if (uploadErr) {
      setError(`Upload failed: ${uploadErr.message}`);
      setBusy(false);
      setProgress(null);
      return;
    }
    setProgress(100);
    const result = await createProject({
      kind: "upload",
      projectId,
      title: title || undefined,
      sourceName: file.name,
      sourceExt: ext,
      speakers: speakers || undefined,
      thumbnailDataUrl: thumb,
      clipLength,
    });
    if (!result.ok) {
      setError(result.error);
      setBusy(false);
      return;
    }
    router.push(`/project/${result.projectId}`);
  }

  const hasSource = !!file || !!url.trim();

  return (
    <section id="new" className="scroll-mt-24">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          start();
        }}
        className="flex flex-col gap-3 rounded-[10px] border border-ce-rule bg-ce-surface p-4 sm:p-5"
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <label className="group relative flex h-13 min-w-0 flex-1 items-center gap-3 rounded-[10px] border border-ce-rule-strong bg-ce-surface px-4 transition focus-within:border-ce-ink">
            <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5 flex-shrink-0 text-ce-ink-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
              <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
            </svg>
            <span className="sr-only">YouTube link</span>
            <input
              ref={inputRef}
              id="new-clips-url"
              type="url"
              inputMode="url"
              value={file ? "" : url}
              onChange={(e) => {
                setFile(null);
                setUrl(e.target.value);
              }}
              placeholder={file ? file.name : "Paste a YouTube link"}
              disabled={busy}
              className="h-full min-w-0 flex-1 bg-transparent text-base text-white placeholder:text-ce-ink-3 focus:outline-none"
            />
            {hasSource ? (
              <button type="button" onClick={clear} disabled={busy} className={btn.ghostS}>
                Clear
              </button>
            ) : (
              <button type="button" onClick={onPaste} className={btn.ghostS}>
                Paste
              </button>
            )}
          </label>
          <button type="submit" disabled={busy || !hasSource} className={btn.primaryL}>
            {busy ? (progress !== null && progress < 100 ? "Uploading…" : "Starting…") : "Find clips"}
          </button>
        </div>

        {!preview ? (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              pickFile(e.dataTransfer.files?.[0] ?? null);
            }}
            className={`rounded-[10px] border border-dashed px-4 py-4 text-sm transition ${
              dragOver
                ? "border-ce-ink bg-ce-surface-2 text-ce-ink"
                : "border-ce-rule text-ce-ink-3 hover:border-ce-rule-strong hover:text-ce-ink-2"
            }`}
          >
            or drop a video file here · MP4, MOV, MP3 up to 5 GB
          </button>
        ) : null}
        <input
          ref={fileRef}
          type="file"
          accept="video/*,audio/*"
          className="hidden"
          onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
        />

        {preview ? (
          <div className="rounded-[10px] border border-ce-rule bg-ce-surface p-4 sm:p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <div className="relative aspect-video w-full flex-shrink-0 overflow-hidden rounded-[10px] bg-ce-surface-2 sm:w-60">
                {preview.thumbnail ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <FadeImg src={preview.thumbnail} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-ce-ink-3">
                    {looking ? "Loading…" : file ? "Video file" : "No preview"}
                  </div>
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-3">
                <div className="min-w-0">
                  {preview.author ? (
                    <div className="truncate text-[13px] text-ce-ink-2">{preview.author}</div>
                  ) : null}
                  <div className="mt-0.5 line-clamp-2 text-[17px] font-semibold leading-snug text-white">
                    {looking ? "Looking up the video…" : preview.title}
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-medium text-ce-ink-2">Clip length</span>
                  <ClipLengthPicker value={clipLength} onChange={setClipLength} disabled={busy} />
                </div>
                <button
                  type="button"
                  onClick={() => setShowDetails((v) => !v)}
                  className="self-start text-[13px] text-ce-ink-2 hover:text-white"
                  aria-expanded={showDetails}
                >
                  {showDetails ? "− Hide details" : "+ Add speakers or a title (optional)"}
                </button>
                {showDetails ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="flex flex-col gap-1.5 text-[13px] text-ce-ink-2">
                      Who&rsquo;s in the video
                      <input
                        id="new-clips-speakers"
                        value={speakers}
                        onChange={(e) => setSpeakers(e.target.value)}
                        placeholder="e.g. Palmer Luckey (guest), host"
                        disabled={busy}
                        className="h-10 rounded-md border border-ce-rule bg-black px-3 text-sm text-white placeholder:text-ce-ink-3 focus:border-ce-ink focus:outline-none"
                      />
                    </label>
                    <label className="flex flex-col gap-1.5 text-[13px] text-ce-ink-2">
                      Episode title
                      <input
                        id="new-clips-title"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="We'll use the video's title"
                        disabled={busy}
                        className="h-10 rounded-md border border-ce-rule bg-black px-3 text-sm text-white placeholder:text-ce-ink-3 focus:border-ce-ink focus:outline-none"
                      />
                    </label>
                  </div>
                ) : null}
                <p className="text-[13px] text-ce-ink-3">
                  An hour-long episode usually takes 6–10 minutes. You can leave this page while it runs.
                </p>
              </div>
            </div>
            {progress !== null ? (
              <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-ce-surface-2">
                <div className="h-full bg-ce-ink transition-all" style={{ width: `${progress}%` }} />
              </div>
            ) : null}
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="ce-error rounded-md border border-ce-rule-strong bg-ce-surface-2 px-3 py-2 text-sm text-ce-ink">
            {error}
          </p>
        ) : null}
      </form>
    </section>
  );
}

/** Poster frame from a local video file, as a small JPEG data URL. */
async function extractPosterFrame(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    const objUrl = URL.createObjectURL(file);
    video.src = objUrl;
    const cleanup = () => {
      URL.revokeObjectURL(objUrl);
      video.remove();
    };
    const timer = setTimeout(() => {
      cleanup();
      resolve(null);
    }, 10_000);
    video.addEventListener("loadedmetadata", () => {
      video.currentTime = Math.min(Math.max(video.duration * 0.1, 1), 30);
    });
    video.addEventListener("seeked", () => {
      try {
        const w = 640;
        const ratio = video.videoHeight / video.videoWidth || 9 / 16;
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = Math.round(w * ratio);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("no ctx");
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const out = canvas.toDataURL("image/jpeg", 0.75);
        clearTimeout(timer);
        cleanup();
        resolve(out);
      } catch {
        clearTimeout(timer);
        cleanup();
        resolve(null);
      }
    });
    video.addEventListener("error", () => {
      clearTimeout(timer);
      cleanup();
      resolve(null);
    });
  });
}
