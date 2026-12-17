-- Event chats: one group chat per event, replacing the "Erfahrungen" section in the app.
-- Members only. Everything goes through /api/event-chat (service role): the tables have RLS on
-- and NO policies, so the public anon key can read neither messages nor who is in a chat.
-- Photos live in the private bucket `event-chat` and are handed out as signed URLs.

create table if not exists public.event_chat_members (
  id           uuid primary key default gen_random_uuid(),
  event_id     uuid not null references public.events(id) on delete cascade,
  user_id      uuid not null references public.users(id) on delete cascade,
  wallet       text not null check (wallet = lower(wallet)),
  joined_at    timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  last_push_at timestamptz,
  muted        boolean not null default false,
  left_at      timestamptz,
  removed_at   timestamptz,           -- removed by the organiser: cannot join again
  unique (event_id, wallet)
);
create index if not exists event_chat_members_wallet_idx on public.event_chat_members (wallet) where left_at is null;

create table if not exists public.event_chat_messages (
  id          uuid primary key,       -- made by the app, so a retried send cannot post twice
  event_id    uuid not null references public.events(id) on delete cascade,
  member_id   uuid not null references public.event_chat_members(id) on delete cascade,
  body        text not null default '' check (char_length(body) <= 2000),
  photos      jsonb not null default '[]'::jsonb check (jsonb_typeof(photos) = 'array' and jsonb_array_length(photos) <= 6),
  reply_to_id uuid references public.event_chat_messages(id) on delete set null,
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  hidden_at   timestamptz,            -- hidden after three reports
  check (deleted_at is not null or body <> '' or jsonb_array_length(photos) > 0)
);
create index if not exists event_chat_messages_event_idx on public.event_chat_messages (event_id, created_at desc);
create index if not exists event_chat_messages_member_idx on public.event_chat_messages (member_id);

create table if not exists public.event_chat_reactions (
  message_id uuid not null references public.event_chat_messages(id) on delete cascade,
  member_id  uuid not null references public.event_chat_members(id) on delete cascade,
  emoji      text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id, member_id, emoji)
);

create table if not exists public.event_chat_reports (
  message_id uuid not null references public.event_chat_messages(id) on delete cascade,
  member_id  uuid not null references public.event_chat_members(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id, member_id)
);

alter table public.event_chat_members   enable row level security;
alter table public.event_chat_messages  enable row level security;
alter table public.event_chat_reactions enable row level security;
alter table public.event_chat_reports   enable row level security;
revoke all on public.event_chat_members, public.event_chat_messages,
              public.event_chat_reactions, public.event_chat_reports from public, anon, authenticated;
grant all on public.event_chat_members, public.event_chat_messages,
             public.event_chat_reactions, public.event_chat_reports to service_role;

-- All chats a person is in, with the last message and the unread count (inbox).
create or replace function public.event_chat_inbox(p_wallet text)
returns table (
  event_id uuid, title text, image_url text, event_date date, muted boolean, unread bigint,
  last_at timestamptz, last_body text, last_photos int, last_member_id uuid, last_wallet text
)
language sql stable set search_path = public as $$
  select m.event_id, e.title::text, e.image_url, e.date, m.muted,
         (select count(*) from event_chat_messages x
           where x.event_id = m.event_id and x.created_at > m.last_read_at and x.member_id <> m.id
             and x.deleted_at is null and x.hidden_at is null),
         coalesce(l.created_at, m.joined_at), l.body, jsonb_array_length(l.photos), l.member_id, a.wallet
    from event_chat_members m
    join events e on e.id = m.event_id
    left join lateral (
      select * from event_chat_messages x
       where x.event_id = m.event_id and x.deleted_at is null and x.hidden_at is null
       order by x.created_at desc limit 1) l on true
    left join event_chat_members a on a.id = l.member_id
   where m.wallet = lower(p_wallet) and m.left_at is null and m.removed_at is null
   order by 7 desc
   limit 100;
$$;

-- Who gets a push for a new message. At most one per person until they open the chat again,
-- so a busy chat does not ring all evening. Claiming and marking is one statement.
create or replace function public.event_chat_claim_push(p_event uuid, p_sender uuid)
returns setof text
language sql volatile set search_path = public as $$
  update event_chat_members
     set last_push_at = now()
   where event_id = p_event and id <> p_sender and not muted
     and left_at is null and removed_at is null
     and (last_push_at is null or last_push_at < last_read_at)
  returning wallet;
$$;

revoke all on function public.event_chat_inbox(text), public.event_chat_claim_push(uuid, uuid) from public, anon, authenticated;
grant execute on function public.event_chat_inbox(text), public.event_chat_claim_push(uuid, uuid) to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-chat', 'event-chat', false, 10485760, array['image/jpeg'])
on conflict (id) do nothing;

-- Kill switch: set to 'false' to switch the chats off in every app version.
insert into public.app_settings (key, value) values ('event_chats_enabled', 'true')
on conflict (key) do nothing;
