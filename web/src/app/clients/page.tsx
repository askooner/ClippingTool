import Link from "next/link";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

export default async function ClientsPage() {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) redirect("/login");

  const { data: clients } = await sb
    .from("clients")
    .select("id, name, contact_note, archived, created_at")
    .order("archived")
    .order("name");

  // Count projects per client (one extra query — fine for now)
  const counts = new Map<string, number>();
  if (clients && clients.length > 0) {
    const { data: rows } = await sb
      .from("projects")
      .select("client_id")
      .in(
        "client_id",
        clients.map((c) => c.id),
      );
    for (const r of rows ?? []) {
      if (r.client_id) {
        counts.set(r.client_id, (counts.get(r.client_id) ?? 0) + 1);
      }
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-black text-white">
      <Header email={user.email} />
      <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-12">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold">Clients</h1>
          <Link
            href="/clients/new"
            className="rounded-md bg-indigo-500 px-4 py-2 text-sm font-medium hover:bg-indigo-400"
          >
            + New client
          </Link>
        </div>

        {!clients || clients.length === 0 ? (
          <div className="mt-12 rounded-lg border border-dashed border-zinc-800 p-12 text-center">
            <h2 className="text-lg font-semibold">No clients yet</h2>
            <p className="mt-2 text-sm text-zinc-400">
              Add the people you're making clips for. Each client can have a
              default aspect ratio and watermark.
            </p>
            <Link
              href="/clients/new"
              className="mt-6 inline-block rounded-md bg-indigo-500 px-5 py-2.5 font-medium hover:bg-indigo-400"
            >
              Add your first client
            </Link>
          </div>
        ) : (
          <ul className="mt-8 grid gap-3">
            {clients.map((c) => (
              <li key={c.id}>
                <Link
                  href={`/clients/${c.id}`}
                  className={`flex items-center justify-between rounded-lg border p-4 transition ${
                    c.archived
                      ? "border-zinc-900 bg-zinc-950/50 text-zinc-500"
                      : "border-zinc-800 bg-zinc-950 hover:border-zinc-600"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium">{c.name}</span>
                      {c.archived ? (
                        <span className="rounded bg-zinc-800 px-2 py-0.5 text-xs">
                          archived
                        </span>
                      ) : null}
                    </div>
                    {c.contact_note ? (
                      <div className="mt-1 truncate text-xs text-zinc-500">
                        {c.contact_note}
                      </div>
                    ) : null}
                  </div>
                  <span className="ml-4 text-sm text-zinc-400">
                    {counts.get(c.id) ?? 0} project
                    {counts.get(c.id) === 1 ? "" : "s"}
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

function Header({ email }: { email: string | undefined }) {
  return (
    <header className="flex items-center justify-between border-b border-zinc-900 px-6 py-4">
      <div className="flex items-center gap-6">
        <Link href="/dashboard" className="flex items-center gap-2 font-semibold">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-indigo-500 font-bold">
            C
          </div>
          Clip Engine
        </Link>
        <nav className="flex gap-1 text-sm">
          <Link href="/dashboard" className="rounded px-3 py-1.5 text-zinc-400 hover:text-white">
            Projects
          </Link>
          <Link href="/clients" className="rounded bg-zinc-800 px-3 py-1.5 text-white">
            Clients
          </Link>
        </nav>
      </div>
      <div className="text-sm text-zinc-400">{email}</div>
    </header>
  );
}
