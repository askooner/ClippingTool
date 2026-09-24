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
      <header className="flex items-center justify-between border-b border-zinc-900 px-4 py-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-indigo-500 font-bold">
            C
          </div>
          Clip Engine
        </Link>
        <Link
          href="/signup"
          className="rounded-md bg-indigo-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-400"
        >
          Try it
        </Link>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
        {clip.projectTitle ? (
          <p className="text-xs font-medium uppercase tracking-wider text-indigo-400">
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
            <div className="rounded-md border border-zinc-800 bg-zinc-950 p-4">
              <div className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">
                Caption
              </div>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-zinc-200">
                {clip.caption_x}
              </p>
            </div>
          ) : null}
        </div>

        <div className="mt-10 rounded-xl border border-zinc-800 bg-zinc-950 p-5 text-sm text-zinc-400">
          <span className="font-semibold text-white">Made with Clip Engine.</span>{" "}
          Turn an hour of long-form video into a week of postable clips.{" "}
          <Link href="/" className="text-indigo-300 hover:text-indigo-200">
            See how it works →
          </Link>
        </div>
      </main>
    </div>
  );
}

function MetaChip({ label }: { label: string }) {
  return (
    <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-zinc-400">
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
