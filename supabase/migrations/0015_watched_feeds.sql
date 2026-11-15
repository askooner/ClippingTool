-- Slice 1 of the watchlist flow: a per-user list of podcast/show
-- feeds the engine should monitor. Each row is one channel the user
-- wants to be alerted about; the Modal poller (built in slice 2)
-- walks this table every few hours and inserts new episodes into
-- the `incoming_episodes` queue for the user to triage.
--
-- `kind` is a text column instead of an enum so adding a new source
-- type later (podcast RSS, substack video, etc.) is config-only.
-- `source_ref` is the stable identifier for that kind:
--   - youtube_channel  → YouTube channel ID (UCxxxxxxxxxxxxxxxxxxxxxx)
--   - youtube_handle   → the @handle (we normalize to channel ID at
--                        add time if we can, but keep the handle as
--                        display + fallback)
--   - rss              → feed URL
--
-- Title + thumbnail are resolved at add time via yt-dlp metadata
-- so the watchlist UI shows a real channel name / avatar instead
-- of a bare URL.

create table if not exists public.watched_feeds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'youtube_channel',
  source_ref text not null,
  title text,
  thumbnail_url text,
  active boolean not null default true,
  added_at timestamptz not null default now(),
  last_polled_at timestamptz,
  unique (user_id, kind, source_ref)
);

create index if not exists watched_feeds_user_active_idx
  on public.watched_feeds (user_id, active)
  where active;

alter table public.watched_feeds enable row level security;

create policy "watched_feeds: read own"
  on public.watched_feeds for select
  using (user_id = auth.uid());

create policy "watched_feeds: insert own"
  on public.watched_feeds for insert
  with check (user_id = auth.uid());

create policy "watched_feeds: update own"
  on public.watched_feeds for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "watched_feeds: delete own"
  on public.watched_feeds for delete
  using (user_id = auth.uid());
