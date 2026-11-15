import Link from "next/link";
import { redirect } from "next/navigation";

import { logout } from "@/app/actions/auth";
import { listIncomingEpisodes } from "@/app/actions/incoming";
import { IncomingBoard } from "@/components/incoming-board";
import { createClient } from "@/lib/supabase/server";

/**
 * Triage queue: every new episode the poller has found across your
 * watched feeds, waiting for a one-click Analyze / Skip decision.
 */
export default async function IncomingPage() {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) redirect("/login");

  const episodes = await listIncomingEpisodes({
    status: ["new", "analyzing"],
    limit: 50,
  });
  const newCount = episodes.filter((e) => e.status === "new").length;
  const analyzingCount = episodes.filter((e) => e.status === "analyzing").length;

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
          <Link href="/watchlist" className="text-zinc-400 hover:text-white">
            Watchlist
          </Link>
          <Link href="/dashboard" className="text-zinc-400 hover:text-white">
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

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">Incoming</h1>
            <p className="mt-2 max-w-2xl text-sm text-zinc-400">
              New episodes the poller has pulled from your watched feeds.
              Pick the ones worth clipping. The rest you can skip in one
              click — no analyze cost.
            </p>
            <p className="mt-3 font-mono text-[11px] text-zinc-600">
              {newCount} new · {analyzingCount} analyzing
            </p>
          </div>
        </div>

        <IncomingBoard initial={episodes} />
      </main>
    </div>
  );
}
