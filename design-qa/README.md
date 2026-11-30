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

## Screenshots (1440 wide, captured in Chrome)
| Route | Before | After |
|---|---|---|
| home | ![](before/home.jpg) | ![](after/home.jpg) |
| library | ![](before/library.jpg) | ![](after/library.jpg) |
| clips-ready | ![](before/clips-ready.jpg) | ![](after/clips-ready.jpg) |
| clips-all | ![](before/clips-all.jpg) | ![](after/clips-all.jpg) |
| feeds | ![](before/feeds.jpg) | ![](after/feeds.jpg) |
| feeds-sources | ![](before/feeds-sources.jpg) | ![](after/feeds-sources.jpg) |
| settings | ![](before/settings.jpg) | ![](after/settings.jpg) |
| project | ![](before/project.jpg) | ![](after/project.jpg) |

Responsive: `after/clips-900.jpg` (3-column wall), `after/home-narrow.jpg`, `after/project-narrow.jpg`. No horizontal scroll. Chrome won't size a window below ~673px, so true 390px needs DevTools device mode.

## Browser QA
- All routes render; `j`/`k` move the active clip and the player follows (pick list).
- Paid/destructive buttons verified by code only, not clicked.
- Console: one hydration error on `/settings` (Typefully "connected" date formatted differently on server vs browser). Present before the redesign too: pre-existing bug, ticket.
- Network parity: not compared request-by-request; the diff has no data-fetching changes.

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

## Finish pass (second round)
- Radius: controls 6px (`rounded-md`), cards/panels 10px; nothing above 12px.
- Tabs: Clips filters, Feeds, editor tabs → text tabs, ink underline, mono counts. Library filter + Top picks stay segmented (surface-3 pill).
- Status: "● Kept" on ticked clips; ◐ spinner on rendering cards; ●/○ Typefully connection.
- Errors: `.ce-error` ("!" in a 16px ring, ink text, 1px ink left rule) on 14 error messages.
- Inputs: surface-2 fill, rule-strong border, ink border on focus, no glow (base layer, so component classes still win).
- Destructive: leading ✕ + word on Delete project / Delete account / Disconnect (confirm dialogs unchanged).
- Dialogs: rule-strong border, 180ms entrance (reduced-motion safe).
- `Frame` adopted on Home episode cards (16:9). Clips wall: 2/3/4/5 columns at 390/900/1200/1440, true aspect kept.
- Home composer as a surface "slate". Empty states: plain rule, secondary CTA. Skeletons: opacity pulse.

## DESIGN-TODO
- Contact sheet of 9:16 Frames + 9:16 Monitor for found clips: unrendered clips have no frames (only the 16:9 YouTube source). Needs worker thumbnails: data change. Kept the list + player, restyled.
- Tooltips use native `title` attributes (browser-drawn, can't be styled without new tooltip behaviour).
- Feeds "source avatars": sources have no avatar images today; Inbox thumbnails are footage, so they stay in colour.
- `Frame` not yet on Library/Clips tiles (they have their own true-aspect markup with mono chips).

## Duration formatters (not unified, rounding unchanged)
`formatClock` (clips-board, processing-card), `formatTime` (clips-board, clip-preview, video-player), `formatTimeExact` / `formatDurationLong` (clip-preview, trim-widget), `formatDuration` (clips-board, processing-card, clip/[id]), `clock` (clip-tile, incoming-board). Likely source of appendix bug #8.

## Appendix bugs
Confirmed from code: #13 (`k` = previous clip and play/pause; `x`/`Enter` missing from help). Others not reproduced in this pass (no browser); left as tickets.
