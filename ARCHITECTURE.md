# Architecture — Clip Engine SaaS

> **Status:** v1 design. Targets Milestone 1 (closed beta).

## System diagram

```
┌─────────────────────────────────────────────────────────────────┐
│  Browser (creator user)                                          │
└──────────────────┬──────────────────────────────────────────────┘
                   │ HTTPS
                   ▼
┌─────────────────────────────────────────────────────────────────┐
│  Next.js 15 (App Router) on Vercel                               │
│                                                                  │
│  Pages:                                                          │
│    /, /pricing, /login, /signup                                 │
│    /dashboard, /project/[id], /project/[id]/clips               │
│                                                                  │
│  API routes:                                                     │
│    POST /api/projects/start       → enqueue analyze             │
│    GET  /api/projects/[id]        → poll project state          │
│    POST /api/projects/[id]/render → enqueue renders             │
│    POST /api/upload-url           → mint signed upload URL      │
│    GET  /api/clips/[id]/download  → mint signed download URL    │
└────┬────────────────────┬───────────────────────┬──────────────┘
     │                    │                       │
     │ auth + DB          │ signed upload/download│ HTTPS invoke
     ▼                    ▼                       ▼
┌────────────┐  ┌─────────────────────┐  ┌────────────────────────┐
│ Supabase   │  │ Supabase Storage    │  │ Modal (Python workers) │
│ Postgres   │  │                     │  │                        │
│ + Auth     │  │ uploads/            │  │ analyze_project(id)    │
│            │  │  (24h lifecycle OR  │  │  • pull source         │
│ profiles   │  │   delete on render) │  │  • Whisper GPU         │
│ projects   │  │                     │  │  • Claude → candidates │
│ clips      │  │ clips/              │  │  • generate captions   │
│ jobs       │  │  (7d free /         │  │  • write to DB         │
│ usage      │  │   ∞ paid)           │  │                        │
└────────────┘  └─────────────────────┘  │ render_clip(id)        │
                                          │  • cut + ratio + caps  │
                                          │  • upload clip         │
                                          │  • update DB           │
                                          └────────────────────────┘
```

## Stack decisions

| Layer | Choice | Why |
|---|---|---|
| Frontend | Next.js 15 (App Router) | Already on Vercel; familiar |
| Hosting | Vercel | Already paying; great DX |
| Auth | Supabase Auth | Email/password + Google out of the box |
| Database | Supabase Postgres | Bundled with auth; RLS for per-user isolation |
| Storage | Supabase Storage | Bundled; S3-compatible; lifecycle rules |
| Worker | Modal (Python) | GPU on-demand, long-running, pay-per-second, Python-native |
| LLM | Anthropic Claude | Already using it; caption quality matters |
| Transcription | faster-whisper (medium.en, GPU) | Best accuracy/speed tradeoff |
| Video | ffmpeg + stable-ts | Already proven in `clip-it.py` |
| Email | Resend | Simple API, generous free tier |
| Payments | Deferred to M2 (Stripe or Lemon Squeezy) | Not in v1 |

## Data model (Postgres)

```sql
-- auth.users is managed by Supabase Auth

create table profiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  display_name    text,
  content_type    text,
  tier            text not null default 'free',  -- 'free'|'creator'|'pro'
  created_at      timestamptz default now()
);

create table projects (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  title           text,
  thumbnail_url   text,
  source_kind     text not null,   -- 'youtube_url'|'upload'
  source_ref      text not null,   -- URL or storage path
  status          text not null,   -- 'pending'|'analyzing'|'awaiting_selection'|'rendering'|'done'|'failed'
  speakers        jsonb,
  duration_secs   int,
  error_message   text,
  created_at      timestamptz default now(),
  updated_at      timestamptz default now()
);

create table clips (
  id                  uuid primary key default gen_random_uuid(),
  project_id          uuid not null references projects(id) on delete cascade,
  user_id             uuid not null references auth.users(id) on delete cascade,

  candidate_index     int not null,
  title               text not null,
  start_seconds       float not null,
  end_seconds         float not null,
  speaker_label       text,
  transcript_excerpt  text,
  pull_quote          text,

  selected            boolean default false,

  caption_x           text,
  caption_instagram   text,
  caption_youtube     text,
  caption_linkedin    text,

  aspect_ratio        text default '9:16',
  caption_style       jsonb,       -- {font, color_text, color_outline, color_highlight, position, animation}

  render_status       text default 'pending',
  clip_storage_path   text,        -- not a URL; mint signed URLs on read
  clip_expires_at     timestamptz,

  created_at          timestamptz default now()
);

create table jobs (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid references projects(id) on delete cascade,
  clip_id         uuid references clips(id) on delete cascade,
  kind            text not null,   -- 'analyze'|'render'
  status          text not null,   -- 'queued'|'running'|'done'|'failed'
  modal_call_id   text,
  started_at      timestamptz,
  finished_at     timestamptz,
  error_message   text
);

create table usage_events (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  project_id      uuid references projects(id),
  event_type      text not null,   -- 'source_minutes'|'render_minutes'|'caption_rewrite'
  quantity        numeric not null,
  created_at      timestamptz default now()
);
```

**RLS:** every table scoped to `auth.uid() = user_id`. Cross-user reads impossible at the database level.

## Storage layout

```
supabase-storage/
├── uploads/
│   └── {user_id}/{project_id}/source.{ext}
│        ↳ deleted when render completes for all selected clips
│        ↳ OR auto-deleted 24h after upload if no render kicked off
└── clips/
    └── {user_id}/{project_id}/{clip_id}.mp4
         ↳ free tier: lifecycle rule deletes after 7 days
         ↳ paid tier: no expiry
```

All buckets private. Access only via signed URLs minted server-side.

## Worker (Modal)

Two functions, both invoked from Next.js API routes.

### `analyze_project(project_id)`

1. Read project row from Postgres.
2. Pull source:
   - **upload:** download from `uploads/{user_id}/{project_id}/source.*`.
   - **youtube_url:** `yt-dlp` into ephemeral disk → upload to `uploads/` bucket so render step can reuse without re-downloading.
3. Run `faster-whisper medium.en` on GPU. Output: full transcript with word-level timestamps.
4. Call Claude with the transcript + speaker labels + voice system prompt. Output: JSON array of 15-25 candidates with `{title, start_seconds, end_seconds, speaker, pull_quote, transcript_excerpt}`.
5. For each candidate, call Claude again (small prompt) to generate 4 captions: X / Instagram / YouTube / LinkedIn.
6. Insert candidates into `clips` table.
7. Update `projects.status = 'awaiting_selection'`.
8. Send email: "Your clips are ready to pick."

### `render_clip(clip_id)`

1. Read clip + project rows.
2. Pull source from `uploads/` bucket.
3. Refine in/out timestamps with `silencedetect` (logic from `clip-it.py`).
4. `ffmpeg` cut + ratio reframe. For 9:16, run vertical face-tracking from `verticalize.py`.
5. `stable-ts` re-transcribe just the cut → word-level captions.
6. Burn captions onto video with the chosen style (font, color, position, animation).
7. Upload final MP4 to `clips/{user_id}/{project_id}/{clip_id}.mp4`.
8. Update `clips.clip_storage_path` + `clip_expires_at` (now+7d for free, NULL for paid).
9. Update `clips.render_status = 'done'`.
10. If this is the last pending render for the project, delete source from `uploads/` and send "All clips ready" email.

## Frontend ↔ worker contract

| User action | API route | What it does | Worker call |
|---|---|---|---|
| Start project | `POST /api/projects/start` | Insert `projects` row | `analyze_project.spawn(id)` |
| Poll status | `GET /api/projects/[id]` | DB read | — |
| Render selected | `POST /api/projects/[id]/render` | Update `clips.selected`, store style/ratio | `render_clip.spawn(clip_id)` × N |
| Download clip | `GET /api/clips/[id]/download` | Mint signed URL (1h expiry) | — |
| Get upload URL | `POST /api/upload-url` | Mint signed upload URL | — |

## Auth flow

Supabase Auth handles everything. JWT in cookies. RLS policies enforce per-user data access at the DB. No custom auth code.

## Cost model (per active user/month)

| Item | Free (30 min) | Pro (20 hr) |
|---|---|---|
| Modal GPU (Whisper) | $0.50 | $20 |
| Modal CPU (render) | $0.30 | $12 |
| Claude API | $0.20 | $8 |
| Supabase storage | ~$0.01 | ~$1 |
| Vercel | shared | shared |
| **Total cost** | **~$1** | **~$41** |
| **Revenue** | $0 | $79 |
| **Margin** | -$1 (loss leader) | ~48% |

## Security & privacy

- All data scoped per-user via Supabase RLS.
- Source videos deleted after render completes or 24h timeout.
- All downloads via signed URLs with 1h expiry.
- No PII shared with Claude (only transcripts + speaker labels the user provided).
- HTTPS everywhere.
- No third-party trackers in v1.

## Explicitly not building

- Mobile app
- Public API / webhooks
- Team accounts / SSO / SAML
- Self-hosted / on-prem option
- Custom domains per user
- Direct social posting in v1 (download only)
