-- Kasse (2026-12-21): an organisation's group fund. Ticket and shop sales are read from
-- ticket_orders / shop_orders; this table holds what the treasurer enters by hand (cash
-- income, grants, expenses). Service-role only: the app reads and writes through the signed
-- route /api/org-fund, which checks the owner/admin role and the feature flag.
--
-- Entries are never hard-deleted: a removed entry keeps deleted_at/deleted_by so the books
-- stay checkable (Kassenprüfung). The route hides removed entries from totals and lists.

create table if not exists public.org_ledger_entries (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  kind text not null check (kind in ('income', 'expense')),
  amount_cents integer not null check (amount_cents > 0 and amount_cents <= 100000000),
  category text not null check (char_length(category) between 1 and 40),
  title text not null check (char_length(title) between 1 and 120),
  occurred_on date not null,
  note text check (note is null or char_length(note) <= 500),
  created_by text not null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by text
);

create index if not exists org_ledger_entries_account_idx
  on public.org_ledger_entries (account_id, occurred_on desc) where deleted_at is null;

alter table public.org_ledger_entries enable row level security;
revoke all on public.org_ledger_entries from anon, authenticated;
grant all on public.org_ledger_entries to service_role;

-- Pilot switch: missing = off; 'true' = everyone; otherwise a comma-separated wallet allowlist.
insert into public.app_settings (key, value)
values ('org_fund_enabled', 'false')
on conflict (key) do nothing;
