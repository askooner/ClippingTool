-- Add modal_job_id to projects so we can:
--   1. Track whether the analyze worker has been kicked off (idempotency).
--   2. Look up the Modal call later for debugging / status.
--
-- The same field exists on `jobs` for per-job tracking; on projects it
-- stores just the most recent analyze call_id.

alter table public.projects
  add column if not exists modal_job_id text;
