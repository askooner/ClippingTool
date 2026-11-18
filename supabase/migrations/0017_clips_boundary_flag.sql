-- Analyze flags clips whose duration lands on / over the max clip
-- length (worker/clipping.py MAX_CLIP_SECONDS). Those almost always
-- mean the end was chosen by the cap rather than by the thought
-- ending, so they are NOT rendered until a human retrims them
-- (updateClipRange clears the flag).
--   'hit_max_duration'  — within 1s of the cap
--   'over_max_duration' — past the cap
alter table public.clips
  add column if not exists boundary_flag text;
