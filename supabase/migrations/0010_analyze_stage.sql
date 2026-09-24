-- Live progress tracking for the analyze phase so users don't
-- stare at "Transcribing + finding clips…" for 10 minutes with
-- no signal that anything is happening.

alter table public.projects
  add column if not exists analyze_stage text,
  add column if not exists analyze_stage_pct int not null default 0,
  add column if not exists analyze_started_at timestamptz;
