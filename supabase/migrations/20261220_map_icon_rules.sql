-- Which icon a place on the map gets (applied remotely 2026-12-20 via the MCP
-- migrations `map_icon_rules` and `map_icon_rules_browse`).
--
-- SINGLE SOURCE OF TRUTH for the assignment: the Expo app (lib/map/icon-rules.ts)
-- and the web admin (Karten-Icons) both read this table. To give a category another
-- icon, change icon_id; phones show it from the second app start on.
--
-- match: category = exact value; keyword = JavaScript regex on the lower-cased
-- "<slug> <name>", lowest sort wins; default = nothing else matched.
-- entity_type vehicle = transit mode, browse = the map's bottom category row.
create table if not exists public.map_icon_rules (
  id bigint generated always as identity primary key,
  entity_type text not null check (entity_type in ('event', 'restaurant', 'business', 'org', 'poi', 'vehicle')),
  match text not null check (match in ('category', 'keyword', 'default')),
  value text not null default '' check ((match = 'default') = (value = '')),
  icon_id text not null references public.map_icons (id) on update cascade,
  sort int not null default 0,
  updated_at timestamptz not null default now(),
  unique (entity_type, match, value)
);

alter table public.map_icon_rules enable row level security;

create policy "map_icon_rules_public_read" on public.map_icon_rules for select using (true);
revoke all on public.map_icon_rules from anon, authenticated;
grant select on public.map_icon_rules to anon, authenticated;
grant all on public.map_icon_rules to service_role;

insert into public.map_icon_rules (entity_type, match, value, icon_id, sort)
select r.entity_type, r.match, r.value, i.id, r.sort
from (values
  ('event', 'category', 'Musik', '🎵', 10),
  ('event', 'category', 'Kultur', '🎭', 20),
  ('event', 'category', 'Sport', '⚽', 30),
  ('event', 'category', 'Fest', '🎉', 40),
  ('event', 'category', 'Natur', '🌳', 50),
  ('event', 'category', 'Mittelalter', '🏰', 60),
  ('event', 'category', 'Lesung', '📖', 70),
  ('event', 'category', 'Kirchliches', '⛪', 80),
  ('event', 'category', 'Ausstellungen', '🖼', 90),
  ('event', 'category', 'Stadt', '🏛', 100),
  ('event', 'category', 'Essen & Trinken', '🍴', 110),
  ('event', 'default', '', '📍', 999),
  ('business', 'category', 'gastronomie', '🍽', 10),
  ('business', 'category', 'einzelhandel', '🛍', 20),
  ('business', 'category', 'handwerk', '🔨', 30),
  ('business', 'category', 'dienstleistung', '🤝', 40),
  ('business', 'category', 'gesundheit', '💊', 50),
  ('business', 'category', 'bildung', '📚', 60),
  ('business', 'category', 'kultur', '🎭', 70),
  ('business', 'category', 'sport', '⚽', 80),
  ('business', 'category', 'tourismus', '⛵', 90),
  ('business', 'category', 'immobilien', '🏠', 100),
  ('business', 'category', 'sonstiges', '🏪', 110),
  ('business', 'default', '', '🏪', 999),
  ('org', 'category', 'verein', '🎗', 10),
  ('org', 'category', 'stadt', '🏛', 20),
  ('org', 'category', 'fraktion', '🗳', 30),
  ('org', 'category', 'unternehmen', '🏪', 40),
  ('org', 'category', 'restaurant', '🍽', 50),
  ('org', 'default', '', '🎗', 999),
  ('poi', 'category', 'toilet', '🚻', 10),
  ('poi', 'category', 'drinking_water', '🚰', 20),
  ('poi', 'category', 'bike_repair', '🔧', 30),
  ('poi', 'category', 'bike_rental', '🚲', 40),
  ('poi', 'category', 'swim_spot', '🏊', 50),
  ('poi', 'category', 'indoor_alternative', '🏛', 60),
  ('poi', 'category', 'tourist_info', 'ℹ', 70),
  ('poi', 'category', 'pharmacy', '💊', 80),
  ('poi', 'category', 'observation_stand', '🦅', 90),
  ('poi', 'category', 'viewpoint', '🔭', 100),
  ('poi', 'default', '', '⭐', 999),
  ('restaurant', 'keyword', 'pizz', '🍕', 10),
  ('restaurant', 'keyword', 'd(ö|oe)ner|kebap|kebab|gyros', '🥙', 20),
  ('restaurant', 'keyword', 'burger', '🍔', 30),
  ('restaurant', 'keyword', 'sushi|asia|wok|china|thai|viet', '🍣', 40),
  ('restaurant', 'keyword', 'ind(isch|ia)|curry', '🍛', 50),
  ('restaurant', 'keyword', 'eis(cafe|café|diele|-)|gelat', '🍦', 60),
  ('restaurant', 'keyword', 'b(ä|ae)cker|backhaus|backstube|b(ä|ae)ckerei|brot|konditor', '🥐', 70),
  ('restaurant', 'keyword', 'caf(e|é)|kaffee|r(ö|oe)sterei', '☕', 80),
  ('restaurant', 'keyword', 'fisch|fish|r(ä|ae)ucher', '🐟', 90),
  ('restaurant', 'keyword', 'steak|grill|bbq', '🥩', 100),
  ('restaurant', 'keyword', 'bar\b|pub\b|kneipe|brau|bier', '🍺', 110),
  ('restaurant', 'keyword', 'wein|vinothek', '🍷', 120),
  ('restaurant', 'keyword', 'imbiss|pommes|currywurst', '🍟', 130),
  ('restaurant', 'keyword', 'hotel|pension|gasthof|gasthaus', '🏨', 140),
  ('restaurant', 'default', '', '🍽', 999),
  ('vehicle', 'category', 'bus_regio', '🚌', 10),
  ('vehicle', 'category', 'bus_city', '🚐', 20),
  ('vehicle', 'category', 'bus_park', '🌲', 30),
  ('vehicle', 'category', 'buergerbus', '💛', 40),
  ('vehicle', 'category', 'ferry', '⛴', 50),
  ('vehicle', 'category', 'train', '🚆', 60),
  ('vehicle', 'default', '', '🚌', 999)
) as r(entity_type, match, value, emoji, sort)
left join public.map_icons i on i.emoji = r.emoji
on conflict (entity_type, match, value) do nothing;

-- map_icon_rules_browse: needs the icons cocktail and bett (scripts/map-icons/upload.mjs).
alter table public.map_icon_rules drop constraint map_icon_rules_entity_type_check;
alter table public.map_icon_rules add constraint map_icon_rules_entity_type_check
  check (entity_type in ('event', 'restaurant', 'business', 'org', 'poi', 'vehicle', 'browse'));

insert into public.map_icon_rules (entity_type, match, value, icon_id, sort) values
  ('browse', 'category', 'empfehlungen', 'stern', 10),
  ('browse', 'category', 'essen', 'restaurant', 20),
  ('browse', 'category', 'cafes', 'cafe', 30),
  ('browse', 'category', 'bars', 'cocktail', 40),
  ('browse', 'category', 'ausgehen', 'kultur', 50),
  ('browse', 'category', 'shops', 'einkaufen', 60),
  ('browse', 'category', 'uebernachten', 'bett', 70),
  ('browse', 'default', '', 'pin', 999)
on conflict (entity_type, match, value) do nothing;

update public.map_icons set sort = 54 where id = 'cocktail';
update public.map_icons set sort = 55 where id = 'bett';

-- "Kathi's Tortenbar" is a café, not a bar.
insert into public.map_icon_rules (entity_type, match, value, icon_id, sort) values
  ('restaurant', 'keyword', 'torte|kuchen', 'cafe', 5)
on conflict (entity_type, match, value) do nothing;
