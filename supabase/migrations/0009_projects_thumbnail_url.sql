-- Cache the source video's thumbnail URL on the project. For YouTube
-- URLs we fetch this at create time via oEmbed so the dashboard can
-- show a real poster instead of a generic empty card. For uploads
-- this stays null (we'll fill it later when we extract a poster
-- frame during analyze).

alter table public.projects
  add column if not exists thumbnail_url text;
