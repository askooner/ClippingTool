# Functional baseline checklist (Mono redesign)

Every interactive element per route, and what it does today. Phase 6 QA walks this list line by line.
**[PAID]** / **[DESTRUCTIVE]** = verify it renders and is wired to the same handler by reading code; never click during QA.

## Shell (all `(app)` routes) — `components/app-shell.tsx`
- [ ] Wordmark → `/home`
- [ ] "+ New clips" → `/home#new` (desktop sidebar and mobile top bar)
- [ ] Nav: Home `/home`, Library `/library` (also active on `/project/*`), Clips `/clips`, Feeds `/feeds` (shows new-incoming count), Settings `/settings`
- [ ] Jobs chip shows "N jobs running" when any project is pending/analyzing/rendering
- [ ] Mobile: horizontal nav scrolls; same links

## `/home` — `home/page.tsx`, `new-clips-composer.tsx`, `episode-card.tsx`
- [ ] Composer form submit: creates project from URL or file, then navigates to `/project/[id]` **[PAID]**
- [ ] URL input onChange; "Clear" (ghost) clears; "Paste" (ghost) reads clipboard into input
- [ ] Drop zone / "choose a file" opens file picker; file input onChange picks file (TUS upload on submit)
- [ ] Clip length segmented control (`ClipLengthPicker`) sets length pref
- [ ] "More options" toggle shows speakers + title inputs (both onChange)
- [ ] `#new` anchor scrolls/focuses composer
- [ ] Sections Needs you / In progress / Recent: each `EpisodeCard` links to `/project/[id]`
- [ ] "See all in Library →" → `/library`
- [ ] First-run 3-step explainer shows only with zero projects
- [ ] AutoPoller refreshes while anything is in progress

## `/library` — `library/page.tsx`, `dashboard-grid.tsx`
- [ ] "+ New clips" (primary) → `/home#new`; empty-state "Paste a link" → `/home#new`
- [ ] Search input filters cards by query
- [ ] Filter tabs set filter
- [ ] Card → `/project/[id]`
- [ ] Card "Project menu" (⋯): Rename → inline rename form (submit saves, Cancel closes); Delete → confirm dialog (Cancel / Confirm) **[DESTRUCTIVE]**; Escape closes menu/dialog
- [ ] Subtitle counts: episodes · to review · clips ready

## `/clips` — `clips/page.tsx`, `clip-tile.tsx`
- [ ] Filter tabs (links): Ready `/clips`, `?show=posted`, `?show=rendering`, `?show=all`
- [ ] Tile: hover/focus plays muted preview; click → `/project/[id]?clip=[id]`
- [ ] Download icon: fetches MP4, saves file, calls `markClipDownloaded`
- [ ] Copy caption icon: copies `caption_x`, shows "copied" state
- [ ] Empty state → `/library`

## `/feeds` — `feeds/page.tsx`, `feeds-tabs.tsx`, `incoming-board.tsx`
- [ ] Tabs: Inbox `/feeds`, Sources `/feeds/sources`
- [ ] Episodes grouped by channel; row checkbox selects (onSelect)
- [ ] Bulk bar: "Clear" clears selection; Skip (secondary); Analyze (primary) **[PAID]**
- [ ] Row: episode title links to source URL (new tab); "Open" → `/project/[id]` when analyzed; Analyze **[PAID]**; Skip
- [ ] "last seen" state stored in localStorage; empty state → `/feeds/sources`

## `/feeds/sources` — `poll-now-button.tsx`, `watchlist-manager.tsx`
- [ ] "Poll now" triggers feed poll
- [ ] Add source: URL + title inputs, Add button
- [ ] Per source: pause/resume toggle; Remove **[DESTRUCTIVE]**

## `/settings` — `defaults-form.tsx`, `typefully-integration.tsx`, `account-danger-zone.tsx`
- [ ] Defaults: clip length picker + StylePanel; Save (primary) enabled only when dirty
- [ ] Typefully: API key form submit saves; Cancel; "Change key"; Disconnect **[DESTRUCTIVE]**; link to typefully.com/settings/api
- [ ] Account: sign out
- [ ] Danger zone: Delete account opens dialog; typed confirm input; Cancel / Confirm **[DESTRUCTIVE]**; Escape and overlay click close (unless busy)

## `/project/[id]` — `project/[id]/page.tsx`
Header
- [ ] Breadcrumb "Library" → `/library`; status chip text from `projectStatus`
- [ ] Shortcuts (?) button opens help dialog; `?` opens, Escape/Close/overlay closes
- [ ] Options menu: clip length picker; "Find clips again" with confirm **[PAID]**; Escape closes

Processing (`processing-card.tsx`)
- [ ] Overall % (never decreases; sessionStorage floor), step list, time left; AutoTrigger + Retry analyze when pending **[PAID]**

Failed view
- [ ] Out-of-credits message with "Add credits" link (console.anthropic.com) or generic text; "Find clips again" **[PAID]**; Technical details disclosure

Board (`clips-board.tsx`)
- [ ] Rendering section: card per in-flight clip, indeterminate bar, timer
- [ ] Ready section: `ClipTile`s (download, copy caption, "Just finished" mark, tab title "✓ N ready"); click opens editor in place (`?clip=`)
- [ ] Pick list: row checkbox toggles selection (`toggleClipSelected`) and starts caption writing if missing **[PAID]**; row click plays clip in side pane (desktop) / opens editor (mobile)
- [ ] Top picks / All tabs (only lists > 8 with scores); "Show N more"; "Show N clips under 15s"
- [ ] Select all / Clear selection
- [ ] Side pane: source preview player with trim handles, loop toggle, cap-sync −/+; "Add to render"/"✓ Added"; "Edit caption, style, or transcript →" opens editor
- [ ] Render bar: style popover (StylePanel, Done); "Render N clips" **[PAID]**; while rendering: "Stop rendering" → "Keep going" / "Yes, stop" (`cancelRender`)
- [ ] Editor (`?clip=`): prev/next, back; tabs Caption / Style / Transcript; caption hooks "Use"; Regenerate caption **[PAID]**; per-clip style + reset; trim widget ±1s/±5s; Download (`markClipDownloaded`); Send to Typefully dialog (schedule next-slot/custom/now, threadify, share link, Push **[PAID]**); Re-render with changes **[PAID]**; Retry failed render **[PAID]**

## Keyboard shortcuts
| Where | Keys | Action |
|---|---|---|
| Pick list (`ReviewList`) | `j` / `↓`, `k` / `↑` | Next / previous clip in side pane |
| Pick list | `x`, `Space` | Tick / untick active clip |
| Pick list | `Enter` | Open active clip in editor |
| Editor | `j` / `↓`, `k` / `↑` | Next / previous clip |
| Editor | `Esc` | Back to board |
| Project page | `?` | Shortcuts help |
| Dialogs/menus | `Esc` | Close |
| Video player (focused) | `Space`, `k` | Play / pause |
| Video player (focused) | `m`, `f`, `←`, `→` | Mute, fullscreen, −5s, +5s |

Known (not fixed in this pass): `k` means both "previous clip" and "play/pause" (player only when focused); `x`/`Enter` in the pick list aren't listed in the shortcuts help.
