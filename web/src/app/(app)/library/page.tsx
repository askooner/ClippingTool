import Link from "next/link";

import { backfillUrlProjectMeta } from "@/app/actions/projects";
import { Page } from "@/components/app-shell";
import { DashboardGrid, type DashProject } from "@/components/dashboard-grid";
import { createClient } from "@/lib/supabase/server";
import { btn } from "@/lib/ui";

export default async function LibraryPage() {
  const sb = await createClient();

  const { data: projects } = await sb
    .from("projects")
    .select(
      "id, title, status, source_kind, source_ref, thumbnail_url, created_at, analyze_stage, analyze_stage_pct, analyze_stage_started_at, duration_secs, clips(id, render_status, selected)",
    )
    .order("created_at", { ascending: false })
    .limit(100);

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

  const ready = rows.reduce(
    (acc, r) => acc + (r.clips?.filter((c) => c.render_status === "done").length ?? 0),
    0,
  );
  const toReview = rows.filter((r) => r.status === "awaiting_selection").length;

  return (
    <Page
      title="Library"
      subtitle={
        rows.length === 0 ? (
          "Every episode you clip lives here."
        ) : (
          <>
            {rows.length} episode{rows.length === 1 ? "" : "s"}
            {toReview ? (
              <>
                {" "}
                · <span className="text-amber-300">{toReview} to review</span>
              </>
            ) : null}
            {ready ? (
              <>
                {" "}
                · <span className="text-emerald-300">{ready} clip{ready === 1 ? "" : "s"} ready</span>
              </>
            ) : null}
          </>
        )
      }
      actions={
        <Link href="/home#new" className={btn.primaryM}>
          + New clips
        </Link>
      }
    >
      {rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-800 p-12 text-center">
          <p className="text-[15px] text-zinc-300">No episodes yet.</p>
          <p className="mt-1 text-sm text-zinc-500">
            Paste a YouTube link on Home and your first episode lands here.
          </p>
          <Link href="/home#new" className={`${btn.primaryM} mt-6`}>
            Paste a link
          </Link>
        </div>
      ) : (
        <DashboardGrid projects={rows} />
      )}
    </Page>
  );
}
