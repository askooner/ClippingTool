-- Row-level security: every table scoped to auth.uid() = user_id.
-- Cross-user reads are impossible at the database level.

alter table public.profiles      enable row level security;
alter table public.projects      enable row level security;
alter table public.clips         enable row level security;
alter table public.jobs          enable row level security;
alter table public.usage_events  enable row level security;

-- -----------------------------------------------------------------------------
-- profiles
-- -----------------------------------------------------------------------------

create policy "profiles: read own"
  on public.profiles for select
  using (auth.uid() = id);

create policy "profiles: update own"
  on public.profiles for update
  using (auth.uid() = id);

-- INSERT happens via the on_auth_user_created trigger (security definer),
-- so no INSERT policy needed for end users.

-- -----------------------------------------------------------------------------
-- projects
-- -----------------------------------------------------------------------------

create policy "projects: read own"
  on public.projects for select
  using (auth.uid() = user_id);

create policy "projects: insert own"
  on public.projects for insert
  with check (auth.uid() = user_id);

create policy "projects: update own"
  on public.projects for update
  using (auth.uid() = user_id);

create policy "projects: delete own"
  on public.projects for delete
  using (auth.uid() = user_id);

-- -----------------------------------------------------------------------------
-- clips
-- -----------------------------------------------------------------------------

create policy "clips: read own"
  on public.clips for select
  using (auth.uid() = user_id);

create policy "clips: insert own"
  on public.clips for insert
  with check (auth.uid() = user_id);

create policy "clips: update own"
  on public.clips for update
  using (auth.uid() = user_id);

create policy "clips: delete own"
  on public.clips for delete
  using (auth.uid() = user_id);

-- -----------------------------------------------------------------------------
-- jobs (read-only for end users; worker uses service-role key to write)
-- -----------------------------------------------------------------------------

create policy "jobs: read own via project"
  on public.jobs for select
  using (
    project_id in (select id from public.projects where user_id = auth.uid())
  );

-- -----------------------------------------------------------------------------
-- usage_events (read-only for end users; worker writes via service-role key)
-- -----------------------------------------------------------------------------

create policy "usage_events: read own"
  on public.usage_events for select
  using (auth.uid() = user_id);
