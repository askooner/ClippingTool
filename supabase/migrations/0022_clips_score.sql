-- How strong Claude thinks a clip is (1-5). Drives "Top picks" on the
-- review list; null on clips from before scoring existed.
alter table public.clips
  add column if not exists score smallint;
