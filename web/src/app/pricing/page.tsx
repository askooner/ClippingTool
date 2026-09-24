import Link from "next/link";

import { createClient } from "@/lib/supabase/server";

export default async function PricingPage() {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  const loggedIn = !!user;

  return (
    <div className="flex min-h-screen flex-col bg-black text-white">
      <header className="flex items-center justify-between border-b border-zinc-900 px-6 py-4">
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-indigo-500 font-bold">
            C
          </div>
          Clip Engine
        </Link>
        <nav className="flex items-center gap-4 text-sm">
          {loggedIn ? (
            <Link
              href="/dashboard"
              className="rounded-md bg-indigo-500 px-3 py-1.5 font-medium text-white hover:bg-indigo-400"
            >
              Dashboard
            </Link>
          ) : (
            <>
              <Link href="/login" className="text-zinc-400 hover:text-white">
                Log in
              </Link>
              <Link
                href="/signup"
                className="rounded-md bg-indigo-500 px-3 py-1.5 font-medium text-white hover:bg-indigo-400"
              >
                Get started
              </Link>
            </>
          )}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-20">
        <div className="text-center">
          <p className="text-xs font-medium uppercase tracking-wider text-indigo-400">
            Pricing
          </p>
          <h1 className="mt-2 text-4xl font-semibold tracking-tight">
            Free while we&rsquo;re building. Priced fairly when we ship.
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-sm text-zinc-400">
            Clip Engine is invite-only during private beta. No card, no limits
            while we&rsquo;re here. The plan below is what we&rsquo;ll roll
            out when public access opens — it&rsquo;ll change based on what
            beta users actually use.
          </p>
        </div>

        <div className="mt-12 grid gap-4 md:grid-cols-3">
          <PlanCard
            name="Beta"
            price="$0"
            period="today"
            tag="You are here"
            highlight
            features={[
              "Everything on Creator",
              "No project limit",
              "1080p output",
              "Come-back-and-render-more",
              "Feedback goes directly to the builder",
            ]}
            cta={loggedIn ? "Open dashboard" : "Request access"}
            href={loggedIn ? "/dashboard" : "/signup"}
          />
          <PlanCard
            name="Creator"
            price="~$29"
            period="/ mo"
            tag="Public GA · TBD"
            features={[
              "15 hours of source video / month",
              "Unlimited render passes on your clips",
              "All caption styles + fonts",
              "Per-platform caption drafts",
              "Come-back-and-render-more forever",
            ]}
            cta="Coming soon"
            disabled
          />
          <PlanCard
            name="Agency"
            price="~$99"
            period="/ mo"
            tag="Public GA · TBD"
            features={[
              "60 hours of source video / month",
              "Multiple brand style presets",
              "Priority render queue",
              "Client-friendly project sharing",
              "Scheduler integrations (Typefully, Buffer)",
            ]}
            cta="Coming soon"
            disabled
          />
        </div>

        <div className="mt-16 rounded-xl border border-zinc-800 bg-zinc-950 p-6 text-sm text-zinc-400">
          <div className="mb-2 text-xs font-medium uppercase tracking-wider text-zinc-500">
            Honest note
          </div>
          Prices above are placeholders. Actual pricing will be based on real
          infra cost + a fair margin, not on what the market tolerates. If
          you&rsquo;re in the private beta, you keep beta pricing for as long
          as the tool is useful to you.
        </div>

        <div className="mt-12 text-center">
          <Link
            href="/"
            className="text-sm text-zinc-500 hover:text-zinc-300"
          >
            ← Back to home
          </Link>
        </div>
      </main>
    </div>
  );
}

function PlanCard({
  name,
  price,
  period,
  tag,
  features,
  cta,
  href,
  highlight,
  disabled,
}: {
  name: string;
  price: string;
  period: string;
  tag: string;
  features: string[];
  cta: string;
  href?: string;
  highlight?: boolean;
  disabled?: boolean;
}) {
  return (
    <div
      className={`flex flex-col rounded-xl border p-6 ${
        highlight
          ? "border-indigo-500/60 bg-indigo-500/10 ring-1 ring-indigo-500/30"
          : "border-zinc-800 bg-zinc-950"
      }`}
    >
      <div className="flex items-baseline justify-between">
        <div className="text-lg font-semibold text-white">{name}</div>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${
            highlight
              ? "bg-indigo-500 text-white"
              : "bg-zinc-900 text-zinc-500"
          }`}
        >
          {tag}
        </span>
      </div>
      <div className="mt-4 flex items-baseline gap-1">
        <span className="text-3xl font-semibold">{price}</span>
        <span className="text-sm text-zinc-500">{period}</span>
      </div>
      <ul className="mt-6 flex-1 space-y-2 text-sm text-zinc-300">
        {features.map((f) => (
          <li key={f} className="flex gap-2">
            <span className="mt-1 text-indigo-400">✓</span>
            <span>{f}</span>
          </li>
        ))}
      </ul>
      <div className="mt-6">
        {disabled ? (
          <button
            type="button"
            disabled
            className="w-full cursor-not-allowed rounded-md border border-zinc-800 px-4 py-2 text-sm font-medium text-zinc-600"
          >
            {cta}
          </button>
        ) : (
          <Link
            href={href ?? "/signup"}
            className={`block w-full rounded-md px-4 py-2 text-center text-sm font-medium ${
              highlight
                ? "bg-indigo-500 text-white hover:bg-indigo-400"
                : "border border-zinc-700 text-white hover:border-zinc-500"
            }`}
          >
            {cta}
          </Link>
        )}
      </div>
    </div>
  );
}
