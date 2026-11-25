/**
 * One vocabulary for status across the app. The database keeps its
 * own words (awaiting_selection, rendering…); people see these.
 * Color by meaning: indigo = working, amber = needs you,
 * green = ready, red = failed.
 */

export type Tone = "work" | "need" | "ready" | "bad" | "idle";

export const TONE_CLASSES: Record<Tone, string> = {
  work: "bg-indigo-500/15 text-indigo-300 ring-1 ring-inset ring-indigo-400/30",
  need: "bg-amber-400/15 text-amber-300 ring-1 ring-inset ring-amber-400/30",
  ready: "bg-emerald-400/15 text-emerald-300 ring-1 ring-inset ring-emerald-400/30",
  bad: "bg-red-500/15 text-red-300 ring-1 ring-inset ring-red-400/30",
  idle: "bg-zinc-800/80 text-zinc-300 ring-1 ring-inset ring-zinc-700",
};

/** Solid variant for chips that sit on top of thumbnails. */
export const TONE_OVERLAY: Record<Tone, string> = {
  work: "bg-indigo-500 text-white",
  need: "bg-amber-400 text-black",
  ready: "bg-emerald-400 text-black",
  bad: "bg-red-500 text-white",
  idle: "bg-black/70 text-white",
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
  const rendering = clips.filter(
    (c) => c.render_status === "rendering" || (c.render_status === "pending" && c.selected),
  ).length;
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
