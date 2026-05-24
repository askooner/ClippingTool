# Product Spec — Clip Engine SaaS

> **Status:** v1 design. Pre-build. Pricing is a placeholder pending real-user validation in M2.

## What this is

A SaaS for creators and podcasters that turns long-form video into a high volume of short, branded, ready-to-post clips — without paying editors.

## Who it's for

- Solo creators and podcasters who publish hour-long content (interviews, monologues, panels).
- People currently paying $300-$1500/month to clipping editors for what is largely mechanical work.
- **Not for:** agencies (yet), enterprise (ever), short-form-native creators (wrong content shape).

## Core promise

> Paste a YouTube link or upload a video. Get 15-25 candidate clips in ~10 minutes. Pick the ones you like, choose your style, download. Ready to post to X, Instagram, YouTube Shorts, and LinkedIn.

## Differentiation

1. **Voice-trained captions.** Caption generation isn't generic. It writes in a specific recognisable voice via a system prompt + curated example bank per platform. Fine-tuned in M3 once we have usage data.
2. **No editor in the loop.** End-to-end automation. The user only makes creative decisions (which clips, what style), never technical ones (no Terminal, no Premiere, no installs).
3. **Volume-first pricing.** Built around minutes processed, not seat count. Heavy users get rewarded.

## User journey

### 1. Landing page
- Hero: "Turn a podcast into 20 clips in 10 minutes."
- 60-second demo video.
- 3 example clips (real, embedded).
- CTA: "Start free — no credit card."

### 2. Sign-up
- Email/password OR Google OAuth (Supabase Auth).
- No credit card in v1 beta.
- One onboarding question: "What kind of content do you make?" — drives caption tone defaults.

### 3. Dashboard
- Grid of past projects (thumbnail, title, clip count, date).
- "New project" CTA.
- Sidebar: Projects, Settings, Logout.

### 4. New project
- Two input modes:
  - **Paste URL** (YouTube, Vimeo, direct MP4 link).
  - **Upload file** (drag-drop, up to 5GB, MP4/MOV/MP3).
- Optional: episode title, speaker labels (auto-detected from transcript if blank).
- CTA: "Find clips."

### 5. Processing screen
- Live status: Uploading → Transcribing → Finding clips → Done.
- Estimated time shown.
- Email when ready (user can close the tab).

### 6. Clips picker
- 15-25 candidate clips as cards: title, duration, speaker, pull quote, transcript excerpt, hover preview.
- Per-clip checkbox + bulk select / clear.
- "Continue with N selected" CTA.

### 7. Style panel
Applied per-clip or batch.
- **Aspect ratio:** 9:16 (Shorts/Reels), 1:1 (square), 4:5 (IG feed), 16:9 (YouTube).
- **Caption style:**
  - Font: 5-8 presets (Inter Bold, Impact, Anton, etc.).
  - Color: text + outline + highlight word.
  - Position: bottom / middle / top.
  - Animation: word-by-word pop / karaoke / static.
- **Caption text per platform:** auto-generated in user's voice for X / Instagram / YouTube / LinkedIn — editable inline.
- Live preview on a sample frame.

### 8. Render
- Worker cuts, reframes, captions each selected clip in parallel.
- Per-clip progress bars.
- Email when complete.

### 9. Library
- Grid of finished clips per project.
- Download MP4 (single or bulk ZIP).
- Copy caption text per platform.
- Clips visible for 7 days (free) / forever (paid).

## Pricing tiers

Defined now so the architecture supports them. **Not enforced in v1 beta** — beta users get Pro limits free.

### Free
- 30 minutes of source video / month
- 9:16 ratio only
- 2 caption styles
- 7-day clip retention
- Watermark in corner
- 1 caption rewrite per clip

### Creator — $29/mo (placeholder)
- 5 hours of source video / month
- All aspect ratios
- All caption styles
- 30-day clip retention
- No watermark
- Unlimited caption rewrites

### Pro — $79/mo (placeholder)
- 20 hours / month
- Permanent clip library
- Priority render queue
- Custom caption examples (upload your own bank)
- Early access to new features

## Out of scope for v1

- Team seats / multi-user accounts
- Public API / webhooks
- Direct posting to social platforms (download only; Typefully connect in M3)
- Mobile app
- Custom-trained caption voice (system prompt + examples only in v1)
- Editing beyond cut + ratio + caption (no overlays, b-roll, music)
- Multi-language transcription/captions
