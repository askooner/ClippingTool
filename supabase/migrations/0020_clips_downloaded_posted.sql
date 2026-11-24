-- Clips list states: when a rendered clip was downloaded and when it
-- was sent to Typefully. Both are informational only.
alter table public.clips
  add column if not exists downloaded_at timestamptz,
  add column if not exists posted_at timestamptz;
