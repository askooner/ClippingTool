import Link from "next/link";

import { overallProgress } from "@/lib/progress";
import { projectStatus, TONE_OVERLAY } from "@/lib/status";

export type EpisodeLite = {
  id: string;
  title: string | null;
  status: string;
  source_ref: string;
  thumbnail_url: string | null;
  created_at: string;
  analyze_stage?: string | null;
  analyze_stage_pct?: number | null;
  analyze_stage_started_at?: string | null;
  duration_secs?: number | null;
  error_message?: string | null;
  clips: Array<{ id: string; render_status: string; selected?: boolean }> | null;
};

/** Compact episode card for Home's lists. Whole card is the link. */
export function EpisodeCard({ p, hint }: { p: EpisodeLite; hint?: string }) {
  const pct =
    p.status === "analyzing"
      ? overallProgress({
          stage: p.analyze_stage,
          stagePct: p.analyze_stage_pct,
          stageStartedAt: p.analyze_stage_started_at,
          durationSecs: p.duration_secs,
        })
      : null;
  const st = projectStatus(p.status, p.clips ?? [], pct);
  return (
    <Link
      href={`/project/${p.id}`}
      className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 transition hover:-translate-y-0.5 hover:border-zinc-600 focus-visible:outline-2 focus-visible:outline-indigo-400"
    >
      <div className="relative aspect-video bg-zinc-900">
        {p.thumbnail_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.thumbnail_url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
        <span
          className={`absolute right-3 top-3 rounded-full px-2.5 py-1 text-[11px] font-semibold shadow-sm ${TONE_OVERLAY[st.tone]}`}
        >
          {st.label}
        </span>
        {pct ? (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-black/50">
            <div className="h-full bg-indigo-400" style={{ width: `${pct}%` }} />
          </div>
        ) : null}
      </div>
      <div className="flex flex-col gap-1 p-4">
        <div className="line-clamp-2 text-[15px] font-semibold leading-snug text-white group-hover:text-indigo-100">
          {p.title || "Untitled episode"}
        </div>
        {hint ? <div className="text-[13px] text-zinc-500">{hint}</div> : null}
      </div>
    </Link>
  );
}
