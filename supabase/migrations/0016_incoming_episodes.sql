-- Slice 2 of the watchlist flow: the triage queue.
--
-- The Modal poller walks `watched_feeds` every few hours, fetches
-- each feed's latest episodes, and inserts anything new here with
-- status='new'. The user's /incoming page lists these; clicking
-- Analyze creates a project, kicks the existing analyze pipeline,
-- and flips status='analyzing'. Clicking Skip sets status='skipped'.
--
-- Unique on (feed_id, source_video_id) keeps the poller idempotent:
-- re-polling the same feed inserts nothing new.
--
-- `project_id` is set when the user clicks Analyze — it's the link
-- back to the created project row so the UI can show status + jump
-- to the clips board when analyze finishes.

create table if not exists public.incoming_episodes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  feed_id uuid not null references public.watched_feeds(id) on delete cascade,
  source_video_id text not null, -- YouTube video ID (dQw4w9WgXcQ)
  source_url text not null,       -- full canonical URL we hand to yt-dlp
  title text,
  description text,               -- first ~2000 chars; used in Context block at analyze time
  thumbnail_url text,
  duration_secs integer,
  published_at timestamptz,
  status text not null default 'new',
    -- 'new' | 'analyzing' | 'analyzed' | 'skipped'
  project_id uuid references public.projects(id) on delete set null,
  discovered_at timestamptz not null default now(),
  acted_at timestamptz,            -- when user clicked Analyze or Skip
  unique (feed_id, source_video_id)
);

create index if not exists incoming_episodes_user_status_idx
  on public.incoming_episodes (user_id, status, discovered_at desc);

alter table public.incoming_episodes enable row level security;

create policy "incoming_episodes: read own"
  on public.incoming_episodes for select
  using (user_id = auth.uid());

create policy "incoming_episodes: insert own"
  on public.incoming_episodes for insert
  with check (user_id = auth.uid());

create policy "incoming_episodes: update own"
  on public.incoming_episodes for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "incoming_episodes: delete own"
  on public.incoming_episodes for delete
  using (user_id = auth.uid());
