import Link from "next/link";
import { redirect } from "next/navigation";

import { NewProjectForm } from "@/components/new-project-form";
import { createClient } from "@/lib/supabase/server";

export default async function NewProjectPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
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
        <h1 className="text-3xl font-semibold">New project</h1>
        <p className="mt-2 text-zinc-400">
          Paste a video URL or upload a file. We'll find 15-25 clip candidates and
          let you pick the ones you want to ship.
        </p>
        <div className="mt-10">
          <NewProjectForm />
        </div>
      </main>
    </div>
  );
}
