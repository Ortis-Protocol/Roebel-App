-- Restaurants, menus, businesses and deals: the public app key may read, no longer write.
--
-- These tables have no row level security and anon/authenticated held INSERT, UPDATE, DELETE and
-- TRUNCATE, so anyone with the key from the app could change or empty them. Writes now go through
-- the web server, which checks who is asking (apps/web/src/lib/venues): the app sends wallet-signed
-- requests to /api/venues/manage, the website uses the owner session, the dashboard the admin session.
--
-- Reading stays exactly as it was: only grants change, row level security is not switched on
-- (the leftover read policies would hide pending restaurants and unavailable dishes).
-- App versions without this change can still show everything but no longer save menus, businesses or deals.

revoke insert, update, delete, truncate, references, trigger on table
  public.restaurants, public.businesses, public.business_deals,
  public.menu_categories, public.menu_items, public.menu_item_sides, public.menu_item_variants,
  public.special_menus, public.special_menu_categories, public.special_menu_items
from public, anon, authenticated;

-- Every visitor counts views and clicks of a deal; these two functions are all they need for that.
create or replace function public.increment_deal_views(deal_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.business_deals set views_count = coalesce(views_count, 0) + 1 where id = deal_id and status = 'active';
$$;
create or replace function public.increment_deal_clicks(deal_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.business_deals set clicks_count = coalesce(clicks_count, 0) + 1 where id = deal_id and status = 'active';
$$;
