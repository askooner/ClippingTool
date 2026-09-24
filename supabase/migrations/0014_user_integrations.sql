-- Per-user credentials for third-party publishers (Typefully first,
-- then Instagram / TikTok / YouTube / Buffer). One row per
-- (user_id, provider) so we don't need a migration each time we
-- add a service; the shape of `config` is provider-specific.

create table if not exists public.user_integrations (
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  config jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, provider)
);

alter table public.user_integrations enable row level security;

create policy "user_integrations: read own"
  on public.user_integrations for select
  using (user_id = auth.uid());

create policy "user_integrations: write own"
  on public.user_integrations for insert
  with check (user_id = auth.uid());

create policy "user_integrations: update own"
  on public.user_integrations for update
  using (user_id = auth.uid());

create policy "user_integrations: delete own"
  on public.user_integrations for delete
  using (user_id = auth.uid());
