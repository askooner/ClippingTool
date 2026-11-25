import Link from "next/link";

import { getPreferences } from "@/app/actions/preferences";
import { AutoPoller } from "@/components/auto-poller";
import { EpisodeCard, type EpisodeLite } from "@/components/episode-card";
import { NewClipsComposer } from "@/components/new-clips-composer";
import { createClient } from "@/lib/supabase/server";

export default async function HomePage() {
  const sb = await createClient();
  const [{ data }, prefs] = await Promise.all([
    sb
      .from("projects")
      .select(
        "id, title, status, source_ref, thumbnail_url, created_at, analyze_stage, analyze_stage_pct, analyze_stage_started_at, duration_secs, error_message, clips(id, render_status, selected)",
      )
      .order("created_at", { ascending: false })
      .limit(40),
    getPreferences(),
  ]);
  const projects = (data ?? []) as EpisodeLite[];

  const needsYou = projects.filter(
    (p) =>
      p.status === "failed" ||
      (p.status === "awaiting_selection" &&
        !(p.clips ?? []).some((c) => c.render_status === "done")),
  );
  const inProgress = projects.filter((p) =>
    ["pending", "analyzing", "rendering"].includes(p.status),
  );
  const shown = new Set([...needsYou, ...inProgress].map((p) => p.id));
  const recent = projects.filter((p) => !shown.has(p.id)).slice(0, 3);
  const firstRun = projects.length === 0;

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 pb-24 pt-10 sm:px-8 sm:pt-14">
      {/* Keep progress live while anything is running. */}
      <AutoPoller status={inProgress.length ? "rendering" : "idle"} />

      <div className="mx-auto max-w-3xl">
        <h1 className="text-balance text-[28px] font-semibold leading-tight tracking-tight sm:text-[32px]">
          Turn a long video into clips
        </h1>
        <p className="mb-6 mt-2 text-[15px] text-zinc-400">
          Paste a YouTube link or drop a video file. We find the moments worth posting and write the captions.
        </p>
        <NewClipsComposer defaultClipLength={prefs.default_clip_length} />
      </div>

      {firstRun ? (
        <ol className="mx-auto mt-12 grid max-w-3xl gap-3 sm:grid-cols-3">
          {[
            ["Paste a link", "Any YouTube interview or podcast, or your own file."],
            ["Pick the best clips", "We transcribe it, find the moments, and write a caption for each."],
            ["Download or post", "Render with your style, then download or send to Typefully."],
          ].map(([t, d], i) => (
            <li key={t} className="flex flex-col gap-1 rounded-2xl border border-zinc-800 p-4">
              <span className="text-xs font-medium text-indigo-300">Step {i + 1}</span>
              <span className="text-[15px] font-semibold">{t}</span>
              <span className="text-[13px] text-zinc-400">{d}</span>
            </li>
          ))}
        </ol>
      ) : null}

      {needsYou.length ? (
        <HomeSection title="Needs you" count={needsYou.length}>
          {needsYou.slice(0, 6).map((p) => (
            <EpisodeCard
              key={p.id}
              p={p}
              hint={p.status === "failed" ? "Open it to retry. The transcript is saved, so a retry costs little." : "Pick the clips you want rendered."}
            />
          ))}
        </HomeSection>
      ) : null}

      {inProgress.length ? (
        <HomeSection title="In progress" count={inProgress.length}>
          {inProgress.map((p) => (
            <EpisodeCard key={p.id} p={p} hint="You can leave. It keeps going without you." />
          ))}
        </HomeSection>
      ) : null}

      {recent.length ? (
        <HomeSection
          title="Recent"
          action={
            <Link href="/library" className="text-[13px] text-zinc-400 hover:text-white">
              See all in Library →
            </Link>
          }
        >
          {recent.map((p) => (
            <EpisodeCard key={p.id} p={p} />
          ))}
        </HomeSection>
      ) : null}
    </div>
  );
}

function HomeSection({
  title,
  count,
  action,
  children,
}: {
  title: string;
  count?: number;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-14">
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h2 className="text-lg font-semibold">
          {title}
          {count ? <span className="ml-2 text-sm font-normal text-zinc-500">{count}</span> : null}
        </h2>
        {action}
      </div>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </section>
  );
}
