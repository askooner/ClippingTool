"use client";

import Link from "next/link";
import { useState, useTransition } from "react";

import {
  analyzeIncoming,
  pollNow,
  skipIncoming,
  type IncomingWithFeed,
} from "@/app/actions/incoming";

export function IncomingBoard({
  initial,
}: {
  initial: IncomingWithFeed[];
}) {
  const [episodes, setEpisodes] = useState(initial);
  const [polling, startPoll] = useTransition();
  const [pollMsg, setPollMsg] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());

  function markBusy(id: string, busy: boolean) {
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function onAnalyze(ep: IncomingWithFeed) {
    markBusy(ep.id, true);
    setEpisodes((prev) =>
      prev.map((e) => (e.id === ep.id ? { ...e, status: "analyzing" } : e)),
    );
    analyzeIncoming(ep.id).then((res) => {
      markBusy(ep.id, false);
      if (!res.ok) {
        setEpisodes((prev) =>
          prev.map((e) => (e.id === ep.id ? { ...e, status: "new" } : e)),
        );
        alert(res.error ?? "Analyze failed.");
      } else if (res.projectId) {
        setEpisodes((prev) =>
          prev.map((e) =>
            e.id === ep.id ? { ...e, project_id: res.projectId! } : e,
          ),
        );
      }
    });
  }

  function onSkip(ep: IncomingWithFeed) {
    markBusy(ep.id, true);
    const snapshot = episodes;
    setEpisodes((prev) => prev.filter((e) => e.id !== ep.id));
    skipIncoming(ep.id).then((res) => {
      markBusy(ep.id, false);
      if (!res.ok) {
        setEpisodes(snapshot);
        alert(res.error ?? "Skip failed.");
      }
    });
  }

  function onPollNow() {
    setPollMsg(null);
    startPoll(async () => {
      const res = await pollNow();
      if (!res.ok) {
        setPollMsg(res.error ?? "Poll failed.");
        return;
      }
      setPollMsg(
        "Polling… refresh in ~10s. New episodes will appear below.",
      );
    });
  }

  if (episodes.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-zinc-800 bg-zinc-950 p-12 text-center">
        <p className="text-sm text-zinc-300">Nothing new right now.</p>
        <p className="mt-2 text-xs text-zinc-500">
          The poller runs every 4 hours. Add more feeds on the{" "}
          <Link href="/watchlist" className="text-indigo-400 hover:text-indigo-300">
            Watchlist
          </Link>{" "}
          page, or kick a poll manually.
        </p>
        <div className="mt-6 flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={onPollNow}
            disabled={polling}
            className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:border-zinc-500 disabled:opacity-50"
          >
            {polling ? "Polling…" : "Poll now"}
          </button>
          {pollMsg ? (
            <span className="text-xs text-zinc-500">{pollMsg}</span>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="text-xs text-zinc-500">{episodes.length} shown</span>
        <div className="flex items-center gap-2">
          {pollMsg ? (
            <span className="text-xs text-zinc-500">{pollMsg}</span>
          ) : null}
          <button
            type="button"
            onClick={onPollNow}
            disabled={polling}
            className="rounded-md border border-zinc-800 px-2.5 py-1 text-xs text-zinc-300 hover:border-zinc-600 disabled:opacity-50"
          >
            {polling ? "Polling…" : "Poll now"}
          </button>
        </div>
      </div>

      <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {episodes.map((ep) => (
          <EpisodeCard
            key={ep.id}
            episode={ep}
            busy={busyIds.has(ep.id)}
            onAnalyze={() => onAnalyze(ep)}
            onSkip={() => onSkip(ep)}
          />
        ))}
      </ul>
    </div>
  );
}

function EpisodeCard({
  episode,
  busy,
  onAnalyze,
  onSkip,
}: {
  episode: IncomingWithFeed;
  busy: boolean;
  onAnalyze: () => void;
  onSkip: () => void;
}) {
  const isAnalyzing = episode.status === "analyzing";
  return (
    <li className="group flex flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 transition hover:-translate-y-0.5 hover:border-zinc-600 hover:shadow-[0_8px_32px_rgba(0,0,0,0.4)]">
      <a
        href={episode.source_url}
        target="_blank"
        rel="noreferrer"
        className="relative block aspect-[16/9] w-full overflow-hidden bg-black"
      >
        {episode.thumbnail_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={episode.thumbnail_url}
            alt=""
            loading="lazy"
            className="absolute inset-0 h-full w-full object-cover transition group-hover:scale-[1.02]"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-zinc-600">
            no thumbnail
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent" />
        {isAnalyzing ? (
          <span className="absolute right-3 top-3 rounded-full border border-indigo-400 bg-indigo-500/90 px-2.5 py-1 text-[11px] font-medium text-white shadow-sm backdrop-blur">
            Analyzing
          </span>
        ) : null}
        {episode.feed_title ? (
          <span className="absolute bottom-3 left-3 max-w-[70%] truncate rounded border border-white/20 bg-black/50 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-white/80 backdrop-blur">
            {episode.feed_title}
          </span>
        ) : null}
      </a>

      <div className="flex flex-1 flex-col gap-2 p-4">
        <h3 className="line-clamp-2 text-base font-semibold leading-tight text-white">
          {episode.title ?? "(no title)"}
        </h3>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500">
          {episode.published_at ? (
            <span>{formatRelative(episode.published_at)}</span>
          ) : null}
          {episode.published_at ? <span aria-hidden>·</span> : null}
          <a
            href={episode.source_url}
            target="_blank"
            rel="noreferrer"
            className="hover:text-zinc-300"
          >
            open on YouTube ↗
          </a>
        </div>

        <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
          {isAnalyzing && episode.project_id ? (
            <Link
              href={`/project/${episode.project_id}`}
              className="rounded-md bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-400"
            >
              Open project →
            </Link>
          ) : (
            <>
              <button
                type="button"
                onClick={onAnalyze}
                disabled={busy}
                className="rounded-md bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-400 disabled:opacity-50"
              >
                {busy ? "Kicking…" : "Analyze"}
              </button>
              <button
                type="button"
                onClick={onSkip}
                disabled={busy}
                className="rounded-md border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:border-zinc-600 hover:text-white disabled:opacity-50"
              >
                Skip
              </button>
            </>
          )}
        </div>
      </div>
    </li>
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
