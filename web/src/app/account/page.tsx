import Link from "next/link";
import { redirect } from "next/navigation";

import { logout } from "@/app/actions/auth";
import { getTypefullyStatus } from "@/app/actions/integrations";
import { AccountDangerZone } from "@/components/account-danger-zone";
import { TypefullyIntegration } from "@/components/typefully-integration";
import { createClient } from "@/lib/supabase/server";

export default async function AccountPage() {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) redirect("/login");

  const { data: projects } = await sb
    .from("projects")
    .select("id, clips(id, render_status)")
    .eq("user_id", user.id);

  const projectCount = projects?.length ?? 0;
  const totalClips = (projects ?? []).reduce(
    (acc, p) => acc + (p.clips?.length ?? 0),
    0,
  );
  const renderedClips = (projects ?? []).reduce(
    (acc, p) =>
      acc +
      (p.clips?.filter((c) => c.render_status === "done").length ?? 0),
    0,
  );

  return (
    <div className="flex min-h-screen flex-col bg-black text-white">
      <header className="flex items-center justify-between border-b border-zinc-900 px-4 py-4 sm:px-6">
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

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <h1 className="text-3xl font-semibold tracking-tight">Account</h1>
        <p className="mt-1.5 text-sm text-zinc-500">
          Your identity, usage, and controls.
        </p>

        <section className="mt-8 rounded-xl border border-zinc-800 bg-zinc-950">
          <div className="border-b border-zinc-900 px-5 py-3 text-xs font-medium uppercase tracking-wide text-zinc-500">
            Identity
          </div>
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Email" value={user.email ?? "—"} />
            <Field label="Plan" value="Beta · free" accent />
            <Field
              label="Member since"
              value={new Date(user.created_at).toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
                year: "numeric",
              })}
            />
            <Field label="User id" value={user.id} mono compact />
          </div>
        </section>

        <section className="mt-6 rounded-xl border border-zinc-800 bg-zinc-950">
          <div className="border-b border-zinc-900 px-5 py-3 text-xs font-medium uppercase tracking-wide text-zinc-500">
            Usage this account
          </div>
          <div className="grid gap-4 p-5 sm:grid-cols-3">
            <UsageStat value={projectCount} label="projects" />
            <UsageStat value={totalClips} label="candidates" />
            <UsageStat value={renderedClips} label="clips rendered" accent />
          </div>
          <p className="border-t border-zinc-900 px-5 py-3 text-xs text-zinc-500">
            No caps during beta. Paid tiers land at public GA — beta users keep
            beta pricing.
          </p>
        </section>

        <IntegrationsSection />

        <section className="mt-6 rounded-xl border border-zinc-800 bg-zinc-950">
          <div className="border-b border-zinc-900 px-5 py-3 text-xs font-medium uppercase tracking-wide text-zinc-500">
            Session
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 p-5">
            <div className="text-sm text-zinc-300">
              Signed in as{" "}
              <span className="font-mono text-zinc-100">{user.email}</span>
            </div>
            <form action={logout}>
              <button
                type="submit"
                className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm hover:border-zinc-500"
              >
                Log out
              </button>
            </form>
          </div>
        </section>

        <AccountDangerZone email={user.email ?? ""} />
      </main>
    </div>
  );
}

async function IntegrationsSection() {
  const typefully = await getTypefullyStatus();
  return (
    <section className="mt-6 rounded-xl border border-zinc-800 bg-zinc-950">
      <div className="border-b border-zinc-900 px-5 py-3 text-xs font-medium uppercase tracking-wide text-zinc-500">
        Integrations
      </div>
      <div className="p-5">
        <TypefullyIntegration
          connected={typefully.connected}
          connectedAt={typefully.connectedAt ?? null}
        />
      </div>
    </section>
  );
}

function Field({
  label,
  value,
  accent,
  mono,
  compact,
}: {
  label: string;
  value: string;
  accent?: boolean;
  mono?: boolean;
  compact?: boolean;
}) {
  return (
    <div>
      <div className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">
        {label}
      </div>
      <div
        className={`mt-1 ${compact ? "text-xs" : "text-sm"} ${
          mono ? "font-mono" : ""
        } ${accent ? "text-emerald-400" : "text-white"} break-all`}
      >
        {value}
      </div>
    </div>
  );
}

function UsageStat({
  value,
  label,
  accent,
}: {
  value: number;
  label: string;
  accent?: boolean;
}) {
  return (
    <div>
      <div
        className={`text-2xl font-semibold ${
          accent ? "text-emerald-400" : "text-white"
        }`}
      >
        {value}
      </div>
      <div className="text-xs text-zinc-500">{label}</div>
    </div>
  );
}
