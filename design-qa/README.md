# Mono redesign: QA report

Branch `design/mono`. Visual-only reskin. Commits per phase:
`design(mono): phase 0 audit` → `tokens` → `signature components` → `base components` → `screens`.

## Health
- `tsc --noEmit`: pass. `next build`: pass.
- Diff audit: no `onClick` / `onSubmit` / `onChange` / `onKeyDown` / `href` / `router` / `aria-*` / `role` changes. The only non-class additions are decorative `aria-hidden` glyphs.
- Colour grep (app code): zero banned hues, gradients, shadows, blur, zinc, raw hex/rgb, except:
  - `components/clip-preview.tsx:451`: caption text-shadow drawn over footage (caption preview = footage).
  - `.ce-hatch` in `globals.css`: the permitted Failed hatch pattern.
- Exempt by decision: `style-panel.tsx` / `style-preview.tsx` (user-chosen caption colours burned into video), marketing `app/page.tsx` + `landing-demo.tsx`, `/pricing`.

## Screenshots
Not captured: no browser control in this session. `before/` and `after/` are empty. Capture with the dev server at 1440×900 per route (`git stash`/checkout `39d1210` for before).

## Contrast
- ink `#FFF`, ink-2 `#A3A3A3` on bg/surface: AA.
- ink-3 `#7A7A7A` on bg `#0A0A0A` ≈ 4.6:1 OK; on surface-2 `#1A1A1A` ≈ 4.0:1, **below AA for small text**. Avoid ink-3 text on surface-2; follow-up ticket.
- Paper: paper-ink-2 `#5C5C5C` on `#FAFAFA` ≈ 6.4:1 OK.

## Buttons demoted from primary
- Sidebar and mobile "+ New clips" → secondary (page action stays primary).
- Library empty-state "Paste a link" → secondary.
- Feeds row "Analyze" → secondary (bulk Analyze stays primary).
- Pick-list side pane "Add to render" → secondary (Render bar is the primary).
- Editor "Re-render with changes" → secondary (Download stays primary).
- "Yes, stop" (render), Delete confirm (Library), Delete account confirm, Typefully key Save → secondary-style.

## DESIGN-TODO
- Contact sheet of 9:16 Frames + 9:16 Monitor for found clips: unrendered clips have no frames (only the 16:9 YouTube source). Needs worker thumbnails: data change. Kept the list + player, restyled.
- `Frame` is built but only partly adopted (Clips/Ready tiles keep their own markup, already true-aspect with mono chips).

## Duration formatters (not unified, rounding unchanged)
`formatClock` (clips-board, processing-card), `formatTime` (clips-board, clip-preview, video-player), `formatTimeExact` / `formatDurationLong` (clip-preview, trim-widget), `formatDuration` (clips-board, processing-card, clip/[id]), `clock` (clip-tile, incoming-board). Likely source of appendix bug #8.

## Appendix bugs
Confirmed from code: #13 (`k` = previous clip and play/pause; `x`/`Enter` missing from help). Others not reproduced in this pass (no browser); left as tickets.
