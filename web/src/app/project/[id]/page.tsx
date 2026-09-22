import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { devSimulateAnalyze, retryAnalyze } from "@/app/actions/projects";
import { AutoPoller } from "@/components/auto-poller";
import { AutoTrigger } from "@/components/auto-trigger";
import { ClipLibrary, type LibraryClip } from "@/components/clip-library";
import { ClipsPicker, type ClipRow } from "@/components/clips-picker";
import { createClient } from "@/lib/supabase/server";

export default async function ProjectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: project } = await supabase
    .from("projects")
    .select("*")
    .eq("id", id)
    .single();

  if (!project) notFound();

  return (
    <div className="flex min-h-screen flex-col bg-black text-white">
      <header className="flex items-center justify-between border-b border-zinc-900 px-6 py-4">
        <Link href="/dashboard" className="flex items-center gap-2 font-semibold">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-indigo-500 font-bold">
            C
          </div>
          Clip Engine
        </Link>
        <Link href="/dashboard" className="text-sm text-zinc-400 hover:text-white">
          ← Back to dashboard
        </Link>
      </header>

      <AutoPoller status={project.status} />

      <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-12">
        <div className="flex items-baseline justify-between">
          <h1 className="text-2xl font-semibold">
            {project.title || "Untitled project"}
          </h1>
          <StatusBadge status={project.status} />
        </div>
        <p className="mt-1 text-sm text-zinc-500">
          Source:{" "}
          <span className="font-mono text-zinc-400">{project.source_ref}</span>
        </p>

        <div className="mt-10">
          {project.status === "pending" || project.status === "analyzing" ? (
            <ProcessingView
              projectId={project.id}
              status={project.status}
              modalJobId={project.modal_job_id ?? null}
            />
          ) : project.status === "awaiting_selection" ? (
            <SelectionView projectId={project.id} />
          ) : project.status === "rendering" ? (
            <RenderingView projectId={project.id} />
          ) : project.status === "done" ? (
            <DoneView projectId={project.id} />
          ) : (
            <FailedView message={project.error_message} />
          )}
        </div>
      </main>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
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
      className={`rounded-full px-3 py-1 text-xs font-medium ${
        styles[status] ?? "bg-zinc-800 text-zinc-300"
      }`}
    >
      {status.replace("_", " ")}
    </span>
  );
}

function ProcessingView({
  projectId,
  status,
  modalJobId,
}: {
  projectId: string;
  status: string;
  modalJobId: string | null;
}) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-8 text-center">
      <h2 className="text-xl font-semibold">
        {status === "pending"
          ? "Queued for processing"
          : "Transcribing + finding clips…"}
      </h2>
      <p className="mt-2 text-zinc-400">
        Usually takes 5-15 minutes for a one-hour video.
      </p>

      {status === "pending" && !modalJobId ? (
        <AutoTrigger projectId={projectId} />
      ) : null}

      {status === "pending" ? (
        <form
          action={async () => {
            "use server";
            await retryAnalyze(projectId, { force: true });
          }}
          className="mt-6 inline-block"
        >
          <button
            type="submit"
            className="rounded-md bg-indigo-500 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-400"
          >
            Retry / kick the worker
          </button>
          <p className="mt-2 text-xs text-zinc-500">
            If the page still shows &ldquo;pending&rdquo; after a minute, click this.
          </p>
        </form>
      ) : null}

      {process.env.NODE_ENV !== "production" ? (
        <form
          action={async () => {
            "use server";
            await devSimulateAnalyze(projectId);
          }}
          className="mt-8 inline-block rounded border border-amber-700 bg-amber-950/30 p-3"
        >
          <p className="mb-2 text-xs text-amber-300">
            DEV ONLY · skip the worker and write fake clips
          </p>
          <button
            type="submit"
            className="rounded bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-500"
          >
            Simulate analyze
          </button>
        </form>
      ) : null}
    </div>
  );
}

async function SelectionView({ projectId }: { projectId: string }) {
  const supabase = await createClient();
  const { data: clips } = await supabase
    .from("clips")
    .select(
      "id, candidate_index, title, start_seconds, end_seconds, speaker_label, transcript_excerpt, pull_quote, selected, caption_x, caption_instagram, caption_youtube, caption_linkedin",
    )
    .eq("project_id", projectId)
    .order("candidate_index");

  if (!clips || clips.length === 0) {
    return (
      <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-8 text-center text-zinc-400">
        No clips found.
      </div>
    );
  }

  return (
    <div>
      <h2 className="text-xl font-semibold">{clips.length} clip candidates</h2>
      <p className="mt-1 text-sm text-zinc-400">
        Tick the ones you want to ship. Then hit render.
      </p>
      <div className="mt-6">
        <ClipsPicker clips={clips as ClipRow[]} projectId={projectId} />
      </div>
    </div>
  );
}

async function RenderingView({ projectId }: { projectId: string }) {
  const supabase = await createClient();
  const { data: selected } = await supabase
    .from("clips")
    .select("id, render_status")
    .eq("project_id", projectId)
    .eq("selected", true);

  const total = selected?.length ?? 0;
  const done = selected?.filter((c) => c.render_status === "done").length ?? 0;
  const failed =
    selected?.filter((c) => c.render_status === "failed").length ?? 0;

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-8 text-center">
      <h2 className="text-xl font-semibold">Rendering clips…</h2>
      <p className="mt-2 text-zinc-400">
        {done} of {total} finished
        {failed > 0 ? ` · ${failed} failed` : ""}
      </p>
      <div className="mx-auto mt-6 h-2 w-64 overflow-hidden rounded-full bg-zinc-800">
        <div
          className="h-full bg-indigo-500 transition-all"
          style={{ width: `${total > 0 ? (done / total) * 100 : 0}%` }}
        />
      </div>
      <p className="mt-6 text-xs text-zinc-500">
        Each clip takes about 1-2 minutes. This page auto-refreshes when done —
        or you can refresh manually.
      </p>
    </div>
  );
}

async function DoneView({ projectId }: { projectId: string }) {
  const supabase = await createClient();
  const { data: clips } = await supabase
    .from("clips")
    .select(
      "id, candidate_index, title, start_seconds, end_seconds, speaker_label, aspect_ratio, render_status, caption_x, error_message",
    )
    .eq("project_id", projectId)
    .eq("selected", true)
    .order("candidate_index");

  if (!clips || clips.length === 0) {
    return (
      <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-8 text-center text-zinc-400">
        No clips.
      </div>
    );
  }

  const ready = clips.filter((c) => c.render_status === "done").length;
  const failed = clips.filter((c) => c.render_status === "failed").length;

  return (
    <div>
      <h2 className="text-xl font-semibold">
        {ready} clip{ready === 1 ? "" : "s"} ready to ship
      </h2>
      <p className="mt-1 text-sm text-zinc-400">
        Download each MP4 and grab the caption text.
        {failed > 0 ? ` (${failed} failed to render.)` : ""}
      </p>
      <div className="mt-6">
        <ClipLibrary clips={clips as LibraryClip[]} />
      </div>
    </div>
  );
}

function FailedView({ message }: { message: string | null }) {
  return (
    <div className="rounded-lg border border-red-900 bg-red-950/20 p-8 text-center">
      <h2 className="text-lg font-semibold text-red-300">Processing failed</h2>
      <p className="mt-2 text-sm text-red-400">
        {message || "Unknown error. Try again or contact support."}
      </p>
    </div>
  );
}
