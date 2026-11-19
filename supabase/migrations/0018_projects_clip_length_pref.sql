-- Per-project clip length preference, passed to the clip-selection
-- prompt as a soft preference (worker/prompt.py LENGTH_PREFS). It
-- steers which moments get picked; it never cuts a thought short.
alter table public.projects
  add column if not exists clip_length_pref text not null default 'any'
    check (clip_length_pref in ('short', 'medium', 'any'));
