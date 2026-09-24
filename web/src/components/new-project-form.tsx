"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { createProject } from "@/app/actions/projects";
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
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);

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

    // Grab a poster frame from the file before uploading — cheap,
    // client-side, and gives the dashboard a real thumbnail as soon
    // as the project is created. Video-only; failures are silent.
    let thumbnailDataUrl: string | undefined;
    if ((file.type || "").startsWith("video/")) {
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
    });
    if (!result.ok) {
      setError(result.error);
      setBusy(false);
      return;
    }
    router.push(`/project/${result.projectId}`);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6">
      <div className="flex gap-2 rounded-lg border border-zinc-800 bg-zinc-950 p-1">
        <ModeButton active={mode === "url"} onClick={() => setMode("url")}>
          Paste URL
        </ModeButton>
        <ModeButton active={mode === "upload"} onClick={() => setMode("upload")}>
          Upload file
        </ModeButton>
      </div>

      <div>
        <label className="mb-1.5 block text-sm font-medium text-zinc-300">
          Episode title <span className="text-zinc-500">(optional)</span>
        </label>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Adam Foroughi × David Senra"
          className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-white placeholder:text-zinc-500 focus:border-indigo-400 focus:outline-none"
          disabled={busy}
        />
      </div>

      <div>
        <label className="mb-1.5 block text-sm font-medium text-zinc-300">
          Who's in the video?{" "}
          <span className="text-zinc-500">(optional, improves captions)</span>
        </label>
        <textarea
          value={speakers}
          onChange={(e) => setSpeakers(e.target.value)}
          placeholder="e.g. Adam Foroughi (Founder/CEO, AppLovin) and David Senra (host, Founders podcast)"
          rows={2}
          className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-white placeholder:text-zinc-500 focus:border-indigo-400 focus:outline-none"
          disabled={busy}
        />
      </div>

      {/*
        Always render both inputs; hide the inactive one with `hidden`.
        React reconciles each input to itself across renders, so neither
        goes from controlled to uncontrolled when the mode switches.
      */}
      <div hidden={mode !== "url"}>
        <label className="mb-1.5 block text-sm font-medium text-zinc-300">
          Video URL
        </label>
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://youtube.com/watch?v=..."
          className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-white placeholder:text-zinc-500 focus:border-indigo-400 focus:outline-none"
          disabled={busy || mode !== "url"}
        />
        <p className="mt-2 text-xs text-zinc-500">
          YouTube, Vimeo, or any direct video URL.
        </p>
      </div>

      <div hidden={mode !== "upload"}>
        <label className="mb-1.5 block text-sm font-medium text-zinc-300">
          Video file
        </label>
        <input
          type="file"
          accept="video/*,audio/*"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="block w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-sm text-zinc-300 file:mr-4 file:rounded file:border-0 file:bg-indigo-500 file:px-3 file:py-1.5 file:text-white hover:file:bg-indigo-400"
          disabled={busy || mode !== "upload"}
        />
        <p className="mt-2 text-xs text-zinc-500">
          MP4, MOV, MP3 — up to 5 GB.
        </p>
        {progress !== null ? (
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full bg-indigo-500 transition-all"
              style={{ width: `${progress}%` }}
            />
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
        disabled={busy}
        className="rounded-md bg-indigo-500 px-4 py-2.5 font-medium text-white transition hover:bg-indigo-400 disabled:opacity-60"
      >
        {busy
          ? mode === "upload" && progress !== null && progress < 100
            ? "Uploading…"
            : "Creating…"
          : "Find clips"}
      </button>
    </form>
  );
}

function ModeButton({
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
      className={`flex-1 rounded-md px-4 py-2 text-sm font-medium transition ${
        active ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-white"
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
      // Seek ~10% in so we don't catch a black opening frame.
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
