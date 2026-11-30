"use client";

import { useState, useTransition } from "react";

import {
  addWatchedFeed,
  removeWatchedFeed,
  setWatchedFeedActive,
  type WatchedFeed,
} from "@/app/actions/watchlist";

/**
 * Client-side interactive wrapper for the watchlist page. Keeps the
 * list in local state so toggle/remove feel instant without a full
 * server round-trip + re-render.
 */
export function WatchlistManager({
  initialFeeds,
}: {
  initialFeeds: WatchedFeed[];
}) {
  const [feeds, setFeeds] = useState(initialFeeds);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [adding, startAdd] = useTransition();

  function onAdd() {
    setAddError(null);
    startAdd(async () => {
      const res = await addWatchedFeed({ url, title });
      if (!res.ok) {
        setAddError(res.error);
        return;
      }
      setFeeds((prev) => [res.feed, ...prev]);
      setUrl("");
      setTitle("");
    });
  }

  function onToggle(feed: WatchedFeed) {
    const next = !feed.active;
    setFeeds((prev) =>
      prev.map((f) => (f.id === feed.id ? { ...f, active: next } : f)),
    );
    setWatchedFeedActive(feed.id, next).then((res) => {
      if (!res.ok) {
        setFeeds((prev) =>
          prev.map((f) =>
            f.id === feed.id ? { ...f, active: !next } : f,
          ),
        );
      }
    });
  }

  function onRemove(feed: WatchedFeed) {
    if (!confirm(`Remove ${feed.title ?? feed.source_ref} from your watchlist?`)) {
      return;
    }
    const snapshot = feeds;
    setFeeds((prev) => prev.filter((f) => f.id !== feed.id));
    removeWatchedFeed(feed.id).then((res) => {
      if (!res.ok) {
        setFeeds(snapshot);
        alert(res.error ?? "Remove failed.");
      }
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-lg border border-ce-rule bg-ce-surface p-4">
        <h2 className="text-sm font-semibold text-white">Add a feed</h2>
        <p className="mt-1 text-xs text-ce-ink-3">
          YouTube channel URL (we accept{" "}
          <code className="rounded bg-black px-1 py-0.5 font-mono text-[11px] text-ce-ink-2">
            @handle
          </code>{" "}
          or{" "}
          <code className="rounded bg-black px-1 py-0.5 font-mono text-[11px] text-ce-ink-2">
            /channel/UCxxx
          </code>{" "}
          URLs).
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-[1.4fr_1fr_auto]">
          <input
            type="url"
            placeholder="https://www.youtube.com/@AcquiredFM"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            disabled={adding}
            className="rounded-md border border-ce-rule bg-black px-3 py-2 text-sm text-white placeholder:text-ce-ink-3 focus:border-ce-ink focus:outline-none"
          />
          <input
            type="text"
            placeholder="Display name (optional)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={adding}
            className="rounded-md border border-ce-rule bg-black px-3 py-2 text-sm text-white placeholder:text-ce-ink-3 focus:border-ce-ink focus:outline-none"
          />
          <button
            type="button"
            onClick={onAdd}
            disabled={adding || !url.trim()}
            className="rounded-md bg-ce-ink px-4 py-2 text-sm font-medium text-ce-bg hover:bg-ce-ink-hover disabled:opacity-50"
          >
            {adding ? "Adding…" : "Add"}
          </button>
        </div>
        {addError ? (
          <p className="mt-2 text-xs text-ce-ink">{addError}</p>
        ) : null}
      </section>

      {feeds.length === 0 ? (
        <div className="rounded-lg border border-dashed border-ce-rule bg-ce-surface p-8 text-center">
          <p className="text-sm text-ce-ink-2">No feeds yet.</p>
          <p className="mt-1 text-xs text-ce-ink-3">
            Paste a YouTube channel URL above to start watching.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-ce-rule overflow-hidden rounded-lg border border-ce-rule bg-ce-surface">
          {feeds.map((f) => (
            <li
              key={f.id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex h-2 w-2 flex-shrink-0 rounded-full ${
                      f.active ? "bg-ce-ink" : "bg-ce-rule-strong"
                    }`}
                  />
                  <span className="truncate text-sm font-medium text-white">
                    {f.title ?? f.source_ref}
                  </span>
                </div>
                <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px] text-ce-ink-3">
                  <span>{f.source_ref}</span>
                  <span>{f.kind.replace("_", " ")}</span>
                  <span>
                    {f.last_polled_at
                      ? `polled ${formatRelative(f.last_polled_at)}`
                      : "never polled"}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onToggle(f)}
                  className="rounded border border-ce-rule px-2.5 py-1 text-xs text-ce-ink-2 hover:border-ce-rule-strong hover:text-white"
                >
                  {f.active ? "Pause" : "Resume"}
                </button>
                <button
                  type="button"
                  onClick={() => onRemove(f)}
                  className="rounded border border-ce-rule px-2.5 py-1 text-xs text-ce-ink-3 hover:border-ce-rule-strong hover:text-ce-ink"
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function formatRelative(iso: string): string {
  const then = new Date(iso).getTime();
  const now = Date.now();
  const sec = Math.max(0, Math.round((now - then) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 48) return `${hr}h ago`;
  return `${Math.round(hr / 24)}d ago`;
}
