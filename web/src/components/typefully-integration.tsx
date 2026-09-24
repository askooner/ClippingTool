"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import {
  disconnectTypefully,
  saveTypefullyKey,
} from "@/app/actions/integrations";

/**
 * Connect / disconnect the user's Typefully account. Stores an
 * API key server-side after a quick auth probe against the
 * Typefully API. Never shows the raw key back to the user — only
 * connected-state + when it was linked.
 */
export function TypefullyIntegration({
  connected,
  connectedAt,
}: {
  connected: boolean;
  connectedAt: string | null;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(!connected);
  const [keyInput, setKeyInput] = useState("");
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const clean = keyInput.trim();
    if (!clean) {
      setError("Paste your Typefully API key.");
      return;
    }
    startTransition(async () => {
      const res = await saveTypefullyKey(clean);
      if (!res.ok) {
        setError(res.error ?? "Save failed.");
        return;
      }
      setKeyInput("");
      setEditing(false);
      router.refresh();
    });
  }

  function onDisconnect() {
    setError(null);
    startTransition(async () => {
      const res = await disconnectTypefully();
      if (!res.ok) {
        setError(res.error ?? "Disconnect failed.");
        return;
      }
      setEditing(true);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-md bg-black text-lg font-bold text-indigo-300">
          T
        </div>
        <div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-white">Typefully</span>
            {connected ? (
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-emerald-300">
                Connected
              </span>
            ) : (
              <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-zinc-400">
                Not connected
              </span>
            )}
          </div>
          <p className="mt-1 max-w-md text-xs text-zinc-500">
            Push a clip&rsquo;s caption straight to a Typefully draft — pick
            a schedule, threadify, done. Video attaches from the draft in
            Typefully.
          </p>
          {connected && connectedAt ? (
            <p className="mt-1 text-[11px] text-zinc-600">
              Connected {new Date(connectedAt).toLocaleDateString()}
            </p>
          ) : null}
        </div>
      </div>

      <div className="flex flex-shrink-0 flex-col items-end gap-2">
        {editing ? (
          <form
            onSubmit={onSave}
            className="flex flex-wrap items-center gap-2"
          >
            <input
              type="password"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="tf-…"
              className="w-56 rounded-md border border-zinc-800 bg-black px-3 py-1.5 text-sm text-white focus:border-indigo-400 focus:outline-none"
              autoFocus={!connected}
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-indigo-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-400 disabled:opacity-50"
            >
              {busy ? "Verifying…" : "Connect"}
            </button>
            {connected ? (
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setKeyInput("");
                  setError(null);
                }}
                disabled={busy}
                className="text-xs text-zinc-500 hover:text-zinc-300"
              >
                Cancel
              </button>
            ) : null}
          </form>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 hover:border-zinc-500"
            >
              Replace key
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onDisconnect}
              className="rounded-md border border-red-800 bg-red-950/30 px-3 py-1.5 text-sm text-red-200 hover:border-red-600 disabled:opacity-50"
            >
              {busy ? "Disconnecting…" : "Disconnect"}
            </button>
          </div>
        )}
        {error ? (
          <div className="max-w-sm rounded border border-red-900/60 bg-red-950/30 px-2 py-1 text-[11px] text-red-300">
            {error}
          </div>
        ) : null}
        <p className="text-[10px] text-zinc-600">
          Get your key at{" "}
          <a
            href="https://typefully.com/settings/api"
            target="_blank"
            rel="noreferrer"
            className="text-indigo-300 hover:text-indigo-200"
          >
            typefully.com/settings/api
          </a>
        </p>
      </div>
    </div>
  );
}
