"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { createProject } from "@/app/actions/projects";
import { createClient } from "@/lib/supabase/client";

type Mode = "url" | "upload";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB
const ALLOWED_EXT = ["mp4", "mov", "m4v", "mp3", "wav", "m4a"];

export type ClientOption = {
  id: string;
  name: string;
};

export function NewProjectForm({
  clients,
  initialClientId,
}: {
  clients: ClientOption[];
  initialClientId?: string;
}) {
  const router = useRouter();
  const [clientId, setClientId] = useState(
    initialClientId ?? clients[0]?.id ?? "",
  );
  const [mode, setMode] = useState<Mode>("url");
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [speakers, setSpeakers] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);

  if (clients.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-zinc-800 p-8 text-center">
        <h2 className="text-lg font-semibold">No clients yet</h2>
        <p className="mt-2 text-sm text-zinc-400">
          Every project is tied to a client. Create one first.
        </p>
        <Link
          href="/clients/new"
          className="mt-6 inline-block rounded-md bg-indigo-500 px-5 py-2.5 font-medium hover:bg-indigo-400"
        >
          + New client
        </Link>
      </div>
    );
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!clientId) return setError("Pick a client first.");

    if (mode === "url") {
      if (!url.trim()) return setError("Paste a URL.");
      setBusy(true);
      const result = await createProject({
        kind: "youtube_url",
        url,
        title: title || undefined,
        speakers: speakers || undefined,
        clientId,
      });
      if (!result.ok) {
        setError(result.error);
        setBusy(false);
        return;
      }
      router.push(`/project/${result.projectId}`);
      return;
    }

    // upload mode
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
      sourceExt: ext,
      speakers: speakers || undefined,
      clientId,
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
      <div>
        <label className="mb-1.5 block text-sm font-medium text-zinc-300">
          Client
        </label>
        <select
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
          required
          className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-white focus:border-indigo-400 focus:outline-none"
          disabled={busy}
        >
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <Link
          href="/clients/new"
          className="mt-1.5 inline-block text-xs text-zinc-500 hover:text-zinc-300"
        >
          + New client
        </Link>
      </div>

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
          placeholder="e.g. AppLovin: Adam Foroughi × David Senra"
          className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-white placeholder:text-zinc-500 focus:border-indigo-400 focus:outline-none"
          disabled={busy}
        />
      </div>

      <div>
        <label className="mb-1.5 block text-sm font-medium text-zinc-300">
          Who's in the video?{" "}
          <span className="text-zinc-500">(optional, but improves captions)</span>
        </label>
        <textarea
          value={speakers}
          onChange={(e) => setSpeakers(e.target.value)}
          placeholder={"e.g. Adam Foroughi (Founder/CEO, AppLovin) and David Senra (host, Founders podcast)"}
          rows={2}
          className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-white placeholder:text-zinc-500 focus:border-indigo-400 focus:outline-none"
          disabled={busy}
        />
      </div>

      {mode === "url" ? (
        <div>
          <label className="mb-1.5 block text-sm font-medium text-zinc-300">
            Video URL
          </label>
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://youtube.com/watch?v=..."
            className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-white placeholder:text-zinc-500 focus:border-indigo-400 focus:outline-none"
            disabled={busy}
          />
          <p className="mt-2 text-xs text-zinc-500">
            YouTube, Vimeo, or any direct video URL.
          </p>
        </div>
      ) : (
        <div>
          <label className="mb-1.5 block text-sm font-medium text-zinc-300">
            Video file
          </label>
          <input
            type="file"
            accept="video/*,audio/*"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="block w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-sm text-zinc-300 file:mr-4 file:rounded file:border-0 file:bg-indigo-500 file:px-3 file:py-1.5 file:text-white hover:file:bg-indigo-400"
            disabled={busy}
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
      )}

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
