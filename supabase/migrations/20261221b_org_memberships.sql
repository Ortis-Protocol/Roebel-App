-- "Mitglied werden" (2026-12-21): citizens join an organisation as members (club members),
-- separate from account_owners (the team that runs the org: owner/admin/member roles with
-- access to the org account). A membership grants NO rights over the org account.
--
-- Both tables are service-role only: the app reads and writes them through the signed
-- route /api/org-members (apps/web), which checks the wallet signature, the feature flag
-- and, for admin actions, the owner/admin role in account_owners. Who is a member of which
-- organisation can be sensitive (self-help groups, parties), so there is no public read:
-- the route only hands out the member COUNT, and the list only to the org's owners/admins.

create table if not exists public.org_membership_settings (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  -- Off until an owner/admin turns it on: the join button only shows for enabled orgs.
  enabled boolean not null default false,
  require_approval boolean not null default true,
  -- Up to 3 short questions asked when someone asks to join: ["Warum möchtest du mitmachen?"]
  questions jsonb not null default '[]'::jsonb
    check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) <= 3),
  welcome_message text check (welcome_message is null or char_length(welcome_message) <= 1000),
  updated_at timestamptz not null default now(),
  updated_by text
);

create table if not exists public.org_memberships (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  -- lowercase wallet, as users.wallet_address
  wallet_address text not null check (wallet_address = lower(wallet_address)),
  -- pending: asked, waiting for the org · active: member · declined: request turned down
  -- left: the member ended it · removed: the org ended it
  status text not null default 'pending' check (status in ('pending', 'active', 'declined', 'left', 'removed')),
  -- Answers to the org's questions at the time of the request: [{ "q": "…", "a": "…" }]
  answers jsonb not null default '[]'::jsonb check (jsonb_typeof(answers) = 'array'),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by text,
  unique (account_id, wallet_address)
);

create index if not exists org_memberships_account_idx on public.org_memberships (account_id, status, created_at desc);
create index if not exists org_memberships_wallet_idx on public.org_memberships (wallet_address);

alter table public.org_membership_settings enable row level security;
alter table public.org_memberships enable row level security;
revoke all on public.org_membership_settings from anon, authenticated;
revoke all on public.org_memberships from anon, authenticated;
grant all on public.org_membership_settings to service_role;
grant all on public.org_memberships to service_role;

-- Pilot switch: missing = off; 'true' = everyone; otherwise a comma-separated wallet allowlist.
insert into public.app_settings (key, value)
values ('org_membership_enabled', 'false')
on conflict (key) do nothing;
