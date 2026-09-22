-- Give clips a place to persist why a render failed, so the UI can
-- show it without having to go dig in the Modal logs.

alter table public.clips
  add column if not exists error_message text;
