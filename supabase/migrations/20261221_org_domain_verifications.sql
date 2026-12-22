-- Website ownership proof for organisations (Ortis shop, 2026-12-21).
-- The chat agent reads the site's Impressum, sends a 6-digit code to the e-mail address
-- printed THERE (never one the model or the person chooses), and the person types the
-- code back into the chat. Only verified domains count as the organisation's own:
-- pictures and texts from them may be imported into listings.
create table if not exists public.org_domain_verifications (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  domain text not null check (domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'),
  email text not null,
  -- HMAC-SHA256 of "<id>:<code>" with a server secret; the code itself is never stored
  code_hash text,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  verified_at timestamptz,
  created_by_wallet text not null,
  created_at timestamptz not null default now()
);

create index if not exists org_domain_verifications_account_idx
  on public.org_domain_verifications (account_id, created_at desc);
create unique index if not exists org_domain_verifications_verified_uq
  on public.org_domain_verifications (account_id, domain) where verified_at is not null;

alter table public.org_domain_verifications enable row level security;
revoke all on public.org_domain_verifications from anon, authenticated;
grant all on public.org_domain_verifications to service_role;
