import Link from "next/link";

export default function Home() {
  return (
    <div className="flex min-h-screen flex-col bg-black text-white">
      <header className="flex items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2 font-semibold">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-indigo-500 font-bold">
            C
          </div>
          Clip Engine
        </div>
        <nav className="flex items-center gap-4 text-sm">
          <Link href="/login" className="text-zinc-300 hover:text-white">
            Log in
          </Link>
          <Link
            href="/signup"
            className="rounded-md bg-indigo-500 px-4 py-2 font-medium hover:bg-indigo-400"
          >
            Start free
          </Link>
        </nav>
      </header>

      <main className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <h1 className="max-w-3xl text-5xl font-bold leading-tight tracking-tight sm:text-6xl">
          Turn a podcast into 20 clips
          <span className="block text-indigo-400">in 10 minutes.</span>
        </h1>
        <p className="mt-6 max-w-xl text-lg text-zinc-400">
          Paste a YouTube link or upload a video. Get branded, ready-to-post
          clips for X, Instagram, YouTube Shorts, and LinkedIn — without paying
          editors.
        </p>
        <div className="mt-10 flex gap-3">
          <Link
            href="/signup"
            className="rounded-md bg-indigo-500 px-6 py-3 font-medium hover:bg-indigo-400"
          >
            Start free — no credit card
          </Link>
          <a
            href="#how"
            className="rounded-md border border-zinc-700 px-6 py-3 font-medium hover:border-zinc-500"
          >
            See how it works
          </a>
        </div>
      </main>

      <footer className="px-6 py-6 text-center text-xs text-zinc-500">
        Built for creators who'd rather make content than edit it.
      </footer>
    </div>
  );
}
