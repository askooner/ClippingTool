# How clips flow through the team

## The short version

1. **An operator starts an episode** in the clip-engine web UI, picks clips, and
   runs one Terminal command on their own Mac.
2. **Each chosen clip becomes a Typefully draft** with the video already
   attached, the caption already written, and a `needs-review` tag.
3. **Reviewers filter Typefully by the `needs-review` tag**, check each draft,
   hit publish. That's the whole loop.

Anyone who has completed `SETUP.md` is an operator. The same person can operate
and review, or you can split the roles — both work.

## For operators (running clips)

When a new episode is ready:

1. Open https://clip-engine-silk.vercel.app, log in
2. Paste:
   - Source URL (YouTube link OR Dropbox/Drive direct link — local clip-it.py handles both)
   - Speaker labels
   - Full transcript from Spotify
3. Click **Find clips** (~70 seconds)
4. **Tick the clips you want to ship.** Skim the hooks + money quotes to decide.
5. Click **"Generate captions for selected"** — all generate in parallel (~30 seconds total)
6. Pick the **account** (which brand/handle) and the **formats** (horizontal / vertical)
7. Click **"Build run command"** → **Copy command**
8. Open Terminal (Cmd+Space → Terminal), paste, press Enter
9. Wait ~2-3 min per clip (horizontal) or ~4-6 min (both formats). Each one cuts,
   captions, uploads to Typefully + saves to Drive.

> First run on a new episode prints `cleaned N stale clip output(s) from previous
> episode` — that's the safety net confirming it detected a new source and
> started clean. If you switch episodes and DON'T see that line, stop and check.

## For reviewers (publishing)

1. Open Typefully
2. Filter by tag `needs-review`
3. You'll see one draft per clip, each with:
   - The video already attached
   - The full long-form caption already written
   - A title like `01 — buyback that made 60B` so you know which clip it is
4. Review each one:
   - Watch the video plays correctly (~30 sec each)
   - Read the caption — edit if you'd phrase something differently
5. Hit publish when happy. Or schedule it.
6. Published drafts automatically leave the `needs-review` filter.

No matching captions to videos. No hunting in Drive. No tracking spreadsheet.
Typefully IS the workspace.

## Avoiding duplicate work

Multiple operators share the same Typefully accounts, so before running an
episode, claim it (a quick message in the team channel: "I've got the X
episode"). Two people running the same episode → same account = duplicate
drafts.

## What if a clip needs to be re-rendered?

If a caption is bad, or the clip boundaries are wrong:
1. Delete the Typefully draft
2. Re-run the command (or select different clips and run again)

The script is safe to re-run — a changed source URL wipes the previous episode's
files automatically, and same-episode re-runs reuse cached work.

## Where files live

- **Videos** — automatically copied to your Drive folder (`AppLovin Clips` shortcut under My Drive)
- **Drafts** — Typefully (the canonical place to find them)

## Recovery if something breaks

If a Typefully draft is missing video, or a caption is malformed:
1. Check the Drive folder — the captioned MP4 should be there as backup
2. Manually re-upload to Typefully if needed
3. Or re-run the command
