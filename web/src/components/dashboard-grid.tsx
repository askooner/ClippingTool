"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

export type DashProject = {
  id: string;
  title: string | null;
  status: string;
  source_kind: string;
  source_ref: string;
  thumbnail_url: string | null;
  created_at: string;
  clips: Array<{ id: string; render_status: string }> | null;
};

const FILTER_OPTIONS: Array<{
  value: string;
  label: string;
  match: (p: DashProject) => boolean;
}> = [
  { value: "all", label: "All", match: () => true },
  { value: "done", label: "Done", match: (p) => p.status === "done" },
  {
    value: "active",
    label: "In progress",
    match: (p) =>
      p.status === "analyzing" ||
      p.status === "rendering" ||
      p.status === "pending" ||
      p.status === "awaiting_selection",
  },
  { value: "failed", label: "Failed", match: (p) => p.status === "failed" },
];

export function DashboardGrid({ projects }: { projects: DashProject[] }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<string>("all");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const activeFilter =
      FILTER_OPTIONS.find((f) => f.value === filter) ?? FILTER_OPTIONS[0];
    return projects.filter((p) => {
      if (!activeFilter.match(p)) return false;
      if (!q) return true;
      const hay = [
        p.title ?? "",
        p.source_ref ?? "",
        friendlyTitle(p),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [projects, query, filter]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search title or URL…"
            className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 pl-9 text-sm text-white placeholder:text-zinc-600 focus:border-indigo-400 focus:outline-none"
          />
          <svg
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M21 21l-4.35-4.35" strokeLinecap="round" />
          </svg>
        </div>
        <div className="flex flex-wrap gap-1 rounded-md border border-zinc-800 bg-zinc-950 p-1">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setFilter(opt.value)}
              className={`rounded px-3 py-1 text-xs font-medium transition ${
                filter === opt.value
                  ? "bg-zinc-800 text-white"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-800 p-10 text-center text-sm text-zinc-500">
          {query || filter !== "all"
            ? "Nothing matches this filter."
            : "No projects yet."}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((p) => (
            <ProjectCard key={p.id} project={p} />
          ))}
        </div>
      )}
    </div>
  );
}

function ProjectCard({ project }: { project: DashProject }) {
  const clips = project.clips ?? [];
  const total = clips.length;
  const ready = clips.filter((c) => c.render_status === "done").length;
  const failed = clips.filter((c) => c.render_status === "failed").length;
  const rendering = clips.filter((c) => c.render_status === "rendering").length;

  return (
    <Link
      href={`/project/${project.id}`}
      className="group relative flex flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 transition hover:-translate-y-0.5 hover:border-zinc-600 hover:shadow-[0_8px_32px_rgba(0,0,0,0.4)]"
    >
      <Poster
        thumbnailUrl={project.thumbnail_url}
        kind={project.source_kind}
        title={friendlyTitle(project)}
      />

      <div className="absolute right-3 top-3">
        <StatusPill status={project.status} />
      </div>

      {total > 0 ? (
        <div className="absolute bottom-3 right-3 flex items-center gap-1.5">
          {ready > 0 ? (
            <OverlayChip
              label={`${ready} ready`}
              className="bg-emerald-500/85 text-black"
            />
          ) : null}
          {rendering > 0 ? (
            <OverlayChip
              label={`${rendering} rendering`}
              className="bg-indigo-500/85 text-white"
            />
          ) : null}
          <OverlayChip
            label={`${total} clip${total === 1 ? "" : "s"}`}
            className="bg-black/60 text-white/90 border border-white/15"
          />
        </div>
      ) : null}

      <div className="flex flex-1 flex-col gap-2 p-4">
        <h2 className="line-clamp-2 text-base font-semibold leading-tight text-white group-hover:text-indigo-200">
          {friendlyTitle(project)}
        </h2>
        <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500">
          <span>{relativeTime(project.created_at)}</span>
          {total > 0 ? (
            <>
              <span aria-hidden>·</span>
              <span>
                <span className="text-zinc-300">{total}</span> candidate
                {total === 1 ? "" : "s"}
              </span>
            </>
          ) : null}
          {failed > 0 ? (
            <>
              <span aria-hidden>·</span>
              <span className="text-red-400">{failed} failed</span>
            </>
          ) : null}
        </div>
      </div>
    </Link>
  );
}

function OverlayChip({
  label,
  className,
}: {
  label: string;
  className: string;
}) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold backdrop-blur ${className}`}
    >
      {label}
    </span>
  );
}

function Poster({
  thumbnailUrl,
  kind,
  title,
}: {
  thumbnailUrl: string | null;
  kind: string;
  title: string;
}) {
  if (thumbnailUrl) {
    return (
      <div className="relative aspect-[16/9] w-full overflow-hidden bg-black">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={thumbnailUrl}
          alt=""
          className="absolute inset-0 h-full w-full object-cover transition group-hover:scale-[1.02]"
          loading="lazy"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent" />
        <span className="absolute bottom-3 left-3 rounded border border-white/20 bg-black/50 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-white/80 backdrop-blur">
          {kind === "youtube_url" ? "YouTube" : "Upload"}
        </span>
      </div>
    );
  }
  const hue = hashHue(title);
  const bg = `linear-gradient(135deg, hsl(${hue}, 65%, 22%), hsl(${(hue + 40) % 360}, 55%, 12%))`;
  return (
    <div
      className="relative flex aspect-[16/9] w-full items-center justify-center bg-black"
      style={{ background: bg }}
    >
      <span className="text-lg font-semibold uppercase tracking-[0.2em] text-white/70">
        {kind === "youtube_url" ? "URL" : "FILE"}
      </span>
      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
      <span className="absolute bottom-3 left-3 rounded border border-white/20 bg-black/50 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-white/80 backdrop-blur">
        {kind === "youtube_url" ? "YouTube" : "Upload"}
      </span>
    </div>
  );
}

function StatusPill({ status }: { status: string }) {
  const styles: Record<string, string> = {
    pending: "bg-zinc-900/90 text-zinc-300 border-zinc-700",
    analyzing: "bg-indigo-500/90 text-white border-indigo-400",
    awaiting_selection: "bg-amber-500/90 text-black border-amber-400",
    rendering: "bg-indigo-500/90 text-white border-indigo-400",
    done: "bg-emerald-500/90 text-black border-emerald-400",
    failed: "bg-red-500/90 text-white border-red-400",
  };
  return (
    <span
      className={`rounded-full border px-2.5 py-1 text-[11px] font-medium capitalize shadow-sm backdrop-blur ${
        styles[status] ?? "bg-zinc-900/90 text-zinc-300 border-zinc-700"
      }`}
    >
      {status.replace("_", " ")}
    </span>
  );
}

function friendlyTitle(p: DashProject): string {
  if (p.title && p.title.trim()) return p.title.trim();
  if (p.source_kind === "upload") {
    const leaf = p.source_ref.split("/").pop() || p.source_ref;
    return leaf.replace(/\.[^.]+$/, "");
  }
  try {
    const u = new URL(p.source_ref);
    const id =
      u.searchParams.get("v") ??
      u.pathname.split("/").filter(Boolean).pop() ??
      p.source_ref;
    return `Video · ${id}`;
  } catch {
    return "Untitled project";
  }
}

function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";
  const diffMs = Date.now() - then;
  const min = 60_000;
  const hour = 60 * min;
  const day = 24 * hour;
  if (diffMs < min) return "just now";
  if (diffMs < hour) return `${Math.floor(diffMs / min)}m ago`;
  if (diffMs < day) return `${Math.floor(diffMs / hour)}h ago`;
  if (diffMs < 7 * day) return `${Math.floor(diffMs / day)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function hashHue(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h << 5) - h + s.charCodeAt(i);
    h |= 0;
  }
  return Math.abs(h) % 360;
}
