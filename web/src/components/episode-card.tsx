import Link from "next/link";

import { Frame } from "@/components/mono/frame";

import { overallProgress } from "@/lib/progress";
import { projectStatus, TONE_OVERLAY, TONE_GLYPH } from "@/lib/status";
import { FadeImg } from "@/components/mono/fade-img";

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
      className="group flex min-w-0 flex-col overflow-hidden rounded-[10px] border border-ce-rule bg-ce-surface transition hover:border-ce-rule-strong focus-visible:outline-2 focus-visible:outline-ce-ink"
    >
      <Frame ratio="16 / 9" className="m-2 mb-0">
        {p.thumbnail_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <FadeImg src={p.thumbnail_url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
        ) : null}
        <span
          className={`absolute right-3 top-3 rounded-[2px] px-2 py-1 ${TONE_OVERLAY[st.tone]}`}
        >
          <span aria-hidden className={`mr-1.5 inline-block ${st.tone === "work" ? "ce-spin" : ""}`}>{TONE_GLYPH[st.tone]}</span>{st.label}
        </span>
        {pct ? (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-black/50">
            <div className="h-full bg-ce-ink" style={{ width: `${pct}%` }} />
          </div>
        ) : null}
      </Frame>
      <div className="flex flex-col gap-1 p-4">
        <div className="line-clamp-2 text-[15px] font-semibold leading-snug text-ce-ink">
          {p.title || "Untitled episode"}
        </div>
        {hint ? <div className="text-[13px] text-ce-ink-3">{hint}</div> : null}
      </div>
    </Link>
  );
}
