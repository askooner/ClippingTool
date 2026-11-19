-- Analyze flags clips that hit the max clip length
-- (worker/clipping.py MAX_CLIP_SECONDS) — i.e. no real end was found
-- inside it, so the clip was clamped to the ceiling. Long clips that
-- end on their own are NOT flagged. Flagged clips are not rendered
-- until a human retrims them (updateClipRange clears the flag).
--   'hit_max_duration'
alter table public.clips
  add column if not exists boundary_flag text;
