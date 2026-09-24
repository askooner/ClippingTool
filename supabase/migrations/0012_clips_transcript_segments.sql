-- Store the per-segment whisper transcript for each clip so the
-- candidate preview can render LIVE captions in sync with playback
-- (words appear as the speaker says them, matching what libass will
-- burn at render time). Each row is a list of {start, end, text}
-- normalized to clip-relative seconds (start=0 at clip start).

alter table public.clips
  add column if not exists transcript_segments jsonb;
