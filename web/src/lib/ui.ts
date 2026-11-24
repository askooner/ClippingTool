/**
 * Shared sizes so every screen agrees. One large primary per screen
 * (next to the main input), medium primaries in bars and panels,
 * small outlined buttons for everything else.
 */
export const btn = {
  primaryL:
    "inline-flex h-13 items-center justify-center gap-2 rounded-xl bg-indigo-500 px-6 text-[15px] font-semibold text-white shadow-sm transition hover:bg-indigo-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400 disabled:cursor-not-allowed disabled:opacity-50",
  primaryM:
    "inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-indigo-500 px-4 text-sm font-semibold text-white transition hover:bg-indigo-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400 disabled:cursor-not-allowed disabled:opacity-50",
  secondaryM:
    "inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-zinc-700 px-4 text-sm font-medium text-zinc-100 transition hover:border-zinc-500 hover:bg-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400 disabled:cursor-not-allowed disabled:opacity-50",
  secondaryS:
    "inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-zinc-800 px-3 text-[13px] font-medium text-zinc-200 transition hover:border-zinc-600 hover:bg-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400 disabled:cursor-not-allowed disabled:opacity-50",
  ghostS:
    "inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-zinc-400 transition hover:bg-zinc-900 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400 disabled:cursor-not-allowed disabled:opacity-50",
};

export const panel = "rounded-2xl border border-zinc-800/80 bg-zinc-950";

export const pageTitle = "text-[28px] font-semibold leading-tight tracking-tight text-white";
export const sectionTitle = "text-lg font-semibold text-white";
