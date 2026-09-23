-- Store the raw Whisper transcript for each clip's time range so the
-- UI can show what was actually said next to Claude's generated
-- caption. Two failure modes this makes visible:
--   1. Claude hallucinates a caption that doesn't match the audio
--   2. Timestamps drift and the clip lands on different content
-- With this column, both are catchable at a glance instead of only
-- by watching the rendered MP4.

alter table public.clips
  add column if not exists transcript_raw text;
