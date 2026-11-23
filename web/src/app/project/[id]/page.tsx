import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import {
  getSignedUrlsForProject,
  retryAnalyze,
} from "@/app/actions/projects";
import { AnalyzeProgress } from "@/components/analyze-progress";
import { RenderProgress } from "@/components/render-progress";
import { ShortcutsHelp } from "@/components/shortcuts-help";
import { AutoPoller } from "@/components/auto-poller";
import { AutoTrigger } from "@/components/auto-trigger";
import { ClipsBoard, type BoardClip } from "@/components/clips-board";
import { ProjectClipLengthPicker } from "@/components/clip-length-picker";
import { ReanalyzeButton } from "@/components/reanalyze-button";
import type { ClipLengthPref } from "@/lib/clip-limits";
import { RetryAnalyzeButton } from "@/components/retry-analyze-button";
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
      <header className="flex items-center justify-between border-b border-zinc-900 px-4 py-4 sm:px-6">
        <Link href="/dashboard" className="flex items-center gap-2 font-semibold">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-indigo-500 font-bold">
            C
          </div>
          Clip Engine
        </Link>
        <div className="flex items-center gap-3">
          <ShortcutsHelp />
          <Link
            href="/dashboard"
            className="text-sm text-zinc-400 hover:text-white"
          >
            ← Back to dashboard
          </Link>
        </div>
      </header>

      <AutoPoller status={project.status} />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-8 sm:py-12">
        <div className="mb-10 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="min-w-0 truncate text-2xl font-semibold tracking-tight sm:text-3xl">
              {project.title || "Untitled project"}
            </h1>
            <p className="mt-1 truncate font-mono text-[11px] text-zinc-600">
              {project.source_ref}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-3">
            <ProjectClipLengthPicker
              projectId={project.id}
              initial={(project.clip_length_pref as ClipLengthPref) ?? "any"}
              disabled={project.status === "analyzing"}
            />
            {(project.status === "awaiting_selection" ||
              project.status === "done" ||
              project.status === "failed") ? (
              <ReanalyzeButton projectId={project.id} />
            ) : null}
            <StatusBadge status={project.status} />
          </div>
        </div>

        <div>
          {project.status === "pending" || project.status === "analyzing" ? (
            <ProcessingView
              projectId={project.id}
              status={project.status}
              modalJobId={project.modal_job_id ?? null}
              analyzeStage={project.analyze_stage ?? null}
              analyzeStagePct={project.analyze_stage_pct ?? 0}
              analyzeStartedAt={project.analyze_started_at ?? null}
              durationSecs={project.duration_secs ?? null}
            />
          ) : project.status === "rendering" ? (
            <RenderingView projectId={project.id} />
          ) : project.status === "awaiting_selection" ||
            project.status === "done" ? (
            <BoardView projectId={project.id} />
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
  analyzeStage,
  analyzeStagePct,
  analyzeStartedAt,
  durationSecs,
}: {
  projectId: string;
  status: string;
  modalJobId: string | null;
  analyzeStage: string | null;
  analyzeStagePct: number;
  analyzeStartedAt: string | null;
  durationSecs: number | null;
}) {
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-6">
      <AnalyzeProgress
        status={status}
        stage={analyzeStage}
        stagePct={analyzeStagePct}
        startedAt={analyzeStartedAt}
        durationSecs={durationSecs}
      />

      {status === "pending" && !modalJobId ? (
        <AutoTrigger projectId={projectId} />
      ) : null}

      {status === "pending" ? (
        <RetryAnalyzeButton projectId={projectId} startedAt={analyzeStartedAt} />
      ) : null}
    </div>
  );
}

async function BoardView({ projectId }: { projectId: string }) {
  const supabase = await createClient();
  const base =
    "id, candidate_index, title, start_seconds, end_seconds, speaker_label, transcript_excerpt, transcript_raw, transcript_segments, pull_quote, selected, aspect_ratio, caption_style, style_locked, render_status, error_message, boundary_flag, caption_x, caption_instagram, caption_youtube, caption_linkedin";
  const withGuide = await supabase
    .from("clips")
    .select(`${base}, caption_hooks, caption_notes`)
    .eq("project_id", projectId)
    .order("candidate_index");
  // Falls back if migration 0019 (caption_hooks/notes) isn't applied.
  const clips = withGuide.error
    ? (
        await supabase
          .from("clips")
          .select(base)
          .eq("project_id", projectId)
          .order("candidate_index")
      ).data
    : withGuide.data;

  if (!clips || clips.length === 0) {
    return (
      <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-8 text-center text-zinc-400">
        No clips found.
      </div>
    );
  }

  const signedUrls = await getSignedUrlsForProject(projectId);

  return (
    <ClipsBoard
      clips={clips as BoardClip[]}
      projectId={projectId}
      signedUrls={signedUrls}
    />
  );
}

async function RenderingView({ projectId }: { projectId: string }) {
  const supabase = await createClient();
  const { data: selected } = await supabase
    .from("clips")
    .select("id, candidate_index, title, render_status")
    .eq("project_id", projectId)
    .eq("selected", true)
    .order("candidate_index");

  const clips = selected ?? [];
  return (
    <RenderProgress
      projectId={projectId}
      clips={clips.map((c) => ({
        id: c.id,
        index: c.candidate_index,
        title: c.title,
        status: c.render_status,
      }))}
    />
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
