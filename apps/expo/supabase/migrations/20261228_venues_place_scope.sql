-- Restaurants and businesses for Ortis places outside Röbel (2026-12-28).
--
-- Both tables already carry place_ags (20261203b_place_tenancy, default Röbel). What was
-- missing is a way to store another town's rows without showing them in the Röbel store app:
-- its lists read status = 'published' with no place filter. Same answer as for events and
-- news: agent-collected rows get status 'seeded', which only the Ortis client reads, and a
-- check keeps 'published' for Röbel rows. Every public reader on main filters on
-- status = 'published' (audited 2026-12-28); only the admin lists read all statuses.
--
-- Not covered: menu_items, special_menus and business_deals have no place or status gate of
-- their own. Do not attach them to a seeded row until their readers are scoped too.

-- 1. 'seeded' status ------------------------------------------------------------------
alter table public.restaurants drop constraint if exists restaurants_status_check;
alter table public.restaurants add constraint restaurants_status_check
  check (status in ('pending', 'approved', 'rejected', 'published', 'seeded'));

alter table public.businesses drop constraint if exists businesses_status_check;
alter table public.businesses add constraint businesses_status_check
  check (status in ('pending', 'published', 'rejected', 'seeded'));

-- 2. 'published' stays Röbel-only (mirrors events_approved_only_roebel) ---------------
alter table public.restaurants drop constraint if exists restaurants_published_only_roebel;
alter table public.restaurants add constraint restaurants_published_only_roebel
  check (status <> 'published' or place_ags = '13071124');

alter table public.businesses drop constraint if exists businesses_published_only_roebel;
alter table public.businesses add constraint businesses_published_only_roebel
  check (status <> 'published' or place_ags = '13071124');

-- 3. Seeded rows have a source, and a business without an owner ------------------------
alter table public.restaurants add column if not exists source_url text;
alter table public.businesses  add column if not exists source_url text;
create unique index if not exists restaurants_source_url_uidx on public.restaurants (source_url) where source_url is not null;
create unique index if not exists businesses_source_url_uidx  on public.businesses  (source_url) where source_url is not null;

-- A seeded business belongs to nobody yet. Every other status keeps its owner.
alter table public.businesses alter column owner_wallet_address drop not null;
alter table public.businesses drop constraint if exists businesses_owner_unless_seeded;
alter table public.businesses add constraint businesses_owner_unless_seeded
  check (status = 'seeded' or owner_wallet_address is not null);

create index if not exists restaurants_place_status_idx on public.restaurants (place_ags, status);
create index if not exists businesses_place_status_idx  on public.businesses  (place_ags, status);
