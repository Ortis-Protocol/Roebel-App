-- Inhaberschaft übergeben (2026-12-22): an owner steps down by handing the organisation to a
-- successor, Meetup-style "step down as organizer". Unlike promoting someone to owner directly, the
-- successor has to say yes: the request waits 14 days, then expires. One open request per org.
-- Read and written only through /api/org-handover (service role); accepting runs in
-- accept_org_handover() so the role change happens in one transaction.
--
-- What the old owner does afterwards (from_after): stay as admin, stay as member, or leave the team.

create table if not exists public.org_handovers (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  from_wallet text not null check (from_wallet = lower(from_wallet)),
  to_wallet text not null check (to_wallet = lower(to_wallet)),
  from_after text not null default 'admin' check (from_after in ('admin', 'member', 'leave')),
  message text check (message is null or char_length(message) <= 500),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  decided_at timestamptz,
  check (from_wallet <> to_wallet)
);

create unique index if not exists org_handovers_one_open
  on public.org_handovers (account_id) where status = 'pending';
create index if not exists org_handovers_to_idx on public.org_handovers (to_wallet) where status = 'pending';

alter table public.org_handovers enable row level security;
revoke all on public.org_handovers from anon, authenticated;
grant all on public.org_handovers to service_role;

-- Accept: the successor becomes owner, the old owner gets the role they chose (or leaves).
-- Returns 'ok' or a reason: not_found, not_pending, expired, wrong_wallet, not_owner.
create or replace function public.accept_org_handover(p_id uuid, p_wallet text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  h public.org_handovers%rowtype;
  to_stored text;
begin
  select * into h from public.org_handovers where id = p_id for update;
  if not found then return 'not_found'; end if;
  if h.status <> 'pending' then return 'not_pending'; end if;
  if h.to_wallet <> lower(p_wallet) then return 'wrong_wallet'; end if;
  if h.expires_at < now() then
    update public.org_handovers set status = 'expired', decided_at = now() where id = p_id;
    return 'expired';
  end if;
  -- The person who asked must still be an owner, or the request means nothing any more.
  if not exists (
    select 1 from public.account_owners
    where account_id = h.account_id and lower(wallet_address) = h.from_wallet and role = 'owner'
  ) then
    update public.org_handovers set status = 'cancelled', decided_at = now() where id = p_id;
    return 'not_owner';
  end if;

  -- Successor: already on the team → promote; otherwise join as owner.
  update public.account_owners set role = 'owner'
    where account_id = h.account_id and lower(wallet_address) = h.to_wallet;
  if not found then
    -- account_owners.wallet_address references users.wallet_address as stored (a few are mixed case).
    select wallet_address into to_stored from public.users where lower(wallet_address) = h.to_wallet limit 1;
    if to_stored is null then return 'not_found'; end if;
    insert into public.account_owners (account_id, wallet_address, role, invited_by, joined_at)
    values (h.account_id, to_stored, 'owner', h.from_wallet, now());
  end if;

  if h.from_after = 'leave' then
    delete from public.account_owners where account_id = h.account_id and lower(wallet_address) = h.from_wallet;
  else
    update public.account_owners set role = h.from_after
      where account_id = h.account_id and lower(wallet_address) = h.from_wallet;
  end if;

  update public.org_handovers set status = 'accepted', decided_at = now() where id = p_id;
  return 'ok';
end;
$$;

revoke all on function public.accept_org_handover(uuid, text) from public, anon, authenticated;
grant execute on function public.accept_org_handover(uuid, text) to service_role;

-- Pilot switch (who may start a handover): missing = off; 'true' = everyone; otherwise a
-- comma-separated wallet allowlist. Answering a request needs no flag.
insert into public.app_settings (key, value)
values ('org_handover_enabled', 'false')
on conflict (key) do nothing;
