"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import {
  analyzeIncoming,
  skipIncoming,
  type IncomingWithFeed,
} from "@/app/actions/incoming";
import { btn } from "@/lib/ui";

const PER_GROUP = 6;
const SEEN_KEY = "clipengine.feeds.lastSeen";

export function IncomingBoard({
  initial,
  hasSources = true,
}: {
  initial: IncomingWithFeed[];
  hasSources?: boolean;
}) {
  const [episodes, setEpisodes] = useState(initial);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [lastSeen, setLastSeen] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setEpisodes(initial), [initial]);

  // "New since your last visit": remember when you last looked.
  useEffect(() => {
    try {
      const prev = Number(window.localStorage.getItem(SEEN_KEY) || 0);
      setLastSeen(prev || null);
      window.localStorage.setItem(SEEN_KEY, String(Date.now()));
    } catch {
      /* storage blocked */
    }
  }, []);

  const groups = useMemo(() => {
    const map = new Map<string, IncomingWithFeed[]>();
    for (const e of episodes) {
      const k = e.feed_title || "Other";
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(e);
    }
    return [...map.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [episodes]);

  function setBusy(ids: string[], busy: boolean) {
    setBusyIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (busy) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  async function analyze(ids: string[]) {
    setError(null);
    setBusy(ids, true);
    setEpisodes((prev) => prev.map((e) => (ids.includes(e.id) ? { ...e, status: "analyzing" } : e)));
    const results = await Promise.all(ids.map((id) => analyzeIncoming(id).then((r) => ({ id, r }))));
    setBusy(ids, false);
    setSelected(new Set());
    const failed = results.filter((x) => !x.r.ok);
    setEpisodes((prev) =>
      prev.map((e) => {
        const hit = results.find((x) => x.id === e.id);
        if (!hit) return e;
        if (!hit.r.ok) return { ...e, status: "new" };
        return hit.r.projectId ? { ...e, project_id: hit.r.projectId } : e;
      }),
    );
    if (failed.length) setError(failed[0].r.error ?? "Couldn't start the analyze. Try again.");
  }

  async function skip(ids: string[]) {
    setError(null);
    const snapshot = episodes;
    setEpisodes((prev) => prev.filter((e) => !ids.includes(e.id)));
    setSelected(new Set());
    const results = await Promise.all(ids.map((id) => skipIncoming(id)));
    if (results.some((r) => !r.ok)) {
      setEpisodes(snapshot);
      setError("Couldn't skip some episodes. Try again.");
    }
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  if (episodes.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-zinc-800 p-12 text-center">
        <p className="text-[15px] text-zinc-300">You&rsquo;re all caught up.</p>
        <p className="mt-1 text-sm text-zinc-500">
          {hasSources
            ? "New episodes show up here as your channels post them. We check every 4 hours."
            : "Add the YouTube channels you clip from, and their new episodes will show up here."}
        </p>
        <Link href="/feeds/sources" className={`${btn.secondaryM} mt-6`}>
          {hasSources ? "Manage sources" : "Add a channel"}
        </Link>
      </div>
    );
  }

  const selectedIds = [...selected];

  return (
    <div className={selected.size ? "pb-28" : ""}>
      {error ? (
        <p role="alert" className="mb-4 rounded-lg border border-red-900/70 bg-red-950/40 px-3 py-2 text-sm text-red-200">
          {error}
        </p>
      ) : null}

      <div className="flex flex-col gap-12">
        {groups.map(([channel, items]) => {
          const open = expanded.has(channel);
          const shown = open ? items : items.slice(0, PER_GROUP);
          const fresh = lastSeen ? items.filter((e) => new Date(e.discovered_at).getTime() > lastSeen).length : 0;
          return (
            <section key={channel}>
              <div className="mb-4 flex items-baseline justify-between gap-3">
                <h2 className="text-lg font-semibold">
                  {channel}
                  <span className="ml-2 text-sm font-normal text-zinc-500">{items.length}</span>
                  {fresh ? (
                    <span className="ml-2 rounded-full bg-indigo-500/15 px-2 py-0.5 text-xs font-medium text-indigo-300">
                      {fresh} new since your last visit
                    </span>
                  ) : null}
                </h2>
                {items.length > PER_GROUP ? (
                  <button
                    type="button"
                    onClick={() =>
                      setExpanded((prev) => {
                        const next = new Set(prev);
                        if (next.has(channel)) next.delete(channel);
                        else next.add(channel);
                        return next;
                      })
                    }
                    className="text-[13px] text-zinc-400 hover:text-white"
                  >
                    {open ? "Show less" : `Show all ${items.length}`}
                  </button>
                ) : null}
              </div>
              <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {shown.map((ep) => (
                  <EpisodeCard
                    key={ep.id}
                    episode={ep}
                    isNew={!!lastSeen && new Date(ep.discovered_at).getTime() > lastSeen}
                    busy={busyIds.has(ep.id)}
                    selected={selected.has(ep.id)}
                    onSelect={() => toggle(ep.id)}
                    onAnalyze={() => analyze([ep.id])}
                    onSkip={() => skip([ep.id])}
                  />
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      {selected.size ? (
        <div className="fixed inset-x-4 bottom-4 z-30 mx-auto max-w-2xl lg:left-[248px]">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-950/95 p-3 pl-4 shadow-2xl backdrop-blur">
            <span className="text-sm">
              <span className="font-semibold">{selected.size} selected</span>
              <button type="button" onClick={() => setSelected(new Set())} className="ml-3 text-[13px] text-zinc-500 hover:text-white">
                Clear
              </button>
            </span>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => skip(selectedIds)} className={btn.secondaryM}>
                Skip {selected.size}
              </button>
              <button type="button" onClick={() => analyze(selectedIds)} className={btn.primaryM}>
                Analyze {selected.size}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function EpisodeCard({
  episode,
  isNew,
  busy,
  selected,
  onSelect,
  onAnalyze,
  onSkip,
}: {
  episode: IncomingWithFeed;
  isNew: boolean;
  busy: boolean;
  selected: boolean;
  onSelect: () => void;
  onAnalyze: () => void;
  onSkip: () => void;
}) {
  const isAnalyzing = episode.status === "analyzing";
  return (
    <li
      className={`group relative flex flex-col overflow-hidden rounded-2xl border bg-zinc-950 transition ${
        selected ? "border-indigo-500 ring-1 ring-indigo-500" : "border-zinc-800 hover:border-zinc-600"
      }`}
    >
      <a
        href={episode.source_url}
        target="_blank"
        rel="noreferrer"
        className="relative block aspect-video w-full overflow-hidden bg-black"
        title="Watch on YouTube"
      >
        {episode.thumbnail_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={episode.thumbnail_url}
            alt=""
            loading="lazy"
            className="absolute inset-0 h-full w-full object-cover transition group-hover:scale-[1.02]"
          />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
        {episode.duration_secs ? (
          <span className="absolute bottom-3 right-3 rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[11px] text-white">
            {clock(episode.duration_secs)}
          </span>
        ) : null}
        {isAnalyzing ? (
          <span className="absolute right-3 top-3 rounded-full bg-indigo-500 px-2.5 py-1 text-[11px] font-semibold text-white shadow">
            Finding clips…
          </span>
        ) : isNew ? (
          <span className="absolute right-3 top-3 rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-black shadow">
            New
          </span>
        ) : null}
      </a>
      {!isAnalyzing ? (
        <button
          type="button"
          role="checkbox"
          aria-checked={selected}
          aria-label={selected ? "Deselect episode" : "Select episode"}
          onClick={onSelect}
          className={`absolute left-3 top-3 flex h-7 w-7 items-center justify-center rounded-lg border-2 transition ${
            selected
              ? "border-indigo-500 bg-indigo-500 text-white"
              : "border-white/70 bg-black/40 text-transparent opacity-0 hover:border-white focus-visible:opacity-100 group-hover:opacity-100"
          } ${selected ? "opacity-100" : ""}`}
        >
          <svg viewBox="0 0 12 12" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2 6.5l2.5 2.5L10 3" />
          </svg>
        </button>
      ) : null}

      <div className="flex flex-1 flex-col gap-1 p-4">
        <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug text-white">
          {episode.title ?? "(no title)"}
        </h3>
        <div className="text-[13px] text-zinc-500">
          {episode.published_at ? formatRelative(episode.published_at) : null}
        </div>
        <div className="mt-auto flex items-center gap-2 pt-3">
          {isAnalyzing && episode.project_id ? (
            <Link href={`/project/${episode.project_id}`} className={btn.secondaryM}>
              Open episode →
            </Link>
          ) : isAnalyzing ? (
            <span className="text-[13px] text-zinc-500">Starting…</span>
          ) : (
            <>
              <button type="button" onClick={onAnalyze} disabled={busy} className={btn.primaryM}>
                {busy ? "Starting…" : "Analyze"}
              </button>
              <button type="button" onClick={onSkip} disabled={busy} className={btn.ghostS}>
                Skip
              </button>
            </>
          )}
        </div>
      </div>
    </li>
  );
}

function clock(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

function formatRelative(iso: string): string {
  const sec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (sec < 3600) return `${Math.max(1, Math.round(sec / 60))}m ago`;
  const hr = Math.round(sec / 3600);
  if (hr < 48) return `${hr}h ago`;
  return `${Math.round(hr / 24)} days ago`;
}
