# Clip Engine — product vision and current state

## What this is (long-term)

An end-to-end short-form content pipeline for creators, agencies, and
personal automation. One flow from a long-form video (YouTube URL or
uploaded MP4) all the way to scheduled posts on every social platform
the creator cares about.

Pipeline:

    long-form input → transcript → AI-picked clips → styled render → scheduled post

The current app already handles input → clips → styled render → download.
The remaining half of the vision is what turns this into a product:

**Scheduling / distribution layer (not yet built):**
- Typefully push (X threads/posts) — first, cheapest, easiest API
- Instagram Reels
- TikTok
- YouTube Shorts
- LinkedIn video
- Buffer / Hootsuite / other schedulers as generic backends

The value promise: paste a link, pick clips, everything lands in your
scheduler queues with the right caption per platform (we already
generate `caption_x` / `caption_instagram` / `caption_youtube` /
`caption_linkedin` at analyze time — they've been sitting unused).

## Personal use vs SaaS

Two phases:

1. **Now (personal automation).** The user runs multiple X accounts
   across different niches (Founder Mode + others). This tool exists
   to make posting to those accounts frictionless — paste, pick,
   schedule, done. Cost model: pay-as-you-go infra, no revenue side.
2. **Later (product).** Same core flow sold to clipping agencies,
   creator teams, and creators themselves. Positioning:
   "clipping agency replacement," ~$30-50/clip is the market rate.
   Gross margins are absurd — see `worker/app.py` per-project cost
   math (~$1.50-2.00 marginal per hour-long podcast).

## Non-goals (things we've explicitly said no to)

- Being a general video editor. No timeline UI. AI picks the ranges;
  the user only picks WHICH candidates to render.
- Being a clip *hosting* platform. We generate and ship — someone
  else's platform (Twitter, TikTok, IG) is where clips live.
- Storing source video long-term. We keep it in Supabase Storage
  only long enough to render, then clean up.

## Current stack (as of this doc)

- **Frontend:** Next.js 16 (App Router, Turbopack, async request APIs,
  `proxy.ts` renamed from middleware). See `web/AGENTS.md` — this is
  NOT the Next.js in most training data.
- **Auth + DB + Storage:** Supabase (RLS, TUS resumable uploads for
  large files, service-role writes from the worker).
- **Worker:** Modal (T4 GPU, Volume-cached sources, HTTPS dispatchers).
- **Transcription:** faster-whisper `medium.en` on T4.
- **Clip finding:** Anthropic Claude Sonnet 4.5, prompt in
  `worker/prompt.py` (BigBrainBizness-derivative caption voice).
- **URL ingest:** yt-dlp via Webshare rotating residential proxy
  (datacenter IPs are blocked by YouTube). Audio-only for analyze,
  per-segment 1080p for render (bandwidth-efficient + higher
  quality — see slice 4A commit).
- **Encoding:** ffmpeg + libass, CRF 22 aac 160k, Anton font baked
  into the heavy image for reels look.

## What ships today

- Paste YouTube URL or upload up to 5 GB (TUS-chunked).
- AI-picked clip candidates (20-120s hard, 30-90s sweet spot).
- Per-project style panel: aspect ratio, font, size, position,
  colors, words-per-chunk. Live CSS preview beside the panel.
- 1080p render with burned captions, downloadable MP4.
- Come back any time — every candidate ever generated for a project
  stays visible; tick more and render more without re-analyzing.
- Auto-polling so nobody has to F5.

## Roadmap in priority order (as of this doc)

1. **Typefully push** (slice 4) — one button on each rendered clip
   that queues the MP4 + `caption_x` in the user's Typefully drafts.
   API is small and well-documented. Multi-account support (slice 5)
   goes on top of this once the single-account version works.
2. **Instagram / TikTok / YouTube Shorts push** — via Meta Graph API,
   TikTok Business API, YouTube Data API. Each is its own auth dance,
   so treat as separate slices.
3. **Batch mode** — one URL/upload spawns clip candidates that push
   themselves into scheduling queues on approval, no manual
   render-then-copy loop.
4. **Product-facing niceties** (only once personal flow feels great):
   team accounts, per-project brand kits, revision history on renders,
   webhook out to Zapier/Make for arbitrary destinations.

## Things worth NOT losing

- Every clip candidate is preserved in Supabase forever; users can
  come back and render more without paying analyze costs again.
- Captions per platform are generated at analyze time even when we
  don't yet use them all — schedulers will pick them up as they come
  online. Don't drop those fields.
- Bandwidth is real money on the residential-proxy tier. Any feature
  that would re-pull a source for a URL project should first check
  the audio cache and use `--download-sections` for segments.

## Sensitive plumbing (don't blindly touch)

- `_yt_dlp_run` in `worker/app.py` — proxy env plumbing is fragile;
  Modal secrets have historically arrived with hidden non-ASCII chars
  from paste-through-terminal. Keep the sanity check.
- TUS resumable upload path (`_tus_upload`) — required because
  Supabase's single-shot upload caps at 50 MB.
- `_maybe_finalize_project` — flips project.status back to "done" once
  every selected clip resolves. Handles both first-time render and
  come-back-and-render-more.

## Design

Before any UI change, read `DESIGN.md`. If a change conflicts with it, stop and ask instead of improvising.
