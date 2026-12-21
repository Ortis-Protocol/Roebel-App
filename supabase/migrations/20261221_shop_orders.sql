-- Ortis shop, slice 1 (2026-12-21): a marketplace listing can be bought online.
-- The seller is an organisation with a Stripe Connect account (direct charge,
-- platform fee via application_fee_amount, same as tickets). Buyers need no app:
-- the public page /kaufen/<listing id> opens Stripe Checkout.
--
-- Listings are created by the chat agent (create_shop_listings, after the review
-- card) or the app; orders are written by the service role only.

alter table public.marketplace_listings
  add column if not exists sale_enabled boolean not null default false,
  -- null = no limit (pre-order / made to order)
  add column if not exists stock integer check (stock is null or stock >= 0),
  -- [{ "name": "20 cm", "price_cents": 8900, "stock": null }] — empty = one price (price column)
  add column if not exists variants jsonb not null default '[]'::jsonb check (jsonb_typeof(variants) = 'array'),
  -- 'shipping' | 'pickup' | 'both'
  add column if not exists delivery text not null default 'pickup' check (delivery in ('shipping', 'pickup', 'both')),
  add column if not exists shipping_cents integer check (shipping_cents is null or shipping_cents between 0 and 100000),
  -- free text shown to buyers, e.g. "3–4 Wochen (Anfertigung)"
  add column if not exists delivery_time text check (delivery_time is null or char_length(delivery_time) <= 80),
  -- page the agent imported the listing from (owner's own website/shop)
  add column if not exists source_url text check (source_url is null or char_length(source_url) <= 1000);

create table if not exists public.shop_orders (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.marketplace_listings(id) on delete restrict,
  account_id uuid not null references public.accounts(id) on delete restrict,
  title text not null,
  variant text,
  quantity integer not null check (quantity between 1 and 20),
  unit_cents integer not null check (unit_cents > 0),
  shipping_cents integer not null default 0 check (shipping_cents >= 0),
  amount_cents integer not null check (amount_cents > 0),
  fee_cents integer not null default 0 check (fee_cents >= 0),
  delivery text not null check (delivery in ('shipping', 'pickup')),
  status text not null default 'pending' check (status in ('pending', 'paid', 'shipped', 'cancelled', 'expired', 'refunded')),
  buyer_wallet text,
  buyer_name text,
  buyer_email text,
  buyer_phone text,
  shipping_address jsonb,
  stripe_account_id text,
  stripe_checkout_session_id text unique,
  stripe_payment_intent_id text,
  livemode boolean not null default false,
  late_payment boolean not null default false,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  shipped_at timestamptz
);

create index if not exists shop_orders_account_idx on public.shop_orders (account_id, created_at desc);
create index if not exists shop_orders_listing_idx on public.shop_orders (listing_id, status);

alter table public.shop_orders enable row level security;
revoke all on public.shop_orders from anon, authenticated;
grant all on public.shop_orders to service_role;

-- Reserve one order line. Locks the listing row so two buyers cannot take the last
-- piece: free stock = stock − paid/shipped − pending orders whose hold is still open.
-- Price, shipping and title come from the listing, never from the caller.
create or replace function public.shop_reserve(
  p_listing_id uuid, p_variant text, p_quantity integer, p_delivery text,
  p_buyer_wallet text, p_hold_minutes integer
) returns public.shop_orders
language plpgsql security definer set search_path = public as $$
declare
  l public.marketplace_listings;
  v jsonb;
  v_stock integer;
  unit integer;
  ship integer := 0;
  taken integer;
  o public.shop_orders;
begin
  if p_quantity is null or p_quantity < 1 or p_quantity > 20 then raise exception 'bad_quantity'; end if;
  select * into l from public.marketplace_listings where id = p_listing_id for update;
  if not found or l.status <> 'active' or not l.sale_enabled or l.account_id is null then raise exception 'not_on_sale'; end if;

  if jsonb_array_length(l.variants) > 0 then
    select x into v from jsonb_array_elements(l.variants) x where x->>'name' = p_variant limit 1;
    if v is null then raise exception 'bad_variant'; end if;
    unit := (v->>'price_cents')::integer;
    v_stock := nullif(v->>'stock', '')::integer;
  else
    if p_variant is not null then raise exception 'bad_variant'; end if;
    unit := round(l.price * 100)::integer;
    v_stock := l.stock;
  end if;
  if unit is null or unit <= 0 then raise exception 'not_on_sale'; end if;

  if p_delivery = 'shipping' then
    if l.delivery not in ('shipping', 'both') then raise exception 'bad_delivery'; end if;
    ship := coalesce(l.shipping_cents, 0);
  elsif p_delivery = 'pickup' then
    if l.delivery not in ('pickup', 'both') then raise exception 'bad_delivery'; end if;
  else
    raise exception 'bad_delivery';
  end if;

  if v_stock is not null then
    select coalesce(sum(quantity), 0) into taken from public.shop_orders
      where listing_id = l.id and variant is not distinct from p_variant
        and (status in ('paid', 'shipped') or (status = 'pending' and expires_at > now()));
    if taken + p_quantity > v_stock then raise exception 'sold_out'; end if;
  end if;

  insert into public.shop_orders (listing_id, account_id, title, variant, quantity, unit_cents, shipping_cents,
    amount_cents, delivery, buyer_wallet, expires_at)
  values (l.id, l.account_id, l.title, p_variant, p_quantity, unit, ship,
    unit * p_quantity + ship, p_delivery, lower(p_buyer_wallet), now() + make_interval(mins => p_hold_minutes))
  returning * into o;
  return o;
end $$;

revoke all on function public.shop_reserve(uuid, text, integer, text, text, integer) from public, anon, authenticated;
grant execute on function public.shop_reserve(uuid, text, integer, text, text, integer) to service_role;
