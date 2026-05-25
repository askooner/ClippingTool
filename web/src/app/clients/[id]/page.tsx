import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { archiveClient, unarchiveClient } from "@/app/actions/clients";
import { createClient } from "@/lib/supabase/server";

export default async function ClientDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) redirect("/login");

  const { data: client } = await sb
    .from("clients")
    .select("*")
    .eq("id", id)
    .single();
  if (!client) notFound();

  const { data: projects } = await sb
    .from("projects")
    .select("id, title, status, source_kind, source_ref, created_at")
    .eq("client_id", id)
    .order("created_at", { ascending: false });

  return (
    <div className="flex min-h-screen flex-col bg-black text-white">
      <header className="flex items-center justify-between border-b border-zinc-900 px-6 py-4">
        <Link href="/clients" className="flex items-center gap-2 font-semibold">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-indigo-500 font-bold">
            C
          </div>
          Clip Engine
        </Link>
        <Link href="/clients" className="text-sm text-zinc-400 hover:text-white">
          ← All clients
        </Link>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-12">
        <div className="flex items-baseline justify-between">
          <div>
            <h1 className="text-2xl font-semibold">{client.name}</h1>
            {client.contact_note ? (
              <p className="mt-1 text-sm text-zinc-400">{client.contact_note}</p>
            ) : null}
          </div>
          <Link
            href={`/project/new?client_id=${client.id}`}
            className="rounded-md bg-indigo-500 px-4 py-2 text-sm font-medium hover:bg-indigo-400"
          >
            + New project for {client.name}
          </Link>
        </div>

        <div className="mt-3 flex gap-4 text-xs text-zinc-500">
          <span>
            Default ratio:{" "}
            <span className="text-zinc-300">
              {client.default_aspect_ratio ?? "9:16"}
            </span>
          </span>
          {client.watermark_text ? (
            <span>
              Watermark:{" "}
              <span className="text-zinc-300">{client.watermark_text}</span>
            </span>
          ) : null}
          {client.archived ? (
            <span className="text-amber-400">archived</span>
          ) : null}
        </div>

        <h2 className="mt-10 text-lg font-semibold">Projects</h2>
        {!projects || projects.length === 0 ? (
          <p className="mt-4 text-sm text-zinc-500">No projects yet.</p>
        ) : (
          <ul className="mt-4 grid gap-2">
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

        <div className="mt-12 border-t border-zinc-900 pt-6">
          <form
            action={async () => {
              "use server";
              if (client.archived) {
                await unarchiveClient(client.id);
              } else {
                await archiveClient(client.id);
              }
            }}
          >
            <button
              type="submit"
              className="text-xs text-zinc-500 hover:text-zinc-300"
            >
              {client.archived ? "Unarchive client" : "Archive client"}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
