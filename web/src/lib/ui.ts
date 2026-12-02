/**
 * Mono buttons. One primary per view (white fill), outlined
 * secondaries, quiet ghosts. Sizes keep their names so call sites
 * don't change; primaryL stays the large composer action.
 */
const base =
  "inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors duration-[120ms] ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ce-ink disabled:cursor-not-allowed";

export const btn = {
  primaryL: `${base} h-12 px-6 text-[15px] bg-ce-ink text-ce-bg hover:bg-ce-ink-hover active:bg-ce-ink-active disabled:bg-ce-surface-3 disabled:text-ce-ink-4`,
  primaryM: `${base} h-9 px-4 text-sm bg-ce-ink text-ce-bg hover:bg-ce-ink-hover active:bg-ce-ink-active disabled:bg-ce-surface-3 disabled:text-ce-ink-4`,
  secondaryM: `${base} h-9 px-4 text-sm border border-ce-rule-strong text-ce-ink hover:bg-ce-surface-2 disabled:text-ce-ink-4`,
  secondaryS: `${base} h-8 px-3 text-[13px] border border-ce-rule-strong text-ce-ink hover:bg-ce-surface-2 disabled:text-ce-ink-4`,
  ghostS: `${base} h-8 px-3 text-[13px] text-ce-ink-2 hover:bg-ce-surface-2 hover:text-ce-ink disabled:text-ce-ink-4`,
};

export const panel = "rounded-[10px] border border-ce-rule bg-ce-surface";

export const pageTitle = "ce-display text-[40px] leading-[44px] text-ce-ink";
export const sectionTitle = "text-[20px] leading-[26px] font-semibold text-ce-ink";
