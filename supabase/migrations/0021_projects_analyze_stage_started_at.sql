-- When the current analyze stage began, so progress estimates come
-- from the server clock and survive leaving and reopening the page.
alter table public.projects
  add column if not exists analyze_stage_started_at timestamptz;
