import Link from "next/link";
import { redirect } from "next/navigation";

import { logout } from "@/app/actions/auth";
import { createClient } from "@/lib/supabase/server";

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: projects } = await supabase
    .from("projects")
    .select("id, title, status, source_kind, source_ref, created_at")
    .order("created_at", { ascending: false });

  return (
    <div className="flex min-h-screen flex-col bg-black text-white">
      <header className="flex items-center justify-between border-b border-zinc-900 px-6 py-4">
        <Link href="/dashboard" className="flex items-center gap-2 font-semibold">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-indigo-500 font-bold">
            C
          </div>
          Clip Engine
        </Link>
        <div className="flex items-center gap-4 text-sm">
          <span className="text-zinc-400">{user.email}</span>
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

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-12">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold">Projects</h1>
          <Link
            href="/project/new"
            className="rounded-md bg-indigo-500 px-4 py-2 text-sm font-medium hover:bg-indigo-400"
          >
            + New project
          </Link>
        </div>

        {!projects || projects.length === 0 ? (
          <EmptyState />
        ) : (
          <ul className="mt-8 grid gap-3">
            {projects.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/project/${p.id}`}
                  className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 p-4 transition hover:border-zinc-600"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">
                      {p.title || "Untitled project"}
                    </div>
                    <div className="mt-1 truncate text-xs text-zinc-500">
                      {p.source_kind === "youtube_url" ? "URL" : "Upload"} ·{" "}
                      {p.source_ref}
                    </div>
                  </div>
                  <span className="ml-4 rounded-full bg-zinc-800 px-2.5 py-1 text-xs text-zinc-300">
                    {p.status.replace("_", " ")}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="mt-12 rounded-lg border border-dashed border-zinc-800 p-12 text-center">
      <h2 className="text-lg font-semibold">No projects yet</h2>
      <p className="mt-2 text-sm text-zinc-400">
        Paste a video URL or upload a file to get your first batch of clips.
      </p>
      <Link
        href="/project/new"
        className="mt-6 inline-block rounded-md bg-indigo-500 px-5 py-2.5 font-medium hover:bg-indigo-400"
      >
        Create your first project
      </Link>
    </div>
  );
}
