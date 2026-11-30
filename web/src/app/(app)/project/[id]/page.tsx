import Link from "next/link";

import { FilmEdge } from "@/components/mono/film-edge";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { getSignedUrlsForProject } from "@/app/actions/projects";
import { getPreferences } from "@/app/actions/preferences";
import { AutoPoller } from "@/components/auto-poller";
import { AutoTrigger } from "@/components/auto-trigger";
import { ClipsBoard, type BoardClip } from "@/components/clips-board";
import { ProcessingCard } from "@/components/processing-card";
import { ProjectOptions } from "@/components/project-options";
import { ReanalyzeButton } from "@/components/reanalyze-button";
import { RetryAnalyzeButton } from "@/components/retry-analyze-button";
import { ShortcutsHelp } from "@/components/shortcuts-help";
import type { ClipLengthPref } from "@/lib/clip-limits";
import { overallProgress } from "@/lib/progress";
import { projectStatus, TONE_CLASSES, TONE_GLYPH } from "@/lib/status";
import { createClient } from "@/lib/supabase/server";

export default async function ProjectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();

  const { data: project } = await supabase
    .from("projects")
    .select("*")
    .eq("id", id)
    .single();
  if (!project) notFound();

  const { data: clipStates } = await supabase
    .from("clips")
    .select("id, render_status, selected")
    .eq("project_id", id);
  const st = projectStatus(
    project.status,
    clipStates ?? [],
    overallProgress({
      stage: project.analyze_stage,
      stagePct: project.analyze_stage_pct,
      stageStartedAt: project.analyze_stage_started_at,
      durationSecs: project.duration_secs,
    }),
  );
  const processing = project.status === "pending" || project.status === "analyzing";
  const showBoard =
    project.status === "awaiting_selection" ||
    project.status === "done" ||
    project.status === "rendering";
  const sourceLabel =
    project.source_kind === "youtube_url" ? "YouTube" : "Uploaded file";

  return (
    <div data-register="quiet" className="isolate mx-auto w-full max-w-[1280px] px-4 pb-6 pt-6 sm:px-8 sm:pt-8">
      <AutoPoller status={project.status} />

      <FilmEdge />
      <div className="mb-8 mt-3 flex flex-wrap items-start justify-between gap-4 border-b border-ce-rule pb-6">
        <div className="min-w-0 flex-1">
          <Link href="/library" className="text-[13px] text-ce-ink-3 hover:text-ce-ink-2">
            Library
          </Link>
          <span className="px-1.5 text-[13px] text-ce-ink-4">/</span>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h1 className="ce-title min-w-0 text-balance">
              {project.title || "Untitled episode"}
            </h1>
            <span className={`rounded-[6px] px-2 py-1 ${TONE_CLASSES[st.tone]}`}>
              <span aria-hidden className={`mr-1.5 inline-block ${st.tone === "work" ? "ce-spin" : ""}`}>{TONE_GLYPH[st.tone]}</span>{st.label}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {showBoard ? <ShortcutsHelp /> : null}
          <ProjectOptions
            projectId={project.id}
            clipLength={(project.clip_length_pref as ClipLengthPref) ?? "any"}
            canReanalyze={["awaiting_selection", "done", "failed"].includes(project.status)}
            disabled={processing}
          />
        </div>
      </div>

      {processing ? (
        <div className="mx-auto max-w-3xl">
          <ProcessingCard
            projectId={project.id}
            stageStartedAt={project.analyze_stage_started_at ?? null}
            status={project.status}
            stage={project.analyze_stage ?? null}
            stagePct={project.analyze_stage_pct ?? 0}
            startedAt={project.analyze_started_at ?? null}
            durationSecs={project.duration_secs ?? null}
            title={project.title || "Your video"}
            thumbnailUrl={project.thumbnail_url ?? null}
            sourceLabel={sourceLabel}
            footer={
              project.status === "pending" ? (
                <>
                  {!project.modal_job_id ? <AutoTrigger projectId={project.id} /> : null}
                  <RetryAnalyzeButton projectId={project.id} startedAt={project.analyze_started_at ?? null} />
                </>
              ) : null
            }
          />
        </div>
      ) : showBoard ? (
        <Suspense fallback={<BoardSkeleton />}>
          <BoardView projectId={project.id} episodeTitle={project.title ?? null} />
        </Suspense>
      ) : (
        <FailedView message={project.error_message} projectId={project.id} />
      )}
    </div>
  );
}

/** Shown while the clip list loads: rows on the left, player on the right. */
function BoardSkeleton() {
  return (
    <div aria-hidden className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div className="flex flex-col gap-1">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2 rounded-[10px] px-3 py-3">
            <div className="ce-pulse h-3.5 w-3/5 rounded-[3px] bg-ce-surface-2" />
            <div className="ce-pulse h-2.5 w-11/12 rounded-[3px] bg-ce-surface-2" />
            <div className="ce-pulse h-2.5 w-2/3 rounded-[3px] bg-ce-surface-2" />
          </div>
        ))}
      </div>
      <div className="hidden flex-col gap-3 rounded-[10px] border border-ce-rule bg-ce-surface p-4 lg:flex">
        <div className="ce-pulse aspect-video rounded-[3px] bg-ce-surface-2" />
        <div className="ce-pulse h-3 w-1/2 rounded-[3px] bg-ce-surface-2" />
        <div className="ce-pulse h-3 w-1/3 rounded-[3px] bg-ce-surface-2" />
        <div className="ce-pulse h-3 w-2/5 rounded-[3px] bg-ce-surface-2" />
      </div>
    </div>
  );
}

async function BoardView({ projectId, episodeTitle }: { projectId: string; episodeTitle?: string | null }) {
  const supabase = await createClient();
  const base =
    "id, candidate_index, title, start_seconds, end_seconds, speaker_label, transcript_excerpt, transcript_raw, transcript_segments, pull_quote, selected, aspect_ratio, caption_style, style_locked, render_status, error_message, boundary_flag, caption_x, caption_instagram, caption_youtube, caption_linkedin";
  const withGuide = await supabase
    .from("clips")
    .select(`${base}, caption_hooks, caption_notes, score, downloaded_at, posted_at`)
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
      <div className="rounded-[10px] border border-ce-rule p-12 text-center">
        <p className="text-[15px] text-ce-ink-2">No clips came out of this episode.</p>
        <p className="mt-1 text-sm text-ce-ink-3">
          Try Options → Find clips again, or pick a longer clip length.
        </p>
      </div>
    );
  }

  const [signedUrls, prefs] = await Promise.all([
    getSignedUrlsForProject(projectId),
    getPreferences(),
  ]);

  return (
    <ClipsBoard
      clips={clips as BoardClip[]}
      projectId={projectId}
      signedUrls={signedUrls}
      defaultStyle={prefs.default_style}
      episodeTitle={episodeTitle ?? null}
    />
  );
}

function FailedView({
  message,
  projectId,
}: {
  message: string | null;
  projectId: string;
}) {
  // Out of Anthropic credits isn't a glitch, and retrying won't help.
  const noCredits = /credit balance is too low/i.test(message ?? "");
  return (
    <div className="mx-auto max-w-2xl rounded-[10px] border border-ce-rule-strong bg-ce-surface-2 p-8">
      <h2 className="text-lg font-semibold text-ce-ink">
        {noCredits ? "Your Anthropic credits ran out" : <>We couldn&rsquo;t finish this episode</>}
      </h2>
      <p className="mt-2 text-sm text-ce-ink-2">
        {noCredits ? (
          <>
            The AI step needs Anthropic API credits.{" "}
            <a
              href="https://console.anthropic.com/settings/billing"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-white underline underline-offset-2"
            >
              Add credits
            </a>
            , then press Find clips again. The audio and transcript are saved, so you only pay for the AI step.
          </>
        ) : (
          "Try again. The audio and transcript are saved when they got that far, so a retry usually costs only the AI step."
        )}
      </p>
      <div className="mt-5">
        <ReanalyzeButton projectId={projectId} />
      </div>
      {message ? (
        <details className="mt-6 text-xs text-ce-ink-3">
          <summary className="cursor-pointer text-ce-ink-2">Technical details</summary>
          <pre className="mt-2 whitespace-pre-wrap break-all font-mono text-[11px] text-ce-ink-2">{message}</pre>
        </details>
      ) : null}
    </div>
  );
}
