/**
 * One vocabulary for status across the app. The database keeps its
 * own words (awaiting_selection, rendering…); people see these.
 * Mono: tone picks a glyph and an ink weight, never a colour.
 */

export type Tone = "work" | "need" | "ready" | "bad" | "idle";

export const TONE_CLASSES: Record<Tone, string> = {
  work: "ce-meta border border-ce-rule text-ce-ink",
  need: "ce-meta border border-ce-rule text-ce-ink-2",
  ready: "ce-meta border border-ce-rule text-ce-ink",
  bad: "ce-meta border border-ce-rule-strong text-ce-ink",
  idle: "ce-meta border border-ce-rule text-ce-ink-3",
};

/** Chips that sit on top of footage: dark plate so they stay legible. */
export const TONE_OVERLAY: Record<Tone, string> = {
  work: "ce-meta bg-black/75 text-ce-ink",
  need: "ce-meta bg-black/75 text-ce-ink",
  ready: "ce-meta bg-black/75 text-ce-ink",
  bad: "ce-meta bg-black/75 text-ce-ink",
  idle: "ce-meta bg-black/75 text-ce-ink-2",
};

/** Status is shape + word, never hue. ◐ spins while working. */
export const TONE_GLYPH: Record<Tone, string> = {
  work: "◐",
  need: "○",
  ready: "■",
  bad: "✕",
  idle: "○",
};

type ClipLite = { render_status: string; selected?: boolean };

/** Project-level status in plain words, using its clips for counts. */
export function projectStatus(
  status: string,
  clips: ClipLite[] = [],
  overallPct?: number | null,
): { label: string; tone: Tone } {
  const total = clips.length;
  const ready = clips.filter((c) => c.render_status === "done").length;
  const rendering = clips.filter((c) => c.render_status === "rendering").length;
  switch (status) {
    case "pending":
      return { label: "Starting…", tone: "work" };
    case "analyzing":
      return {
        label: overallPct ? `Finding clips · ${overallPct}%` : "Finding clips…",
        tone: "work",
      };
    case "rendering":
      return {
        label: rendering ? `Rendering ${rendering} clip${rendering === 1 ? "" : "s"}` : "Rendering…",
        tone: "work",
      };
    case "awaiting_selection":
      if (ready > 0) return { label: `${ready} ready · ${total - ready} to review`, tone: "ready" };
      return { label: `${total} clip${total === 1 ? "" : "s"} to review`, tone: "need" };
    case "done":
      return ready > 0
        ? { label: `${ready} clip${ready === 1 ? "" : "s"} ready`, tone: "ready" }
        : { label: `${total} clip${total === 1 ? "" : "s"} to review`, tone: "need" };
    case "failed":
      return { label: "Couldn't finish", tone: "bad" };
    default:
      return { label: status.replace(/_/g, " "), tone: "idle" };
  }
}

/** Per-clip render state in plain words. */
export function clipStatus(c: {
  render_status: string;
  selected?: boolean;
  boundary_flag?: string | null;
}): { label: string; tone: Tone } | null {
  if (c.render_status === "done") return { label: "Ready", tone: "ready" };
  if (c.render_status === "rendering") return { label: "Rendering…", tone: "work" };
  if (c.render_status === "failed") return { label: "Render failed", tone: "bad" };
  if (c.boundary_flag) return { label: "Check the ending", tone: "need" };
  return null;
}
