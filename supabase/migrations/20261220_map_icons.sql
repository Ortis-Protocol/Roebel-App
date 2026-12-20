-- Illustrated map icons (applied remotely 2026-12-20 via MCP migration `map_icons`).
--
-- SINGLE SOURCE OF TRUTH for the pictures on the map: the Expo app
-- (lib/map/marker-art.ts) and the web admin (Karten-Icons) both read this table;
-- no icon file lives in the repo. `emoji` is the key the category tables use,
-- stored without U+FE0F.
--
-- Files: images/map-markers/icons/<id>-<hash>{-pin}.png, written by
-- scripts/map-icons/upload.mjs. A changed picture gets a new file name, so it can
-- be cached for a year. The prefix map-markers/ is not on the orphan reaper's list.
create table if not exists public.map_icons (
  id text primary key check (id ~ '^[a-z0-9-]{2,40}$'),
  emoji text not null unique check (char_length(emoji) between 1 and 16 and position(U&'\FE0F' in emoji) = 0),
  label text not null,
  -- 108 px, drawn on pins at scale 3.
  pin_url text not null,
  -- 216 px, for lists and sheets.
  image_url text not null,
  sort int not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.map_icons enable row level security;

create policy "map_icons_public_read" on public.map_icons for select using (true);
-- Writes go through the service role only.
revoke all on public.map_icons from anon, authenticated;
grant select on public.map_icons to anon, authenticated;
grant all on public.map_icons to service_role;
