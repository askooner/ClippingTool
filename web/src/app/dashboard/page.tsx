import Link from "next/link";
import { redirect } from "next/navigation";

import { logout } from "@/app/actions/auth";
import { backfillUrlProjectMeta } from "@/app/actions/projects";
import { createClient } from "@/lib/supabase/server";

type ProjectRow = {
  id: string;
  title: string | null;
  status: string;
  source_kind: string;
  source_ref: string;
  thumbnail_url: string | null;
  created_at: string;
  clips: Array<{ id: string; render_status: string }> | null;
};

export default async function DashboardPage() {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) redirect("/login");

  const { data: projects } = await sb
    .from("projects")
    .select(
      "id, title, status, source_kind, source_ref, thumbnail_url, created_at, clips(id, render_status)",
    )
    .order("created_at", { ascending: false })
    .limit(50);

  const rows = (projects ?? []) as ProjectRow[];

  // Best-effort backfill: fetch missing title/thumbnail via oEmbed
  // for any URL project that predates the create-time fetch. The
  // helper is idempotent so pages with everything filled skip work.
  const patches = await backfillUrlProjectMeta(
    rows.map((r) => ({
      id: r.id,
      title: r.title,
      thumbnail_url: r.thumbnail_url,
      source_kind: r.source_kind,
      source_ref: r.source_ref,
    })),
  );
  for (const r of rows) {
    const patch = patches[r.id];
    if (!patch) continue;
    if (patch.title) r.title = patch.title;
    if (patch.thumbnail) r.thumbnail_url = patch.thumbnail;
  }

  const totalProjects = rows.length;
  const totalCandidates = rows.reduce(
    (acc, r) => acc + (r.clips?.length ?? 0),
    0,
  );
  const totalReady = rows.reduce(
    (acc, r) =>
      acc + (r.clips?.filter((c) => c.render_status === "done").length ?? 0),
    0,
  );

  return (
    <div className="flex min-h-screen flex-col bg-black text-white">
      <header className="flex items-center justify-between border-b border-zinc-900 px-6 py-4">
        <Link href="/dashboard" className="flex items-center gap-2 font-semibold">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-indigo-500 font-bold">
            C
          </div>
          Clip Engine
        </Link>
        <div className="flex items-center gap-4 text-sm">
          <span className="text-zinc-400">{user.email}</span>
          <form action={logout}>
            <button
              type="submit"
              className="rounded-md border border-zinc-700 px-3 py-1.5 hover:border-zinc-500"
            >
              Log out
            </button>
          </form>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">Your library</h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-zinc-400">
              <Stat value={totalProjects} label="projects" />
              <span aria-hidden className="text-zinc-700">·</span>
              <Stat value={totalCandidates} label="candidates" />
              <span aria-hidden className="text-zinc-700">·</span>
              <Stat value={totalReady} label="clips ready" accent />
            </div>
          </div>
          <Link
            href="/project/new"
            className="rounded-md bg-indigo-500 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-400"
          >
            + New project
          </Link>
        </div>

        {rows.length === 0 ? (
          <EmptyState />
        ) : (
          <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {rows.map((p) => (
              <ProjectCard key={p.id} project={p} />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

function Stat({
  value,
  label,
  accent,
}: {
  value: number;
  label: string;
  accent?: boolean;
}) {
  return (
    <span>
      <span
        className={`text-lg font-semibold ${
          accent ? "text-emerald-400" : "text-white"
        }`}
      >
        {value}
      </span>{" "}
      <span className="text-zinc-500">{label}</span>
    </span>
  );
}

function ProjectCard({ project }: { project: ProjectRow }) {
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
                <span className="text-zinc-300">{total}</span> candidate{total === 1 ? "" : "s"}
              </span>
            </>
          ) : null}
          {ready > 0 ? (
            <>
              <span aria-hidden>·</span>
              <span className="font-medium text-emerald-400">{ready} ready</span>
            </>
          ) : null}
          {rendering > 0 ? (
            <>
              <span aria-hidden>·</span>
              <span className="text-indigo-300">{rendering} rendering</span>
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

/**
 * Poster area at the top of a project card. Priority:
 *   1. real thumbnail_url from YouTube (or later, extracted frame)
 *   2. seeded gradient fallback so the card never looks empty
 */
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
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
        <span className="absolute bottom-3 left-3 rounded border border-white/20 bg-black/50 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-white/80 backdrop-blur">
          {kind === "youtube_url" ? "YouTube" : "Upload"}
        </span>
      </div>
    );
  }

  // No thumbnail — build a gradient keyed off the title so different
  // projects get different colors even in the empty state.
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
      <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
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

function friendlyTitle(p: ProjectRow): string {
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

// Deterministic hue [0,360) from a string — used to give
// thumbnail-less cards visually distinct gradient posters.
function hashHue(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h << 5) - h + s.charCodeAt(i);
    h |= 0;
  }
  return Math.abs(h) % 360;
}

function EmptyState() {
  return (
    <div className="mt-12 rounded-xl border border-dashed border-zinc-800 p-12 text-center">
      <h2 className="text-lg font-semibold">No projects yet</h2>
      <p className="mt-2 text-sm text-zinc-400">
        Paste a YouTube URL or upload a video to get your first batch of clips.
      </p>
      <Link
        href="/project/new"
        className="mt-6 inline-block rounded-md bg-indigo-500 px-5 py-2.5 font-medium hover:bg-indigo-400"
      >
        Create your first project
      </Link>
    </div>
  );
}
