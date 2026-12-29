-- Mitgliedsausweis (2026-12-29, OSP-17 section 8): a member can ask the organisation for a membership
-- credential. Null = not asked, which is the default. Set only by the member through /api/org-members;
-- the organisation then issues it through the credential register, and the member still accepts it.
alter table public.org_memberships add column if not exists credential_requested_at timestamptz;
comment on column public.org_memberships.credential_requested_at is
  'The member asked for a membership credential (OSP-17 section 8); null = not asked. Never set by the organisation.';
