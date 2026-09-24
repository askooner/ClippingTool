-- Per-clip style override support. When a user tunes the style
-- panel in "this clip only" mode, we flag the clip as
-- style_locked=true so a batch render pass won't overwrite it.

alter table public.clips
  add column if not exists style_locked boolean not null default false;
