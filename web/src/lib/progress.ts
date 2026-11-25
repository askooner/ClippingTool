/**
 * One analyze-progress model shared by every screen, so the processing
 * card, Home and Library always show the same number.
 *
 * Steps with real progress from the worker (Transcript, Captions) use
 * it. Steps without (Audio, Clips) estimate from how long the step has
 * been running on the server clock, so reopening the page never
 * restarts the estimate.
 */

export type StageKey = "fetching" | "transcribing" | "reasoning" | "captions";

export const STEPS: Array<{
  key: StageKey;
  label: string;
  doing: string;
  share: number;
  expectedSec: (durationSecs: number | null) => number;
}> = [
  { key: "fetching", label: "Audio", doing: "Getting the audio", share: 0.08, expectedSec: () => 90 },
  {
    key: "transcribing",
    label: "Transcript",
    doing: "Transcribing",
    share: 0.5,
    expectedSec: (d) => (d ? Math.max(60, d / 6) : 300),
  },
  {
    key: "reasoning",
    label: "Clips",
    doing: "Finding the best moments",
    share: 0.22,
    expectedSec: (d) => (d ? Math.max(90, 60 + d / 30) : 180),
  },
  { key: "captions", label: "Captions", doing: "Writing captions", share: 0.2, expectedSec: () => 150 },
];

export function stepIndex(stage: string | null | undefined): number {
  return STEPS.findIndex((s) => s.key === stage);
}

/** Overall progress, 0–99, for the whole analyze. */
export function overallProgress(opts: {
  stage: string | null | undefined;
  stagePct: number | null | undefined;
  stageStartedAt: string | null | undefined;
  durationSecs: number | null | undefined;
  now?: number;
}): number {
  const idx = stepIndex(opts.stage);
  if (idx < 0) return 2;
  const step = STEPS[idx];
  const now = opts.now ?? Date.now();
  let frac: number;
  if (opts.stagePct && opts.stagePct > 0) {
    frac = Math.min(0.99, opts.stagePct / 100);
  } else if (opts.stageStartedAt) {
    const sec = Math.max(0, (now - new Date(opts.stageStartedAt).getTime()) / 1000);
    // Approaches 95% of the step asymptotically; never claims done.
    frac = 0.95 * (1 - Math.exp(-sec / step.expectedSec(opts.durationSecs ?? null)));
  } else {
    frac = 0;
  }
  let total = 0;
  for (let i = 0; i < idx; i++) total += STEPS[i].share;
  total += step.share * frac;
  return Math.max(2, Math.min(99, Math.round(total * 100)));
}
