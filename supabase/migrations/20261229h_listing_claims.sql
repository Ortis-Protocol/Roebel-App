-- OSP-19: a business takes over its automatically created entry (restaurants / businesses, status 'seeded').
-- 'claimed' = run by the business. Röbel's own rows ('published', no source_url) are not touched.

-- 1. New status
alter table public.restaurants drop constraint if exists restaurants_status_check;
alter table public.restaurants add constraint restaurants_status_check
  check (status in ('pending', 'approved', 'rejected', 'published', 'seeded', 'claimed'));
alter table public.businesses drop constraint if exists businesses_status_check;
alter table public.businesses add constraint businesses_status_check
  check (status in ('pending', 'published', 'rejected', 'seeded', 'claimed'));

-- 2. Who holds a listing. Withdrawn rows stay, so the node can take the public profile back.
create table if not exists public.listing_claims (
  id                  uuid primary key default gen_random_uuid(),
  listing_url         text not null,
  venue_table         text not null check (venue_table in ('restaurants', 'businesses')),
  venue_id            uuid not null,
  account_id          uuid not null,
  status              text not null default 'active' check (status in ('active', 'withdrawn')),
  claimed_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  -- Exactly the fields the owner confirmed for the public record; null = nothing is published.
  public_profile      jsonb,
  public_confirmed_at timestamptz,
  -- What the node last said in its kind 32140 event. Written by the publisher.
  confirmation        text not null default 'none' check (confirmation in ('none', 'claimed', 'withdrawn')),
  confirmation_at     timestamptz
);
create unique index if not exists listing_claims_one_holder on public.listing_claims (listing_url) where status = 'active';
create unique index if not exists listing_claims_one_listing on public.listing_claims (account_id) where status = 'active';
alter table public.listing_claims enable row level security;
revoke all on public.listing_claims from anon, authenticated;

-- 3. Open requests. Who asked, how and with which address is never public.
create table if not exists public.listing_claim_requests (
  id                uuid primary key default gen_random_uuid(),
  listing_url       text not null,
  venue_table       text not null check (venue_table in ('restaurants', 'businesses')),
  venue_id          uuid not null,
  claimant_wallet   text not null,
  target_account_id uuid references public.accounts(id) on delete cascade,
  method            text not null check (method in ('email', 'website', 'in_person', 'dispute')),
  contact           text,
  secret_hash       text not null unique,
  attempts          integer not null default 0,
  status            text not null default 'pending' check (status in ('pending', 'confirmed', 'expired')),
  created_at        timestamptz not null default now(),
  expires_at        timestamptz not null,
  confirmed_at      timestamptz,
  confirmed_by      text
);
create index if not exists listing_claim_requests_listing_idx on public.listing_claim_requests (listing_url, status);
create index if not exists listing_claim_requests_wallet_idx on public.listing_claim_requests (claimant_wallet, created_at);
alter table public.listing_claim_requests enable row level security;
revoke all on public.listing_claim_requests from anon, authenticated;

-- 4. Entries a business had removed: the refresh job never creates them again.
create table if not exists public.listing_blocklist (
  listing_url text primary key,
  created_at  timestamptz not null default now()
);
alter table public.listing_blocklist enable row level security;
revoke all on public.listing_blocklist from anon, authenticated;

-- 5. RLS is off on both venue tables, so the public key could rewrite a claimed entry.
--    Rows that come from a source (all rows outside Röbel) are writable by the server only.
create or replace function public.guard_listing_rows()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated') then
    if (tg_op <> 'INSERT' and (old.source_url is not null or old.status in ('seeded', 'claimed')))
       or (tg_op <> 'DELETE' and (new.source_url is not null or new.status in ('seeded', 'claimed'))) then
      raise exception 'LISTING_READ_ONLY' using errcode = '42501';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists guard_listing_rows_trg on public.restaurants;
create trigger guard_listing_rows_trg before insert or update or delete on public.restaurants
  for each row execute function public.guard_listing_rows();
drop trigger if exists guard_listing_rows_trg on public.businesses;
create trigger guard_listing_rows_trg before insert or update or delete on public.businesses
  for each row execute function public.guard_listing_rows();

-- 6. Confirm a request: organisation, owner and entry change together or not at all.
create or replace function public.confirm_listing_claim(p_request_id uuid, p_confirmed_by text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  r listing_claim_requests;
  v record;
  v_account uuid;
begin
  select * into r from listing_claim_requests where id = p_request_id for update;
  if r.id is null or r.status <> 'pending' or r.method = 'dispute' or r.expires_at < now() then
    raise exception 'CLAIM_EXPIRED';
  end if;
  if r.method = 'in_person' and (p_confirmed_by is null or lower(p_confirmed_by) = lower(r.claimant_wallet)) then
    raise exception 'CLAIM_NEEDS_OTHER_PERSON';
  end if;
  execute format('select id, name, description, place_ags, website_url, source_url, status, account_id from %I where id = $1 for update', r.venue_table)
    into v using r.venue_id;
  if v.id is null or v.status <> 'seeded' or v.account_id is not null or v.source_url is distinct from r.listing_url then
    raise exception 'ALREADY_CLAIMED';
  end if;

  if r.target_account_id is not null then
    select a.id into v_account from accounts a join account_owners o on o.account_id = a.id
      where a.id = r.target_account_id and a.account_type = 'organisation' and a.claim_status = 'claimed'
        and o.role = 'owner' and lower(o.wallet_address) = lower(r.claimant_wallet);
    if v_account is null then raise exception 'NOT_OWNER'; end if;
    if exists (select 1 from listing_claims where account_id = v_account and status = 'active') then
      raise exception 'ORG_HAS_LISTING';
    end if;
  else
    -- No sub_type and no coordinates: the Röbel store app lists every organisation that has them,
    -- whatever its town. The kind and the position are read from the linked entry.
    insert into accounts (account_type, name, bio, place_ags, claim_status, website_url, source_url,
                          suggest_to_new_users, foerder_outreach_opt_in, story_outreach_opt_in)
      values ('organisation', v.name, v.description, v.place_ags, 'claimed', v.website_url, v.source_url, false, false, false)
      returning id into v_account;
    insert into account_owners (account_id, wallet_address, role) values (v_account, lower(r.claimant_wallet), 'owner');
  end if;

  execute format('update %I set status = ''claimed'', account_id = $1, updated_at = now() %s where id = $2', r.venue_table,
    case when r.venue_table = 'businesses' then ', owner_wallet_address = $3' else '' end)
    using v_account, r.venue_id, lower(r.claimant_wallet);
  insert into listing_claims (listing_url, venue_table, venue_id, account_id)
    values (r.listing_url, r.venue_table, r.venue_id, v_account);
  update listing_claim_requests set status = 'confirmed', confirmed_at = now(), confirmed_by = lower(p_confirmed_by) where id = r.id;
  update listing_claim_requests set status = 'expired' where listing_url = r.listing_url and status = 'pending';
  return v_account;
end $$;
revoke all on function public.confirm_listing_claim(uuid, text) from public, anon, authenticated;
grant execute on function public.confirm_listing_claim(uuid, text) to service_role;

-- 7. Give an entry back (the refresh job looks after it again) or delete it for good.
create or replace function public.release_listing(p_account_id uuid, p_delete boolean)
returns text language plpgsql security definer set search_path = public as $$
declare
  c listing_claims;
begin
  select * into c from listing_claims where account_id = p_account_id and status = 'active' for update;
  if c.id is null then raise exception 'NO_CLAIM'; end if;
  update listing_claims set status = 'withdrawn', public_profile = null, updated_at = now() where id = c.id;
  if p_delete then
    insert into listing_blocklist (listing_url) values (c.listing_url) on conflict do nothing;
    execute format('delete from %I where id = $1', c.venue_table) using c.venue_id;
  else
    execute format('update %I set status = ''seeded'', account_id = null, updated_at = now() %s where id = $1', c.venue_table,
      -- What only the owner supplied goes with them; the source's facts return with the next refresh.
      case when c.venue_table = 'businesses'
        then ', owner_wallet_address = null, opening_hours = null, email = null, logo_url = null, cover_image_url = null, gallery_images = null'
        else ', logo_url = null, cover_image_url = null' end)
      using c.venue_id;
  end if;
  return c.listing_url;
end $$;
revoke all on function public.release_listing(uuid, boolean) from public, anon, authenticated;
grant execute on function public.release_listing(uuid, boolean) to service_role;

-- 8. Removal without a claim (OSP-19 section 1), run by the team when a business asks.
create or replace function public.remove_listing(p_listing_url text)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer; m integer;
begin
  if exists (select 1 from listing_claims where listing_url = p_listing_url and status = 'active') then
    raise exception 'CLAIMED: the holder releases it';
  end if;
  insert into listing_blocklist (listing_url) values (p_listing_url) on conflict do nothing;
  delete from restaurants where source_url = p_listing_url and status = 'seeded';
  get diagnostics n = row_count;
  delete from businesses where source_url = p_listing_url and status = 'seeded';
  get diagnostics m = row_count;
  return n + m;
end $$;
revoke all on function public.remove_listing(text) from public, anon, authenticated;
grant execute on function public.remove_listing(text) to service_role;
