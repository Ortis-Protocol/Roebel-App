-- Mecky as a member of event chats: anyone in the chat can write "@Mecky …" and gets an answer
-- in the chat. An answer is a normal message row with bot_slug set; member_id stays the person
-- who asked, so they (and the organiser) can delete it and it goes when they are removed.
-- Mecky only sees messages that address him, never the rest of the chat (lib/event-chat/mecky.ts).

alter table public.event_chat_messages add column if not exists bot_slug text
  check (bot_slug is null or bot_slug ~ '^[a-z0-9-]{1,40}$');

-- The inbox gains last_bot, and an answer counts as unread for the person who asked too.
drop function if exists public.event_chat_inbox(text);
create function public.event_chat_inbox(p_wallet text)
returns table (
  event_id uuid, title text, image_url text, event_date date, muted boolean, unread bigint,
  last_at timestamptz, last_body text, last_photos int, last_member_id uuid, last_wallet text, last_bot text
)
language sql stable set search_path = public as $$
  select m.event_id, e.title::text, e.image_url, e.date, m.muted,
         (select count(*) from event_chat_messages x
           where x.event_id = m.event_id and x.created_at > m.last_read_at
             and (x.member_id <> m.id or x.bot_slug is not null)
             and x.deleted_at is null and x.hidden_at is null),
         coalesce(l.created_at, m.joined_at), l.body, jsonb_array_length(l.photos), l.member_id,
         case when l.bot_slug is null then a.wallet end, l.bot_slug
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

revoke all on function public.event_chat_inbox(text) from public, anon, authenticated;
grant execute on function public.event_chat_inbox(text) to service_role;

-- Kill switch: 'false' = Mecky stays silent in event chats (row missing = off).
insert into public.app_settings (key, value) values ('event_chat_mecky_enabled', 'true')
on conflict (key) do nothing;
