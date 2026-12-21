-- Mitgliedsbeiträge (2026-12-21): members pay recurring dues to their organisation through a
-- Stripe subscription on the org's connected account (direct charge, platform fee as
-- application_fee_percent). Dues are separate from membership status: a member who pays in
-- cash stays a member, the treasurer books that by hand in the Kasse.
--
-- Nothing here depends on the Connect webhook (it still delivers no live events): the server
-- reads subscription and invoices from Stripe whenever a member or an admin opens the screens,
-- and the webhook only makes it faster once it works. Service-role only, like the rest.

alter table public.org_membership_settings
  add column if not exists dues_enabled boolean not null default false,
  add column if not exists dues_amount_cents integer
    check (dues_amount_cents is null or (dues_amount_cents between 100 and 100000)),
  add column if not exists dues_interval text not null default 'year'
    check (dues_interval in ('month', 'year'));

create table if not exists public.org_dues_subscriptions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  wallet_address text not null check (wallet_address = lower(wallet_address)),
  amount_cents integer not null check (amount_cents between 100 and 100000),
  interval text not null check (interval in ('month', 'year')),
  status text not null default 'pending'
    check (status in ('pending', 'active', 'past_due', 'canceled', 'expired')),
  stripe_account_id text,
  stripe_checkout_session_id text,
  stripe_subscription_id text,
  stripe_customer_id text,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  livemode boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists org_dues_subscriptions_member_idx
  on public.org_dues_subscriptions (account_id, wallet_address, created_at desc);
create unique index if not exists org_dues_subscriptions_sub_idx
  on public.org_dues_subscriptions (stripe_subscription_id) where stripe_subscription_id is not null;

-- One row per paid Stripe invoice: the Kasse reads these as income "Mitgliedsbeiträge".
create table if not exists public.org_dues_payments (
  stripe_invoice_id text primary key,
  subscription_row_id uuid not null references public.org_dues_subscriptions(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  wallet_address text not null,
  amount_cents integer not null check (amount_cents >= 0),
  fee_cents integer not null default 0 check (fee_cents >= 0),
  paid_at timestamptz not null,
  livemode boolean not null default false
);

create index if not exists org_dues_payments_account_idx on public.org_dues_payments (account_id, paid_at desc);

alter table public.org_dues_subscriptions enable row level security;
alter table public.org_dues_payments enable row level security;
revoke all on public.org_dues_subscriptions from anon, authenticated;
revoke all on public.org_dues_payments from anon, authenticated;
grant all on public.org_dues_subscriptions to service_role;
grant all on public.org_dues_payments to service_role;

-- Pilot switch: missing = off; 'true' = everyone; otherwise a comma-separated wallet allowlist.
insert into public.app_settings (key, value)
values ('org_dues_enabled', 'false')
on conflict (key) do nothing;
