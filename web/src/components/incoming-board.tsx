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

      <ul className="flex flex-col gap-3">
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
    <li className="overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
      <div className="grid grid-cols-[auto_1fr] gap-4 p-3 sm:p-4">
        <div className="relative aspect-video w-32 flex-shrink-0 overflow-hidden rounded-md bg-zinc-900 sm:w-44">
          {episode.thumbnail_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={episode.thumbnail_url}
              alt=""
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-[10px] text-zinc-600">
              no thumbnail
            </div>
          )}
        </div>

        <div className="min-w-0 flex flex-col gap-2">
          <div className="min-w-0">
            <div className="flex items-start justify-between gap-3">
              <h3 className="min-w-0 text-sm font-semibold leading-snug text-white sm:text-base">
                {episode.title ?? "(no title)"}
              </h3>
              {isAnalyzing ? (
                <span className="flex-shrink-0 rounded-full bg-indigo-500/20 px-2 py-0.5 text-[10px] font-medium text-indigo-300">
                  analyzing
                </span>
              ) : null}
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px] text-zinc-500">
              {episode.feed_title ? <span>{episode.feed_title}</span> : null}
              {episode.published_at ? (
                <span>{formatRelative(episode.published_at)}</span>
              ) : null}
              <a
                href={episode.source_url}
                target="_blank"
                rel="noreferrer"
                className="hover:text-zinc-300"
              >
                open on youtube ↗
              </a>
            </div>
          </div>

          {episode.description ? (
            <p className="line-clamp-2 text-xs leading-relaxed text-zinc-400">
              {episode.description}
            </p>
          ) : null}

          <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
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
