import Link from "next/link";
import { redirect } from "next/navigation";

import { logout } from "@/app/actions/auth";
import { listWatchedFeeds } from "@/app/actions/watchlist";
import { WatchlistManager } from "@/components/watchlist-manager";
import { createClient } from "@/lib/supabase/server";

/**
 * Slice 1 of the auto-watchlist flow. User curates a list of YouTube
 * channels here; later slices (poller + incoming queue) consume the
 * `active` entries to find new episodes without the user pasting
 * URLs.
 */
export default async function WatchlistPage() {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) redirect("/login");

  const feeds = await listWatchedFeeds();
  const active = feeds.filter((f) => f.active).length;

  return (
    <div className="flex min-h-screen flex-col bg-black text-white">
      <header className="flex items-center justify-between border-b border-zinc-900 px-4 py-4 sm:px-6">
        <Link href="/dashboard" className="flex items-center gap-2 font-semibold">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-indigo-500 font-bold">
            C
          </div>
          Clip Engine
        </Link>
        <div className="flex items-center gap-3 text-sm">
          <Link href="/incoming" className="text-zinc-400 hover:text-white">
            Incoming
          </Link>
          <Link
            href="/dashboard"
            className="text-zinc-400 hover:text-white"
          >
            ← Dashboard
          </Link>
          <form action={logout}>
            <button
              type="submit"
              className="rounded-md border border-zinc-700 px-3 py-1.5 hover:border-zinc-500"
            >
              Log out
            </button>
          </form>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <div className="mb-8">
          <h1 className="text-3xl font-semibold tracking-tight">Watchlist</h1>
          <p className="mt-2 max-w-2xl text-sm text-zinc-400">
            Shows the engine monitors. When a new episode drops from an
            active feed, it&rsquo;ll appear in your Incoming queue for
            you to triage — one click to analyze, one to skip. (Incoming
            + the poller ship next; this page sets up the sources.)
          </p>
          <p className="mt-3 font-mono text-[11px] text-zinc-600">
            {active} active · {feeds.length - active} paused
          </p>
        </div>

        <WatchlistManager initialFeeds={feeds} />
      </main>
    </div>
  );
}
