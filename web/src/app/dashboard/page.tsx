import Link from "next/link";
import { redirect } from "next/navigation";

import { logout } from "@/app/actions/auth";
import { backfillUrlProjectMeta } from "@/app/actions/projects";
import { DashboardGrid, type DashProject } from "@/components/dashboard-grid";
import { createClient } from "@/lib/supabase/server";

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

  const rows = (projects ?? []) as DashProject[];

  // Best-effort backfill: fetch missing title/thumbnail via oEmbed
  // for any URL project that predates the create-time fetch.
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
      <header className="flex items-center justify-between border-b border-zinc-900 px-4 py-4 sm:px-6">
        <Link href="/dashboard" className="flex items-center gap-2 font-semibold">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-indigo-500 font-bold">
            C
          </div>
          Clip Engine
        </Link>
        <div className="flex items-center gap-3 text-sm">
          <Link
            href="/incoming"
            className="text-zinc-400 hover:text-white"
          >
            Incoming
          </Link>
          <Link
            href="/watchlist"
            className="text-zinc-400 hover:text-white"
          >
            Watchlist
          </Link>
          <Link
            href="/account"
            className="hidden truncate text-zinc-400 hover:text-white sm:inline-block sm:max-w-[220px]"
          >
            {user.email}
          </Link>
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

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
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
          <div className="mt-8">
            <DashboardGrid projects={rows} />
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

function EmptyState() {
  const steps = [
    {
      n: "1",
      title: "Drop a source",
      body: "Paste a YouTube URL or upload a video file (up to 5 GB).",
    },
    {
      n: "2",
      title: "AI finds clips",
      body: "Whisper transcribes the audio. Claude picks 15–25 clip-worthy moments and drafts a caption for each.",
    },
    {
      n: "3",
      title: "Style + render",
      body: "Pick the ones you want, tweak captions and colors, get burned-in 1080p MP4s ready to post.",
    },
  ];
  return (
    <div className="mt-12 flex flex-col gap-8 rounded-xl border border-dashed border-zinc-800 p-10 text-center">
      <div>
        <h2 className="text-xl font-semibold">Welcome — you have zero clips.</h2>
        <p className="mt-1.5 text-sm text-zinc-500">
          Here&rsquo;s how you fix that in one loop.
        </p>
      </div>
      <ol className="mx-auto grid w-full max-w-3xl gap-4 text-left md:grid-cols-3">
        {steps.map((s) => (
          <li
            key={s.n}
            className="rounded-lg border border-zinc-800 bg-zinc-950 p-4"
          >
            <div className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-500/20 text-xs font-semibold text-indigo-300">
              {s.n}
            </div>
            <div className="mt-3 text-sm font-semibold text-white">
              {s.title}
            </div>
            <p className="mt-1 text-xs text-zinc-400">{s.body}</p>
          </li>
        ))}
      </ol>
      <div>
        <Link
          href="/project/new"
          className="inline-block rounded-md bg-indigo-500 px-6 py-2.5 font-medium text-white hover:bg-indigo-400"
        >
          Create your first project
        </Link>
        <p className="mt-3 text-xs text-zinc-600">
          Takes about 5–15 minutes to analyze a one-hour video.
        </p>
      </div>
    </div>
  );
}
