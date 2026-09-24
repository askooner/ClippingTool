import Link from "next/link";
import { redirect } from "next/navigation";

import { NewProjectForm } from "@/components/new-project-form";
import { createClient } from "@/lib/supabase/server";

export default async function NewProjectPage() {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) redirect("/login");

  return (
    <div className="flex min-h-screen flex-col bg-black text-white">
      <header className="flex items-center justify-between border-b border-zinc-900 px-6 py-4">
        <Link href="/dashboard" className="flex items-center gap-2 font-semibold">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-indigo-500 font-bold">
            C
          </div>
          Clip Engine
        </Link>
        <Link href="/dashboard" className="text-sm text-zinc-400 hover:text-white">
          ← Back to dashboard
        </Link>
      </header>

      <main className="mx-auto w-full max-w-xl flex-1 px-6 py-12">
        <h1 className="text-3xl font-semibold tracking-tight">New project</h1>
        <p className="mt-1.5 text-sm text-zinc-500">
          Turn a long-form video into 15-25 short, postable clips.
        </p>
        <div className="mt-8">
          <NewProjectForm />
        </div>
      </main>
    </div>
  );
}
