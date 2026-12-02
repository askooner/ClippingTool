import Link from "next/link";
import { notFound } from "next/navigation";

import { getPublicClipShare } from "@/app/actions/projects";
import { VideoPlayer } from "@/components/video-player";

export default async function PublicClipPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const res = await getPublicClipShare(id);
  if (!res.ok || !res.clip) notFound();
  const clip = res.clip;
  const duration = clip.end_seconds - clip.start_seconds;

  return (
    <div className="flex min-h-screen flex-col bg-black text-white">
      <header className="flex items-center justify-between border-b border-ce-rule px-4 py-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-ce-ink font-bold text-ce-bg">
            C
          </div>
          Clip Engine
        </Link>
        <Link
          href="/signup"
          className="rounded-md bg-ce-ink px-3 py-1.5 text-sm font-medium text-ce-bg hover:bg-ce-ink-hover"
        >
          Try it
        </Link>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
        {clip.projectTitle ? (
          <p className="text-xs font-medium uppercase tracking-wider text-ce-ink">
            From {clip.projectTitle}
          </p>
        ) : null}
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          {clip.title}
        </h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <MetaChip label={formatDuration(duration)} />
          {clip.aspect_ratio ? <MetaChip label={clip.aspect_ratio} /> : null}
          {clip.speaker_label ? <MetaChip label={clip.speaker_label} /> : null}
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(280px,420px)_1fr]">
          <div>
            <VideoPlayer src={clip.videoUrl} />
          </div>
          {clip.caption_x ? (
            <div className="rounded-md border border-ce-rule bg-ce-surface p-4">
              <div className="text-[11px] font-medium uppercase tracking-wide text-ce-ink-3">
                Caption
              </div>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-ce-ink">
                {clip.caption_x}
              </p>
            </div>
          ) : null}
        </div>

        <div className="mt-10 rounded-[10px] border border-ce-rule bg-ce-surface p-5 text-sm text-ce-ink-2">
          <span className="font-semibold text-white">Made with Clip Engine.</span>{" "}
          Turn an hour of long-form video into a week of postable clips.{" "}
          <Link href="/" className="text-ce-ink hover:text-ce-ink">
            See how it works →
          </Link>
        </div>
      </main>
    </div>
  );
}

function MetaChip({ label }: { label: string }) {
  return (
    <span className="rounded border border-ce-rule bg-ce-surface px-2 py-0.5 text-ce-ink-2">
      {label}
    </span>
  );
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  if (m === 0) return `${s}s`;
  return `${m}m ${s}s`;
}
