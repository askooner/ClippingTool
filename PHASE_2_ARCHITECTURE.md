# Phase 2 — Architecture & Build Plan

> **Scope (2026-05-13):** 1-2 collaborators total. Both can start new episodes
> from any device with a web browser. Single shared password protects the
> Vercel route. One Typefully account, one Drive folder, one Anthropic API key
> — all shared. No per-user logins, no activity log. Roughly half the scope
> of a normal multi-tenant app.


## The big picture

```
                  ┌─────────────────────────────────────┐
                  │  Vercel (Next.js frontend + API)    │
                  │                                     │
   YouTube URL ──▶│  /api/start  → enqueue job          │
   + speaker      │  /api/status → poll job state       │
   labels         │  /api/select → user picks clips     │
                  │  /api/finalise → trigger output     │
                  └──────────────┬──────────────────────┘
                                 │ HTTP enqueue (signed payload)
                                 ▼
                  ┌─────────────────────────────────────┐
                  │  Modal worker (Python)              │
                  │                                     │
                  │  • yt-dlp download                  │
                  │  • whisper full-episode transcribe  │
                  │  • Claude API call (Phase 1 prompt) │
                  │  • returns clip list + drafts       │
                  │                                     │
                  │  After user selection:              │
                  │  • silencedetect refine timestamps  │
                  │  • ffmpeg cut + stable-ts caption   │
                  │  • Drive resumable upload           │
                  │  • Typefully media upload + draft   │
                  └──────────────┬──────────────────────┘
                                 │
                                 ▼
                  ┌─────────────────────────────────────┐
                  │  Outputs                            │
                  │  • Google Drive: captioned MP4s     │
                  │  • Typefully: drafts (video + text) │
                  └─────────────────────────────────────┘
```

## Why Modal for the worker (not Vercel)

Vercel serverless functions cap at 300s on Pro. Our pipeline needs:

| Step | Time on a 90-min episode |
|------|--------------------------|
| Download via yt-dlp | 30-60s |
| Whisper transcribe (full episode for clip-finding) | 8-15 min on CPU, 1-2 min on GPU |
| Claude API call (Phase 1 prompt) | 30-90s |
| Per clip: cut + stable-ts + caption | 1-2 min each |
| Typefully upload + draft creation per clip | 10-30s each |

That's 15-45 minutes total. Won't fit in any serverless platform.

**Modal** (modal.com) is the best fit:
- Pay-per-second of compute
- Long-running functions (default 5 min, easily raised)
- GPU on demand for Whisper (faster transcription = lower cost)
- Python-native — direct port of `clip-it.py`
- No always-on box, no bill when idle
- Estimated cost per episode: ~$0.50 (GPU transcribe + CPU ffmpeg + minutes of compute)

Alternatives considered:
- **Railway/Fly.io**: persistent box, $5-15/month minimum, no GPU for Whisper
- **AWS Lambda**: 15-min timeout, would need to chunk the pipeline awkwardly
- **Cloudflare Workers**: no ffmpeg, no Whisper, hard pass

## Why Drive resumable upload (not MCP)

The MCP `create_file` tool we tested needs base64 content in a single API request.
For 100-300MB videos, request payloads blow past API limits. Drive's
resumable upload API ([documented here](https://developers.google.com/workspace/drive/api/guides/manage-uploads#resumable))
chunks the upload over multiple requests and handles files of any size.

The Modal worker authenticates once via OAuth (or a service account), then
streams clip files directly into the user's specified folder.

## Why Typefully v2 (not v1)

Typefully migrated to v2 in 2025 with a new platforms structure that supports
attaching media to drafts. v1 doesn't support video attachment cleanly. Our pipeline:

```python
# Step 1: get presigned upload URL
POST https://api.typefully.com/v2/social-sets/{social_set_id}/media/upload
Headers: Authorization: Bearer {api_key}
Body: {"file_name": "clip_buyback.mp4"}
Response: {"media_id": "<uuid>", "upload_url": "https://s3..."}

# Step 2: PUT the file bytes to the presigned URL (no extra headers)
PUT {upload_url}
Body: <raw mp4 bytes>

# Step 3: create the draft with the media attached
POST https://api.typefully.com/v2/social-sets/{social_set_id}/drafts
Headers: Authorization: Bearer {api_key}
Body: {
  "platforms": {
    "x": {
      "enabled": true,
      "posts": [{"text": "<post text>", "media_ids": ["<uuid>"]}],
      "settings": {}
    }
  }
}
```

**Critical**: `social-set-id` goes in the URL path only, NEVER in the body. This
caused a silent 24-hour outage in `founder-mode` (memory: `typefully_api_payload.md`).

## Frontend flow (Vercel + Next.js)

```
┌── /new-episode ─────────────────────────────┐
│ [paste YouTube URL]                          │
│ [enter speakers — Speaker 1 = ?, 2 = ?, ...] │
│ [Start]                                      │
└──────────────────────────────────────────────┘
                  ↓ job submitted to Modal
┌── /job/<id> ────────────────────────────────┐
│ Status: transcribing ████░░░░░░░ 35%        │
│ (auto-polls /api/status)                    │
└──────────────────────────────────────────────┘
                  ↓ Phase 1 returns clips
┌── /job/<id>/select ─────────────────────────┐
│ □ Clip 1: The $6B buyback (5 min)           │
│ □ Clip 12: China deal (7.5 min)             │
│ □ Clip 17: 40% cuts (4 min)                 │
│ ... (all 22 candidates shown)               │
│                                              │
│ Preview transcript & draft post on hover    │
│                                              │
│ [Generate selected]                          │
└──────────────────────────────────────────────┘
                  ↓ Modal cuts, captions, uploads
┌── /job/<id>/done ───────────────────────────┐
│ ✓ Drive: 3 clips uploaded                   │
│ ✓ Typefully: 3 drafts created               │
│ [Open Drive folder] [Open Typefully]        │
└──────────────────────────────────────────────┘
```

## Required credentials (one-time setup)

For 1-2 users, all credentials are shared via Vercel env vars:

1. **Google Drive** — service account JSON key. Share the target Drive folder
   with the service account's email. Simpler than OAuth (no refresh token
   rotation, no per-user consent screens).
2. **Typefully** — API key from `typefully.com/settings/integrations`.
   Identify the `social_set_id` for the X account drafts should go to.
3. **Modal** — Modal account, CLI auth. Free tier covers expected volume
   (5-10 episodes/week).
4. **Claude API** — Anthropic API key (Timothy already has one for
   content-engine; can reuse or get a fresh one for budget separation).
5. **Vercel** — already set up.
6. **Shared password** — one `APP_PASSWORD` env var on Vercel. Both users
   know it. Used as basic auth or a Next.js middleware gate on every route.

## Build sequence (revised for 1-2 user scope)

Prerequisite: Typefully push validated locally first (see TYPEFULLY VALIDATION
section at bottom). Don't start the build until that's confirmed working.

1. **Modal worker scaffold** (1-2 hours)
   - Port `clip-it.py` to a Modal function. The Typefully + Drive logic is
     already proven by the local validation — direct port.
   - Verify GPU Whisper transcription works on a real episode
   - Worker exposes two functions: `analyze_episode(url, speakers)` and
     `process_selected_clips(config_with_selections)`

2. **Drive service account setup** (30 min)
   - Create service account in Google Cloud Console
   - Share the AppLovin Clips folder with the SA email
   - Test resumable upload of a 200MB file from Modal

3. **Claude API call inside Modal** (30 min)
   - Programmatic Phase 1 prompt
   - Robust JSON parsing with retry on malformed output

4. **Vercel frontend** (2-3 hours, simplified scope)
   - Single password gate via Next.js middleware
   - Three pages: paste-URL form, clips-selection list, done-summary
   - Polling job state from Modal via /api/status
   - NO user management, NO per-user dashboards

5. **End-to-end test** (30 min)
   - Real episode, real user flow, verify Drive + Typefully outputs land

**Total: ~5-7 hours of focused build.** Achievable in 2 sessions.

Cut vs original scope: no NextAuth Google login (~1.5 hours saved), no
per-user state (~30 min), simpler frontend (~1 hour).

## Typefully validation (do this first)

Run this on your Mac before any cloud build starts. If it lands a draft
in Typefully with the test video attached + `needs-review` tag, the
integration is solid and the Modal port is mechanical. If not, fix
whatever's wrong locally first.

```bash
cd ~/Desktop/applovin-clips-test
cp .env.example .env
open -e .env   # fill in TYPEFULLY_API_KEY and SOCIAL_SET_ID
source .env && python3 -c "[test snippet — see chat for exact code]"
```

Don't move to Modal until this single-clip test succeeds.

## Known risks

- **Drive OAuth refresh token expiry**: Google rotates these aggressively if
  unused. The worker needs to handle 401 and surface a re-auth flow.
- **Whisper accuracy on names/jargon**: `small.en` is fine for general content
  but may mis-transcribe "AppLovin", specific founder names, etc. Upgrade path:
  switch worker to `medium.en` (~3x slower, ~3x more accurate on proper nouns).
- **Typefully scheduling**: the v2 API supports `schedule-date` but the user
  hasn't decided if drafts should be auto-scheduled or held for manual review.
  Default: hold as drafts (no schedule).

## Cost model

Per-episode cost roughly:
- Modal GPU compute (Whisper full episode + 3 clip captions): ~$0.30-0.50
- Anthropic API call (Phase 1 prompt with full transcript): ~$0.10-0.20
- Drive storage: free under 15GB
- Typefully: included in subscription, no per-API-call cost
- Vercel: free tier handles the frontend

**Total: ~$0.50-0.80 per episode processed.**

For 5 episodes/week, ~$15-20/month. Negligible relative to the time saved.
