import Link from "next/link";
import { redirect } from "next/navigation";

import { logout } from "@/app/actions/auth";
import { createClient } from "@/lib/supabase/server";

export default async function DashboardPage() {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) redirect("/login");

  const { data: projects } = await sb
    .from("projects")
    .select(
      "id, title, status, source_kind, source_ref, created_at, client_id, client:clients!projects_client_id_fkey(name)",
    )
    .order("created_at", { ascending: false })
    .limit(50);

  return (
    <div className="flex min-h-screen flex-col bg-black text-white">
      <header className="flex items-center justify-between border-b border-zinc-900 px-6 py-4">
        <div className="flex items-center gap-6">
          <Link
            href="/dashboard"
            className="flex items-center gap-2 font-semibold"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-indigo-500 font-bold">
              C
            </div>
            Clip Engine
          </Link>
          <nav className="flex gap-1 text-sm">
            <Link
              href="/dashboard"
              className="rounded bg-zinc-800 px-3 py-1.5 text-white"
            >
              Projects
            </Link>
            <Link
              href="/clients"
              className="rounded px-3 py-1.5 text-zinc-400 hover:text-white"
            >
              Clients
            </Link>
          </nav>
        </div>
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
          <h1 className="text-2xl font-semibold">Recent projects</h1>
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
            {projects.map((p) => {
              const client = Array.isArray(p.client) ? p.client[0] : p.client;
              return (
                <li key={p.id}>
                  <Link
                    href={`/project/${p.id}`}
                    className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 p-4 transition hover:border-zinc-600"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {client ? (
                          <span className="rounded bg-indigo-500/20 px-2 py-0.5 text-xs text-indigo-300">
                            {client.name}
                          </span>
                        ) : (
                          <span className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-500">
                            no client
                          </span>
                        )}
                        <span className="truncate font-medium">
                          {p.title || "Untitled project"}
                        </span>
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
              );
            })}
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
        Add a client, then start clipping.
      </p>
      <div className="mt-6 flex justify-center gap-2">
        <Link
          href="/clients/new"
          className="rounded-md border border-zinc-700 px-4 py-2 text-sm font-medium hover:border-zinc-500"
        >
          + New client
        </Link>
        <Link
          href="/project/new"
          className="rounded-md bg-indigo-500 px-5 py-2.5 text-sm font-medium hover:bg-indigo-400"
        >
          + New project
        </Link>
      </div>
    </div>
  );
}
