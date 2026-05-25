-- Storage buckets
--
-- uploads/  → source videos (ephemeral, deleted after render or 24h)
-- clips/    → rendered MP4s (7-day TTL for free, no TTL for paid)
--
-- Both buckets are private; access only via signed URLs minted by server.
-- Lifecycle rules (24h on uploads, 7d on clips for free tier) are configured
-- in the Supabase dashboard, not in SQL.

insert into storage.buckets (id, name, public)
values
  ('uploads', 'uploads', false),
  ('clips',   'clips',   false)
on conflict (id) do nothing;

-- -----------------------------------------------------------------------------
-- Storage RLS: users can only touch files under their own user_id prefix.
-- Path convention: {user_id}/{project_id}/...
-- -----------------------------------------------------------------------------

create policy "uploads: read own"
  on storage.objects for select
  using (
    bucket_id = 'uploads'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "uploads: insert own"
  on storage.objects for insert
  with check (
    bucket_id = 'uploads'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "uploads: delete own"
  on storage.objects for delete
  using (
    bucket_id = 'uploads'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "clips: read own"
  on storage.objects for select
  using (
    bucket_id = 'clips'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- clips bucket is written exclusively by the Modal worker via the
-- service-role key, which bypasses RLS. No INSERT policy for end users.
