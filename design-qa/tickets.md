# Follow-up tickets (from CDO review of design/mono)

Not on this branch. Each is its own PR.

## T1 · Hydration error on /settings (bug)
Typefully "connected on" date is formatted with the server's locale on SSR and the browser's on hydrate (`9/28/2026` vs `2026-09-28`), throwing a React hydration mismatch. Present before the redesign.
Fix: format on the client only, or pass a fixed locale + timeZone to the formatter. File: `components/typefully-integration.tsx`.

## T2 · Unify duration formatters → `lib/time.ts` (refactor + bug #8)
Six formatters disagree: `formatClock` (clips-board, processing-card), `formatTime` (clips-board, clip-preview, video-player), `formatTimeExact` / `formatDurationLong` (clip-preview, trim-widget), `formatDuration` (clips-board, processing-card, clip/[id]), `clock` (clip-tile, incoming-board).
Fix: one `lib/time.ts`, with tests that pin today's rounding first, then fix appendix bug #8 (2m10s vs 2m11s for the same clip) in the same PR.

## T3 · Shortcut conflict + missing help entries (bug #13)
`k` = "previous clip" (pick list/editor) and "play/pause" (video player when focused). `x` (tick) and `Enter` (open editor) in the pick list aren't listed in the Shortcuts dialog.
Fix: resolve the `k` conflict (CDO/Design to choose the binding), add `x`/`Enter` to `components/shortcuts-help.tsx`.

## T4 · Review pane: more room for the transcript (design, spec pending)
At ~760px tall the details area shows only title + Added button. CDO to spec a collapse toggle on the player or a "Details" tab. Don't build until specced.

## T5 · Contact sheet / 9:16 frames for found clips (feature, brief pending)
Needs worker-generated per-clip thumbnails (data change). CDO to write the feature brief. `Frame` on Library/Clips tiles waits for this pass.

## Decided, no ticket
Tooltips stay native `title` attributes for now.
