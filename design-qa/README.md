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

## Fix pass 1 (layout and scroll)
One commit per issue (5 and 6 share a commit: same container rule).

| # | Fix | Verified in Chrome |
|---|---|---|
| 1 | Review pane is sticky on the `<aside>`, capped to `100dvh - 24px - --ce-bottom-bar-space` (104px). Player + transport + timeline + trim pinned; title/meta/Add/transcript in one `overscroll-behavior: contain` scroller; inner `max-h-[260px]` removed; grid `items-start`; page bottom padding = bar space. | Video top stays at **41px** from first stick to page bottom (1600 wide, 716px inner height). `j`/`k` update the pane. `after/project-scroll.gif`. |
| 2 | Render bar right-aligned to the content edge (`right: 32px`, `width: min(768px, 100vw − 232 − 64)`), surface-2 + rule-strong, no shadow. | Bar right edge = viewport − 32px. |
| 3 | Style popover anchored to its button, opens upward, right-aligned, 8px offset, `max-height: 100dvh − 200px`, contained scroll, z above bar. Esc and outside click close; Done kept. | Opens over the player column only; Esc and outside click both close it. `after/render-popover.jpg`. |
| 4 | Board `Suspense` fallback was `null` → 6-row + player skeleton (ce-pulse). Thumbnails (`FadeImg`) and clip videos fade in (160ms) over a surface-2 plate in a fixed-ratio box; handles media loaded before hydration. | 37/37 clip videos and 31/31 library thumbnails reach opacity 1, none stuck. `after/clips-loading.jpg`. |
| 5 | Shared `.ce-container` (1120px, 32px inline padding) for Home and every `Page`; Home slate left-aligned at 640px. | Page title x = **405px** on Home, Library, Clips, Feeds, Settings; "Needs you" shares Home's edge. `after/home-aligned.jpg`. |
| 6 | `html { scrollbar-gutter: stable }`. | Computed `stable`; no horizontal jump between routes. |

Deviation (Issue 1, step 4): the player-shrink cap applies at every height (`(100dvh − 460px) × 16/9`), not only under 700px. At a 716px inner height the pinned player alone filled the pane and left 0px for the clip title and Add button. With the cap, the details keep ~110px; at ≥ ~900px tall it has no effect.

Not done: a `.mov` screen recording (the browser tool exports GIF, so `project-scroll.gif`); 1280×720 not measured separately (the same CSS caps apply).
Paid actions not clicked. To test the popover, one already-captioned clip was ticked and then unticked; no caption was written.

## Review round 2 (CDO)
- **Blocking bug fixed:** the bar clearance moved inside the sticky pane's grid row (`padding-bottom: var(--ce-bottom-bar-space)` on the pick-list column). Removed the duplicate `pb-28` on the board and the 104px page padding outside the grid on this route; boards without a pick list keep the clearance on the board.
  Re-measured on `/project/6dcd1eca…` (Steve Eisman) at **1633 × 761** visible: player top **41** at scrollY 417 / 833 / 1250 / **1666 (page bottom)**. Last list item ("Show 3 clips under 15s") bottom 633 < bar top 684. `after/project-scroll.gif` re-recorded to the true bottom; `after/project-bottom.jpg`.
- **Contrast:** no ink-3 text on surface-2. Changed to ink-2: input/textarea placeholders (global + auth form), pick-row hook and speaker text (active row is surface-2), pane caption placeholder, style popover description, StylePanel labels, sidebar counts (active item is surface-2).
- **1280×720 pass: not done.** Chrome ignored the resize (stayed 1814 px wide, window likely maximized/full-screen). Needs the window un-maximized, or DevTools device mode at 1280×720.
- Follow-ups ticketed in `tickets.md` (hydration date, `lib/time.ts`, shortcuts #13, transcript space, contact sheet).
- **Before merge:** owner end-to-end run with a real render (paid actions were never clicked in QA).
