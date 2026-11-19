"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { createProject } from "@/app/actions/projects";
import { ClipLengthPicker } from "@/components/clip-length-picker";
import type { ClipLengthPref } from "@/lib/clip-limits";
import { createClient } from "@/lib/supabase/client";

type Mode = "url" | "upload";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB
const ALLOWED_EXT = ["mp4", "mov", "m4v", "mp3", "wav", "m4a"];

export function NewProjectForm() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("url");
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [speakers, setSpeakers] = useState("");
  const [clipLength, setClipLength] = useState<ClipLengthPref>("any");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [showDetails, setShowDetails] = useState(false);

  const [urlPreview, setUrlPreview] = useState<{
    title: string;
    thumbnail: string;
    author?: string;
  } | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);

  // Debounce URL preview lookup — only fetch when the URL stops
  // changing for 400ms and looks like a URL.
  useEffect(() => {
    if (mode !== "url") return;
    setUrlPreview(null);
    const clean = url.trim();
    if (!clean) return;
    if (!/^https?:\/\//.test(clean)) return;
    const isYT = /(?:youtube\.com|youtu\.be)/i.test(clean);
    const isVimeo = /vimeo\.com/i.test(clean);
    if (!isYT && !isVimeo) return;

    const t = setTimeout(async () => {
      try {
        const endpoint = isYT
          ? `https://www.youtube.com/oembed?url=${encodeURIComponent(clean)}&format=json`
          : `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(clean)}`;
        const res = await fetch(endpoint);
        if (!res.ok) return;
        const data = await res.json();
        setUrlPreview({
          title: data.title ?? "",
          thumbnail: data.thumbnail_url ?? "",
          author: data.author_name,
        });
      } catch {
        /* silent */
      }
    }, 400);
    return () => clearTimeout(t);
  }, [url, mode]);

  // File preview: extract a frame the moment the user picks a
  // video, so they see a real thumbnail before uploading.
  useEffect(() => {
    setFilePreview(null);
    if (!file) return;
    if (!(file.type || "").startsWith("video/")) return;
    let cancelled = false;
    extractPosterFrame(file).then((url) => {
      if (!cancelled) setFilePreview(url);
    });
    return () => {
      cancelled = true;
    };
  }, [file]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (mode === "url") {
      if (!url.trim()) return setError("Paste a URL.");
      setBusy(true);
      const result = await createProject({
        kind: "youtube_url",
        url,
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

    if (!file) return setError("Pick a file.");
    if (file.size > MAX_UPLOAD_BYTES) return setError("File too large. 5 GB max.");
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!ALLOWED_EXT.includes(ext)) {
      return setError(`Unsupported file type. Use one of: ${ALLOWED_EXT.join(", ")}`);
    }

    setBusy(true);
    setProgress(0);

    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setError("Not authenticated. Refresh and log in again.");
      setBusy(false);
      return;
    }

    const projectId = crypto.randomUUID();
    const path = `${user.id}/${projectId}/source.${ext}`;

    // We may already have extracted a poster for the preview —
    // reuse it. Otherwise, re-extract just before upload.
    let thumbnailDataUrl: string | undefined = filePreview ?? undefined;
    if (!thumbnailDataUrl && (file.type || "").startsWith("video/")) {
      thumbnailDataUrl = (await extractPosterFrame(file)) ?? undefined;
    }

    const { error: uploadErr } = await supabase.storage
      .from("uploads")
      .upload(path, file, {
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
      thumbnailDataUrl,
      clipLength,
    });
    if (!result.ok) {
      setError(result.error);
      setBusy(false);
      return;
    }
    router.push(`/project/${result.projectId}`);
  }

  const hasSource = mode === "url" ? !!url.trim() : !!file;

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6">
      {/* Mode toggle */}
      <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-1">
        <SegButton active={mode === "url"} onClick={() => setMode("url")}>
          Paste URL
        </SegButton>
        <SegButton active={mode === "upload"} onClick={() => setMode("upload")}>
          Upload file
        </SegButton>
      </div>

      {/* Source input */}
      <div>
        <div hidden={mode !== "url"}>
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://youtube.com/watch?v=…"
            className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-4 py-3 text-base text-white placeholder:text-zinc-600 focus:border-indigo-400 focus:outline-none"
            disabled={busy || mode !== "url"}
            autoFocus
          />
          <p className="mt-2 text-xs text-zinc-500">
            YouTube, Vimeo, or any direct video URL.
          </p>
        </div>

        <div hidden={mode !== "upload"}>
          <label
            className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-8 text-center transition ${
              file
                ? "border-zinc-700 bg-zinc-950"
                : "border-zinc-800 bg-zinc-950 hover:border-zinc-600"
            }`}
          >
            <input
              type="file"
              accept="video/*,audio/*"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="hidden"
              disabled={busy || mode !== "upload"}
            />
            {file ? (
              <div className="flex flex-col items-center gap-1">
                <span className="text-sm font-medium text-white">
                  {file.name}
                </span>
                <span className="text-xs text-zinc-500">
                  {(file.size / (1024 * 1024)).toFixed(1)} MB · click to change
                </span>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-1">
                <span className="text-sm font-medium text-zinc-300">
                  Click to pick a video file
                </span>
                <span className="text-xs text-zinc-500">
                  MP4, MOV, MP3 — up to 5 GB
                </span>
              </div>
            )}
          </label>
          {progress !== null ? (
            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
              <div
                className="h-full bg-indigo-500 transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
          ) : null}
        </div>
      </div>

      {/* Live preview when we have something to preview */}
      {mode === "url" && urlPreview ? (
        <SourcePreview
          thumbnail={urlPreview.thumbnail}
          title={urlPreview.title}
          subtitle={urlPreview.author}
        />
      ) : null}
      {mode === "upload" && filePreview && file ? (
        <SourcePreview
          thumbnail={filePreview}
          title={file.name.replace(/\.[^.]+$/, "")}
          subtitle={`${(file.size / (1024 * 1024)).toFixed(1)} MB`}
        />
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs font-medium text-zinc-400">Clip length</span>
        <ClipLengthPicker value={clipLength} onChange={setClipLength} disabled={busy} />
        <span className="text-[11px] text-zinc-600">
          A preference — clips are never cut mid-thought to fit.
        </span>
      </div>

      {/* Optional details, collapsed by default */}
      <div>
        <button
          type="button"
          onClick={() => setShowDetails((prev) => !prev)}
          className="flex items-center gap-1 text-xs font-medium text-zinc-400 hover:text-white"
        >
          <span
            className={`inline-block transition ${
              showDetails ? "rotate-90" : ""
            }`}
          >
            ›
          </span>
          {showDetails ? "Hide details" : "Add title & speakers (optional)"}
        </button>
        {showDetails ? (
          <div className="mt-3 flex flex-col gap-4 rounded-lg border border-zinc-800 bg-zinc-950 p-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                Episode title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Leave blank — we'll pick one from the source"
                className="w-full rounded-md border border-zinc-800 bg-black px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-indigo-400 focus:outline-none"
                disabled={busy}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                Who&rsquo;s in the video?
              </label>
              <textarea
                value={speakers}
                onChange={(e) => setSpeakers(e.target.value)}
                placeholder="Guest name, host, role — improves caption fidelity"
                rows={2}
                className="w-full rounded-md border border-zinc-800 bg-black px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-indigo-400 focus:outline-none"
                disabled={busy}
              />
            </div>
          </div>
        ) : null}
      </div>

      {error ? (
        <p className="rounded-md border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-300">
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={busy || !hasSource}
        className="rounded-md bg-indigo-500 px-4 py-3 text-base font-medium text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy
          ? mode === "upload" && progress !== null && progress < 100
            ? "Uploading…"
            : "Creating…"
          : "Find clips →"}
      </button>
    </form>
  );
}

function SourcePreview({
  thumbnail,
  title,
  subtitle,
}: {
  thumbnail: string;
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-950 p-3">
      <div className="aspect-video h-16 flex-shrink-0 overflow-hidden rounded-md bg-black">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={thumbnail}
          alt=""
          className="h-full w-full object-cover"
          loading="lazy"
        />
      </div>
      <div className="min-w-0">
        <div className="truncate text-sm font-medium text-white">{title}</div>
        {subtitle ? (
          <div className="truncate text-xs text-zinc-500">{subtitle}</div>
        ) : null}
      </div>
    </div>
  );
}

function SegButton({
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
      className={`rounded-md px-4 py-1.5 text-sm font-medium transition ${
        active
          ? "bg-indigo-500 text-white shadow"
          : "text-zinc-400 hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}

/**
 * Extract a poster frame from a video File in the browser and
 * return it as a compressed JPEG data URL (~20-40 KB). Uses a
 * hidden <video> + <canvas>. Returns null if extraction fails —
 * the caller just skips the thumbnail in that case.
 */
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
      const target = Math.min(Math.max(video.duration * 0.1, 1), 30);
      video.currentTime = target;
    });

    video.addEventListener("seeked", () => {
      try {
        const targetW = 640;
        const ratio = video.videoHeight / video.videoWidth || 9 / 16;
        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = Math.round(targetW * ratio);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          clearTimeout(timer);
          cleanup();
          resolve(null);
          return;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const url = canvas.toDataURL("image/jpeg", 0.75);
        clearTimeout(timer);
        cleanup();
        resolve(url);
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
