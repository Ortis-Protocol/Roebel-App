-- Sponsoren (2026-12-22): an organisation lists who supports it ("Unterstützt von"), Meetup-style.
-- A sponsor is either a linked Ortis account (name and logo come from it, and that business shows
-- "Wir unterstützen" on its own profile) or a name + website entered by hand. Optional perk, e.g.
-- "10 % für Mitglieder". Public by nature; read and written only through /api/org-sponsors
-- (service role), which checks owner/admin for every change.
--
-- No logo upload here on purpose: a hand-entered sponsor shows its initials. Linking the business's
-- own Ortis account is the way to a logo (and keeps the logo under the business's control).

create table if not exists public.org_sponsors (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  sponsor_account_id uuid references public.accounts(id) on delete set null,
  name text check (name is null or char_length(name) between 1 and 80),
  website_url text check (website_url is null or (website_url ~ '^https://' and char_length(website_url) <= 300)),
  perk text check (perk is null or char_length(perk) <= 140),
  position integer not null default 0,
  created_by text not null,
  created_at timestamptz not null default now(),
  check (sponsor_account_id is not null or name is not null),
  check (sponsor_account_id is null or sponsor_account_id <> account_id)
);

create index if not exists org_sponsors_account_idx on public.org_sponsors (account_id, position);
create index if not exists org_sponsors_sponsor_idx on public.org_sponsors (sponsor_account_id) where sponsor_account_id is not null;
create unique index if not exists org_sponsors_link_unique
  on public.org_sponsors (account_id, sponsor_account_id) where sponsor_account_id is not null;

alter table public.org_sponsors enable row level security;
revoke all on public.org_sponsors from anon, authenticated;
grant all on public.org_sponsors to service_role;

-- Pilot switch on the org side (who may add sponsors): missing = off; 'true' = everyone;
-- otherwise a comma-separated wallet allowlist. Showing existing sponsors needs no flag.
insert into public.app_settings (key, value)
values ('org_sponsors_enabled', 'false')
on conflict (key) do nothing;
