# Supabase

Database schema, RLS policies, and storage bucket setup for the Clip Engine SaaS.

## Setup

1. Create a Supabase project at https://supabase.com.
2. Install the Supabase CLI:
   ```bash
   brew install supabase/tap/supabase
   ```
3. Link this directory to the project:
   ```bash
   cd supabase
   supabase link --project-ref <your-project-ref>
   ```
4. Push the migrations:
   ```bash
   supabase db push
   ```
5. In the Supabase dashboard:
   - **Auth → Providers:** enable Email + Google.
   - **Storage → uploads:** set bucket lifecycle to delete after 24h.
   - **Storage → clips:** set bucket lifecycle to delete after 7 days
     (will be conditionally overridden by tier in M2).

## Migrations

- `0001_init.sql` — tables: `profiles`, `projects`, `clips`, `jobs`, `usage_events`. Plus the `on_auth_user_created` trigger that auto-creates a profile row when a user signs up.
- `0002_rls.sql` — row-level security policies. Every table scoped to `auth.uid() = user_id`. Cross-user reads are impossible at the DB level.
- `0003_storage.sql` — `uploads/` and `clips/` private buckets, with object-level RLS keyed off the `{user_id}/...` path prefix.

## Local development

```bash
supabase start    # runs Postgres + Auth + Storage in Docker
supabase db reset # apply all migrations to local DB
```
