-- Caption guide output: three hook options (recommended first) and the
-- human check list + sources, alongside caption_x.
alter table public.clips
  add column if not exists caption_hooks jsonb,
  add column if not exists caption_notes jsonb;
