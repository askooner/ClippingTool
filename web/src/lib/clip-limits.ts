/**
 * Max clip length, in seconds. Must match MAX_CLIP_SECONDS in
 * worker/clipping.py — analyze flags clips that hit it, and the
 * render worker refuses anything longer.
 */
export const MAX_CLIP_SECONDS = 300;

export const CLIP_LENGTH_PREFS = [
  { value: "short", label: "Short", hint: "under 60s" },
  { value: "medium", label: "Medium", hint: "up to 2 min" },
  { value: "any", label: "Any length", hint: "follows the idea" },
] as const;

export type ClipLengthPref = (typeof CLIP_LENGTH_PREFS)[number]["value"];
