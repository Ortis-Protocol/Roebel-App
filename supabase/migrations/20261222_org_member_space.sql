-- Mitgliederbereich (2026-12-22): a members-only area of an organisation, Pinnwand (notice board)
-- and Termine (members-only dates). The org itself stays public.
--
-- Deliberately NOT in posts/events: those are read by the anon key from ~60 places (feed, map,
-- search, web pages, chat agents, newsletter) and mirrored to public Nostr relays by the publisher.
-- These tables are service-role only; the only reader is /api/org-space, which checks a signed
-- wallet against org_memberships (active) or account_owners (team) before returning anything.
-- Push texts never carry the content, only "Neuer Beitrag im Mitgliederbereich".

create table if not exists public.org_space_items (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  author_wallet text not null check (author_wallet = lower(author_wallet)),
  kind text not null check (kind in ('post', 'event')),
  title text check (title is null or char_length(title) between 1 and 120),
  body text not null default '' check (char_length(body) <= 4000),
  starts_at timestamptz,
  location text check (location is null or char_length(location) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by text,
  check (kind = 'post' or (title is not null and starts_at is not null))
);

create index if not exists org_space_items_feed_idx
  on public.org_space_items (account_id, kind, created_at desc) where deleted_at is null;

create table if not exists public.org_space_rsvps (
  item_id uuid not null references public.org_space_items(id) on delete cascade,
  wallet_address text not null check (wallet_address = lower(wallet_address)),
  created_at timestamptz not null default now(),
  primary key (item_id, wallet_address)
);

alter table public.org_space_items enable row level security;
alter table public.org_space_rsvps enable row level security;
revoke all on public.org_space_items from anon, authenticated;
revoke all on public.org_space_rsvps from anon, authenticated;
grant all on public.org_space_items to service_role;
grant all on public.org_space_rsvps to service_role;

-- Pilot switch: missing = off; 'true' = everyone; otherwise a comma-separated wallet allowlist.
insert into public.app_settings (key, value)
values ('org_space_enabled', 'false')
on conflict (key) do nothing;
