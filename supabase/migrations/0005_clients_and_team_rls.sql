-- Pivot from B2C SaaS to internal agency tool.
--
-- Adds:
--   * `clients` table (the people paying us for clips)
--   * `projects.client_id` foreign key
--
-- Loosens RLS: any authenticated operator (you + VAs) sees and edits
-- all team data. user_id still tracks WHO created each row for audit,
-- but isolation isn't enforced anymore — this is a small trusted team,
-- not a multi-tenant SaaS.

-- ─────────────────────────────────────────────────────────────────────
-- clients table
-- ─────────────────────────────────────────────────────────────────────

create table if not exists public.clients (
  id                     uuid primary key default gen_random_uuid(),
  name                   text not null,
  contact_note           text,
  default_aspect_ratio   text default '9:16'
    check (default_aspect_ratio in ('9:16', '1:1', '4:5', '16:9')),
  default_caption_style  jsonb,
  watermark_text         text,
  archived               boolean not null default false,
  created_by             uuid references auth.users(id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

create index if not exists clients_name_idx
  on public.clients (lower(name)) where archived = false;

-- ─────────────────────────────────────────────────────────────────────
-- projects gains a client foreign key
-- ─────────────────────────────────────────────────────────────────────

alter table public.projects
  add column if not exists client_id uuid
  references public.clients(id) on delete set null;

create index if not exists projects_client_id_idx
  on public.projects (client_id);

-- ─────────────────────────────────────────────────────────────────────
-- RLS: replace per-user policies with team-wide ones
-- ─────────────────────────────────────────────────────────────────────

alter table public.clients enable row level security;

create policy "clients: team read"
  on public.clients for select to authenticated using (true);
create policy "clients: team insert"
  on public.clients for insert to authenticated with check (true);
create policy "clients: team update"
  on public.clients for update to authenticated using (true);
create policy "clients: team delete"
  on public.clients for delete to authenticated using (true);

-- projects
drop policy if exists "projects: read own"   on public.projects;
drop policy if exists "projects: insert own" on public.projects;
drop policy if exists "projects: update own" on public.projects;
drop policy if exists "projects: delete own" on public.projects;

create policy "projects: team read"
  on public.projects for select to authenticated using (true);
create policy "projects: team insert"
  on public.projects for insert to authenticated with check (true);
create policy "projects: team update"
  on public.projects for update to authenticated using (true);
create policy "projects: team delete"
  on public.projects for delete to authenticated using (true);

-- clips
drop policy if exists "clips: read own"   on public.clips;
drop policy if exists "clips: insert own" on public.clips;
drop policy if exists "clips: update own" on public.clips;
drop policy if exists "clips: delete own" on public.clips;

create policy "clips: team read"
  on public.clips for select to authenticated using (true);
create policy "clips: team insert"
  on public.clips for insert to authenticated with check (true);
create policy "clips: team update"
  on public.clips for update to authenticated using (true);
create policy "clips: team delete"
  on public.clips for delete to authenticated using (true);

-- jobs (team can read; writes happen via service-role from the worker)
drop policy if exists "jobs: read own via project" on public.jobs;
create policy "jobs: team read"
  on public.jobs for select to authenticated using (true);

-- usage_events kept around but no longer enforced; team can read
drop policy if exists "usage_events: read own" on public.usage_events;
create policy "usage_events: team read"
  on public.usage_events for select to authenticated using (true);

-- ─────────────────────────────────────────────────────────────────────
-- Storage RLS: any operator can read/write both buckets
-- ─────────────────────────────────────────────────────────────────────

drop policy if exists "uploads: read own"   on storage.objects;
drop policy if exists "uploads: insert own" on storage.objects;
drop policy if exists "uploads: delete own" on storage.objects;
drop policy if exists "clips: read own"     on storage.objects;

create policy "uploads: team read"
  on storage.objects for select to authenticated
  using (bucket_id = 'uploads');
create policy "uploads: team insert"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'uploads');
create policy "uploads: team delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'uploads');

create policy "clips: team read"
  on storage.objects for select to authenticated
  using (bucket_id = 'clips');
