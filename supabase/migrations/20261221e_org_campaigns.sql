-- Unterstützen-Aktionen (2026-12-21): an organisation collects money for one goal ("Neue Trikots,
-- 800 €"). Anyone can support once, in the app or from a shared web link without an account, via
-- Stripe Checkout on the org's connected account (direct charge, our fee as application_fee_amount).
-- Never called "Spende": most orgs are not charities and give no Zuwendungsbestätigung.
--
-- Public: campaign text, goal, total and the names of supporters who chose to be named (never the
-- amount per person). Read and written only through /api/org-campaigns (service role).

create table if not exists public.org_campaigns (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 80),
  description text not null default '' check (char_length(description) <= 2000),
  goal_cents integer not null check (goal_cents between 1000 and 10000000),
  ends_on date,
  status text not null default 'active' check (status in ('active', 'closed')),
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz
);

create index if not exists org_campaigns_account_idx on public.org_campaigns (account_id, created_at desc);

create table if not exists public.org_campaign_supports (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.org_campaigns(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  amount_cents integer not null check (amount_cents between 100 and 100000),
  fee_cents integer not null default 0 check (fee_cents >= 0),
  display_name text check (display_name is null or char_length(display_name) between 1 and 40),
  show_name boolean not null default true,
  message text check (message is null or char_length(message) <= 200),
  wallet_address text,
  status text not null default 'pending' check (status in ('pending', 'paid', 'expired', 'refunded')),
  stripe_account_id text,
  stripe_checkout_session_id text,
  stripe_payment_intent_id text,
  livemode boolean not null default false,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create index if not exists org_campaign_supports_campaign_idx
  on public.org_campaign_supports (campaign_id, paid_at desc) where status = 'paid';
create index if not exists org_campaign_supports_account_idx
  on public.org_campaign_supports (account_id) where status = 'paid';
create index if not exists org_campaign_supports_pi_idx
  on public.org_campaign_supports (stripe_payment_intent_id) where stripe_payment_intent_id is not null;

alter table public.org_campaigns enable row level security;
alter table public.org_campaign_supports enable row level security;
revoke all on public.org_campaigns from anon, authenticated;
revoke all on public.org_campaign_supports from anon, authenticated;
grant all on public.org_campaigns to service_role;
grant all on public.org_campaign_supports to service_role;

-- Pilot switch on the org side (who may create an Aktion): missing = off; 'true' = everyone;
-- otherwise a comma-separated wallet allowlist. Supporting a live Aktion needs no flag.
insert into public.app_settings (key, value)
values ('org_campaigns_enabled', 'false')
on conflict (key) do nothing;
