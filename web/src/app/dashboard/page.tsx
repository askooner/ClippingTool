import Link from "next/link";
import { redirect } from "next/navigation";

import { logout } from "@/app/actions/auth";
import { createClient } from "@/lib/supabase/server";

type ProjectRow = {
  id: string;
  title: string | null;
  status: string;
  source_kind: string;
  source_ref: string;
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
      "id, title, status, source_kind, source_ref, created_at, clips(id, render_status)",
    )
    .order("created_at", { ascending: false })
    .limit(50);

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

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-12">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-semibold">Projects</h1>
            <p className="mt-1 text-sm text-zinc-500">
              Every episode you&rsquo;ve turned into clips. Click any project to
              come back to its candidates.
            </p>
          </div>
          <Link
            href="/project/new"
            className="rounded-md bg-indigo-500 px-4 py-2 text-sm font-medium hover:bg-indigo-400"
          >
            + New project
          </Link>
        </div>

        {!projects || projects.length === 0 ? (
          <EmptyState />
        ) : (
          <ul className="mt-8 grid gap-3">
            {(projects as ProjectRow[]).map((p) => (
              <li key={p.id}>
                <ProjectCard project={p} />
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}

function ProjectCard({ project }: { project: ProjectRow }) {
  const clips = project.clips ?? [];
  const total = clips.length;
  const ready = clips.filter((c) => c.render_status === "done").length;
  const failed = clips.filter((c) => c.render_status === "failed").length;

  return (
    <Link
      href={`/project/${project.id}`}
      className="group block rounded-lg border border-zinc-800 bg-zinc-950 p-4 transition hover:border-zinc-600 hover:bg-zinc-900/60"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <SourceIcon kind={project.source_kind} />
            <h2 className="truncate text-base font-semibold text-white group-hover:text-indigo-200">
              {friendlyTitle(project)}
            </h2>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
            <span>{relativeTime(project.created_at)}</span>
            {total > 0 ? (
              <>
                <span aria-hidden>·</span>
                <span>
                  <span className="font-semibold text-zinc-300">{total}</span>{" "}
                  candidate{total === 1 ? "" : "s"}
                </span>
              </>
            ) : null}
            {ready > 0 ? (
              <>
                <span aria-hidden>·</span>
                <span className="text-emerald-400">
                  {ready} ready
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
          <p className="mt-2 truncate font-mono text-[11px] text-zinc-600">
            {project.source_ref}
          </p>
        </div>
        <StatusPill status={project.status} />
      </div>
    </Link>
  );
}

function SourceIcon({ kind }: { kind: string }) {
  const label = kind === "youtube_url" ? "URL" : "FILE";
  return (
    <span className="flex-shrink-0 rounded border border-zinc-800 bg-black px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-zinc-500">
      {label}
    </span>
  );
}

function StatusPill({ status }: { status: string }) {
  const styles: Record<string, string> = {
    pending: "bg-zinc-800 text-zinc-300",
    analyzing: "bg-indigo-500/20 text-indigo-300",
    awaiting_selection: "bg-amber-500/20 text-amber-300",
    rendering: "bg-indigo-500/20 text-indigo-300",
    done: "bg-emerald-500/20 text-emerald-300",
    failed: "bg-red-500/20 text-red-300",
  };
  return (
    <span
      className={`flex-shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium ${
        styles[status] ?? "bg-zinc-800 text-zinc-300"
      }`}
    >
      {status.replace("_", " ")}
    </span>
  );
}

function friendlyTitle(p: ProjectRow): string {
  if (p.title && p.title.trim()) return p.title.trim();
  if (p.source_kind === "upload") {
    // Path is user/project/source.ext — take the leaf without ids.
    const leaf = p.source_ref.split("/").pop() || p.source_ref;
    return leaf;
  }
  // URL: take the youtube id / last segment as a hint at least.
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

function EmptyState() {
  return (
    <div className="mt-12 rounded-lg border border-dashed border-zinc-800 p-12 text-center">
      <h2 className="text-lg font-semibold">No projects yet</h2>
      <p className="mt-2 text-sm text-zinc-400">
        Paste a video URL or upload a file to get your first batch of clips.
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
