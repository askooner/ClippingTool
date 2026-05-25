import Link from "next/link";
import { redirect } from "next/navigation";

import { ClientForm } from "@/components/client-form";
import { createClient } from "@/lib/supabase/server";

export default async function NewClientPage() {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) redirect("/login");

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
          ← Back to clients
        </Link>
      </header>
      <main className="mx-auto w-full max-w-lg flex-1 px-6 py-12">
        <h1 className="text-2xl font-semibold">New client</h1>
        <p className="mt-2 text-zinc-400">
          One per person/podcast/brand you're making clips for. You can tweak
          defaults per project later.
        </p>
        <div className="mt-8">
          <ClientForm />
        </div>
      </main>
    </div>
  );
}
