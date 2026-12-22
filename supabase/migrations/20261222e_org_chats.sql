-- Group chat for an organisation's members (team + active memberships). Same engine as the event
-- chats (20261217_event_chats.sql): everything goes through /api/org-chat (service role), RLS on with
-- NO policies, photos in the private bucket `event-chat` under org/<account>/<member>/.
-- Who may read is decided live on every request (team role or active membership); the member rows
-- only hold read state, mute and moderation.

create table if not exists public.org_chat_members (
  id           uuid primary key default gen_random_uuid(),
  account_id   uuid not null references public.accounts(id) on delete cascade,
  user_id      uuid not null references public.users(id) on delete cascade,
  wallet       text not null check (wallet = lower(wallet)),
  joined_at    timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  last_push_at timestamptz,
  muted        boolean not null default false,
  left_at      timestamptz,
  removed_at   timestamptz,           -- removed by the team: stays out even while a member
  unique (account_id, wallet)
);
create index if not exists org_chat_members_wallet_idx on public.org_chat_members (wallet) where left_at is null;

create table if not exists public.org_chat_messages (
  id          uuid primary key,       -- made by the app, so a retried send cannot post twice
  account_id  uuid not null references public.accounts(id) on delete cascade,
  member_id   uuid not null references public.org_chat_members(id) on delete cascade,
  body        text not null default '' check (char_length(body) <= 2000),
  photos      jsonb not null default '[]'::jsonb check (jsonb_typeof(photos) = 'array' and jsonb_array_length(photos) <= 6),
  reply_to_id uuid references public.org_chat_messages(id) on delete set null,
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  hidden_at   timestamptz,
  check (deleted_at is not null or body <> '' or jsonb_array_length(photos) > 0)
);
create index if not exists org_chat_messages_account_idx on public.org_chat_messages (account_id, created_at desc);
create index if not exists org_chat_messages_member_idx on public.org_chat_messages (member_id);

create table if not exists public.org_chat_reactions (
  message_id uuid not null references public.org_chat_messages(id) on delete cascade,
  member_id  uuid not null references public.org_chat_members(id) on delete cascade,
  emoji      text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id, member_id, emoji)
);

create table if not exists public.org_chat_reports (
  message_id uuid not null references public.org_chat_messages(id) on delete cascade,
  member_id  uuid not null references public.org_chat_members(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id, member_id)
);

alter table public.org_chat_members   enable row level security;
alter table public.org_chat_messages  enable row level security;
alter table public.org_chat_reactions enable row level security;
alter table public.org_chat_reports   enable row level security;
revoke all on public.org_chat_members, public.org_chat_messages,
              public.org_chat_reactions, public.org_chat_reports from public, anon, authenticated;
grant all on public.org_chat_members, public.org_chat_messages,
             public.org_chat_reactions, public.org_chat_reports to service_role;

-- Wallets allowed in an org's chat right now: anyone on the team, or an active member.
create or replace function public.org_chat_eligible(p_account uuid)
returns table (wallet text)
language sql stable set search_path = public as $$
  select lower(o.wallet_address) from account_owners o where o.account_id = p_account
  union
  select lower(m.wallet_address) from org_memberships m where m.account_id = p_account and m.status = 'active';
$$;

-- Gives every eligible person a member row, so the chat shows up in their inbox and they get pushes.
-- Never brings back someone who left or was removed (on conflict do nothing).
create or replace function public.org_chat_sync(p_account uuid)
returns void
language sql volatile set search_path = public as $$
  insert into org_chat_members (account_id, user_id, wallet)
  select distinct on (e.wallet) p_account, u.id, e.wallet
    from org_chat_eligible(p_account) e
    join users u on lower(u.wallet_address) = e.wallet
  on conflict (account_id, wallet) do nothing;
$$;

-- Inbox: the org chats a person is in and still allowed to read.
create or replace function public.org_chat_inbox(p_wallet text)
returns table (
  account_id uuid, title text, image_url text, muted boolean, unread bigint,
  last_at timestamptz, last_body text, last_photos int, last_member_id uuid, last_wallet text
)
language sql stable set search_path = public as $$
  select m.account_id, a.name::text, a.avatar_url, m.muted,
         (select count(*) from org_chat_messages x
           where x.account_id = m.account_id and x.created_at > m.last_read_at and x.member_id <> m.id
             and x.deleted_at is null and x.hidden_at is null),
         coalesce(l.created_at, m.joined_at), l.body, jsonb_array_length(l.photos), l.member_id, w.wallet
    from org_chat_members m
    join accounts a on a.id = m.account_id
    left join lateral (
      select * from org_chat_messages x
       where x.account_id = m.account_id and x.deleted_at is null and x.hidden_at is null
       order by x.created_at desc limit 1) l on true
    left join org_chat_members w on w.id = l.member_id
   where m.wallet = lower(p_wallet) and m.left_at is null and m.removed_at is null
     and exists (select 1 from org_chat_eligible(m.account_id) e where e.wallet = m.wallet)
   order by 6 desc
   limit 100;
$$;

-- Who gets a push: one per person until they open the chat again; only people still allowed in.
create or replace function public.org_chat_claim_push(p_account uuid, p_sender uuid)
returns setof text
language sql volatile set search_path = public as $$
  update org_chat_members
     set last_push_at = now()
   where account_id = p_account and id <> p_sender and not muted
     and left_at is null and removed_at is null
     and (last_push_at is null or last_push_at < last_read_at)
     and wallet in (select e.wallet from org_chat_eligible(p_account) e)
  returning wallet;
$$;

revoke all on function public.org_chat_eligible(uuid), public.org_chat_sync(uuid), public.org_chat_inbox(text),
  public.org_chat_claim_push(uuid, uuid) from public, anon, authenticated;
grant execute on function public.org_chat_eligible(uuid), public.org_chat_sync(uuid), public.org_chat_inbox(text),
  public.org_chat_claim_push(uuid, uuid) to service_role;

-- Flag: Max's wallet only until tested.
insert into public.app_settings (key, value) values ('org_chat_enabled', '0xc49de63ccfee46c6c5c3e393293f66779799fb28')
on conflict (key) do nothing;
