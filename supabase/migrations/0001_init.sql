-- Clip Engine SaaS — initial schema
-- See ARCHITECTURE.md for design rationale

-- =============================================================================
-- Extensions
-- =============================================================================

create extension if not exists "pgcrypto";

-- =============================================================================
-- Profiles (one row per auth.users row)
-- =============================================================================

create table public.profiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  display_name    text,
  content_type    text,
  tier            text not null default 'free' check (tier in ('free', 'creator', 'pro')),
  created_at      timestamptz not null default now()
);

-- Auto-create a profile row when a new auth user signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, new.raw_user_meta_data->>'full_name');
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- =============================================================================
-- Projects
-- =============================================================================

create table public.projects (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  title           text,
  thumbnail_url   text,
  source_kind     text not null check (source_kind in ('youtube_url', 'upload')),
  source_ref      text not null,
  status          text not null default 'pending'
    check (status in ('pending', 'analyzing', 'awaiting_selection', 'rendering', 'done', 'failed')),
  speakers        jsonb,
  duration_secs   int,
  error_message   text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index projects_user_id_created_at_idx
  on public.projects (user_id, created_at desc);

-- =============================================================================
-- Clips
-- =============================================================================

create table public.clips (
  id                  uuid primary key default gen_random_uuid(),
  project_id          uuid not null references public.projects(id) on delete cascade,
  user_id             uuid not null references auth.users(id) on delete cascade,

  candidate_index     int not null,
  title               text not null,
  start_seconds       float not null,
  end_seconds         float not null,
  speaker_label       text,
  transcript_excerpt  text,
  pull_quote          text,

  selected            boolean not null default false,

  caption_x           text,
  caption_instagram   text,
  caption_youtube     text,
  caption_linkedin    text,

  aspect_ratio        text not null default '9:16'
    check (aspect_ratio in ('9:16', '1:1', '4:5', '16:9')),
  caption_style       jsonb,

  render_status       text not null default 'pending'
    check (render_status in ('pending', 'rendering', 'done', 'failed')),
  clip_storage_path   text,
  clip_expires_at     timestamptz,

  created_at          timestamptz not null default now()
);

create index clips_project_id_idx on public.clips (project_id);
create index clips_user_id_idx    on public.clips (user_id);
create index clips_expires_idx    on public.clips (clip_expires_at)
  where clip_expires_at is not null;

-- =============================================================================
-- Jobs (Modal worker invocation tracking)
-- =============================================================================

create table public.jobs (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid references public.projects(id) on delete cascade,
  clip_id         uuid references public.clips(id) on delete cascade,
  kind            text not null check (kind in ('analyze', 'render')),
  status          text not null default 'queued'
    check (status in ('queued', 'running', 'done', 'failed')),
  modal_call_id   text,
  started_at      timestamptz,
  finished_at     timestamptz,
  error_message   text,
  created_at      timestamptz not null default now()
);

create index jobs_project_id_idx on public.jobs (project_id);
create index jobs_status_idx     on public.jobs (status);

-- =============================================================================
-- Usage events (for tier enforcement in M2)
-- =============================================================================

create table public.usage_events (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  project_id      uuid references public.projects(id) on delete set null,
  event_type      text not null check (event_type in ('source_minutes', 'render_minutes', 'caption_rewrite')),
  quantity        numeric not null,
  created_at      timestamptz not null default now()
);

create index usage_events_user_id_created_at_idx
  on public.usage_events (user_id, created_at desc);
