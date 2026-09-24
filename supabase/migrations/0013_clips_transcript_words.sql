-- Word-level whisper timestamps per clip. Array of
-- {word, start, end} normalized to clip-relative seconds
-- (start=0 at clip start). Drives frame-accurate caption sync
-- in the preview so we don't have to estimate word timings from
-- segment boundaries.

alter table public.clips
  add column if not exists transcript_words jsonb;
