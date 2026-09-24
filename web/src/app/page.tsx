import Link from "next/link";
import { redirect } from "next/navigation";

import { LandingDemo } from "@/components/landing-demo";
import { createClient } from "@/lib/supabase/server";

export default async function RootPage() {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();

  // Logged-in users skip the landing and go straight to their work.
  if (user) redirect("/dashboard");

  return (
    <div className="flex min-h-screen flex-col bg-black text-white">
      <SiteHeader loggedIn={false} />

      <main className="flex-1">
        <Hero />
        <HowItWorks />
        <WhatYouGet />
        <PricingTeaser />
        <Cta />
      </main>

      <SiteFooter />
    </div>
  );
}

function SiteHeader({ loggedIn }: { loggedIn: boolean }) {
  return (
    <header className="flex items-center justify-between border-b border-zinc-900 px-6 py-4">
      <Link href="/" className="flex items-center gap-2 font-semibold">
        <div className="flex h-8 w-8 items-center justify-center rounded-md bg-indigo-500 font-bold">
          C
        </div>
        Clip Engine
      </Link>
      <nav className="flex items-center gap-4 text-sm">
        <Link href="/pricing" className="text-zinc-400 hover:text-white">
          Pricing
        </Link>
        {loggedIn ? (
          <Link
            href="/dashboard"
            className="rounded-md bg-indigo-500 px-3 py-1.5 font-medium text-white hover:bg-indigo-400"
          >
            Dashboard
          </Link>
        ) : (
          <>
            <Link href="/login" className="text-zinc-400 hover:text-white">
              Log in
            </Link>
            <Link
              href="/signup"
              className="rounded-md bg-indigo-500 px-3 py-1.5 font-medium text-white hover:bg-indigo-400"
            >
              Get started
            </Link>
          </>
        )}
      </nav>
    </header>
  );
}

function Hero() {
  return (
    <section className="mx-auto w-full max-w-5xl px-6 pt-24 pb-16 text-center">
      <div className="mx-auto mb-6 inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-950 px-3 py-1 text-xs text-zinc-400">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
        Private beta · invite-only
      </div>
      <h1 className="text-5xl font-semibold leading-[1.05] tracking-tight md:text-6xl">
        Turn an hour of video
        <br />
        into a week of posts.
      </h1>
      <p className="mx-auto mt-6 max-w-2xl text-lg text-zinc-400">
        Paste a YouTube link or upload a file. Clip Engine transcribes,
        picks the sharpest 60–90&nbsp;second moments, drafts captions in
        your voice, and burns everything into ready-to-post 1080p MP4s.
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/signup"
          className="rounded-md bg-indigo-500 px-5 py-3 text-sm font-medium text-white shadow-lg transition hover:bg-indigo-400"
        >
          Start clipping →
        </Link>
        <Link
          href="/pricing"
          className="rounded-md border border-zinc-700 px-5 py-3 text-sm font-medium text-zinc-200 transition hover:border-zinc-500"
        >
          See pricing
        </Link>
      </div>
      <p className="mt-4 text-xs text-zinc-600">
        Analyze a 60-min podcast in ~10 min · 15–25 clip candidates per project
      </p>

      <div className="mt-14">
        <LandingDemo />
      </div>
    </section>
  );
}

function HowItWorks() {
  const steps = [
    {
      n: "01",
      title: "Drop a source",
      body: "Paste a YouTube URL, upload an MP4 up to 5 GB, or point us at any direct video link. That's the whole input.",
    },
    {
      n: "02",
      title: "AI picks the moments",
      body: "Whisper transcribes on GPU. Claude reads the transcript, picks 15–25 clip-worthy passages, and drafts a caption per platform for each.",
    },
    {
      n: "03",
      title: "Style + render",
      body: "Tick the ones you want, tune font, size, color, position. Get true 1080p MP4s with burned captions, ready to post.",
    },
  ];
  return (
    <section className="border-t border-zinc-900 bg-zinc-950/40 py-20">
      <div className="mx-auto w-full max-w-5xl px-6">
        <div className="mb-10">
          <p className="text-xs font-medium uppercase tracking-wider text-indigo-400">
            How it works
          </p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight">
            Long video in, short posts out. Three steps.
          </h2>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {steps.map((s) => (
            <div
              key={s.n}
              className="rounded-xl border border-zinc-800 bg-zinc-950 p-6"
            >
              <div className="text-xs font-mono text-indigo-400">{s.n}</div>
              <div className="mt-3 text-lg font-semibold">{s.title}</div>
              <p className="mt-2 text-sm text-zinc-400">{s.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function WhatYouGet() {
  const items = [
    {
      title: "True 1080p output",
      body: "Not 720p upscaled. We pull the source at 1080p per-clip only when you commit to rendering — bandwidth-efficient and higher fidelity than the competition.",
    },
    {
      title: "Per-platform captions",
      body: "X, Instagram, YouTube, LinkedIn — each rendered clip ships with a caption drafted in a founder-post voice, editable inline before you copy.",
    },
    {
      title: "Fidelity guard",
      body: "Every caption is checked against the actual whisper transcript for the clip. If Claude drifts, a warning pill flags it before you post.",
    },
    {
      title: "Style you control",
      body: "Anton, Inter, or plain sans. Any color for fill and outline. 40–320px caption sizes. Live preview updates instantly.",
    },
    {
      title: "Come back anytime",
      body: "Every candidate stays in your library forever. Render 3 today, come back next month and render 5 more from the same source — no re-analysis cost.",
    },
    {
      title: "Just captions, no watermark",
      body: "Your clip. Your caption. That's it burned into the frame.",
    },
  ];
  return (
    <section className="border-t border-zinc-900 py-20">
      <div className="mx-auto w-full max-w-5xl px-6">
        <div className="mb-10">
          <p className="text-xs font-medium uppercase tracking-wider text-indigo-400">
            What ships
          </p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight">
            Built for the person actually posting.
          </h2>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((it) => (
            <div
              key={it.title}
              className="rounded-xl border border-zinc-800 bg-zinc-950 p-6"
            >
              <div className="text-lg font-semibold text-white">{it.title}</div>
              <p className="mt-2 text-sm text-zinc-400">{it.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function PricingTeaser() {
  return (
    <section className="border-t border-zinc-900 bg-zinc-950/40 py-20">
      <div className="mx-auto w-full max-w-5xl px-6 text-center">
        <p className="text-xs font-medium uppercase tracking-wider text-indigo-400">
          Pricing
        </p>
        <h2 className="mt-2 text-3xl font-semibold tracking-tight">
          Free while we&rsquo;re in private beta.
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-sm text-zinc-400">
          Access is invite-only right now. No cards, no limits during the beta.
          Paid tiers land once the product hits public GA — see the plan.
        </p>
        <div className="mt-8 flex justify-center">
          <Link
            href="/pricing"
            className="rounded-md border border-zinc-700 px-5 py-2.5 text-sm font-medium text-zinc-200 transition hover:border-zinc-500"
          >
            See the plan →
          </Link>
        </div>
      </div>
    </section>
  );
}

function Cta() {
  return (
    <section className="border-t border-zinc-900 py-24 text-center">
      <div className="mx-auto w-full max-w-2xl px-6">
        <h2 className="text-3xl font-semibold tracking-tight">
          Ready to skip the editor?
        </h2>
        <p className="mt-3 text-zinc-400">
          Sign up, paste a link, get your first batch of clips in about ten
          minutes.
        </p>
        <Link
          href="/signup"
          className="mt-8 inline-block rounded-md bg-indigo-500 px-6 py-3 font-medium text-white shadow-lg transition hover:bg-indigo-400"
        >
          Start clipping →
        </Link>
      </div>
    </section>
  );
}

function SiteFooter() {
  return (
    <footer className="border-t border-zinc-900 px-6 py-8 text-xs text-zinc-600">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3">
        <div>Clip Engine · private beta</div>
        <div className="flex items-center gap-4">
          <Link href="/pricing" className="hover:text-zinc-300">
            Pricing
          </Link>
          <Link href="/login" className="hover:text-zinc-300">
            Log in
          </Link>
        </div>
      </div>
    </footer>
  );
}
