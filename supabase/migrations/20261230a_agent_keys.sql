-- Personal agents with a key of their own (OSP-16).
--
-- A person can allow one of their agents to publish for them. The agent then signs with its own
-- Nostr key, and the grant the person signed on their phone says so publicly. The person's own key
-- never reaches the server.
--   agent_keys          one key per person and agent; the secret is encrypted with the person's data
--                       key (user_data_keys), so withdrawing "Datenzugriff" disables it as well
--   agent_post_outbox   signed posts waiting for the relay (edge function publish-agent-posts)
-- Neither table has a policy: only the service role may touch them. They link wallets to Nostr keys.

create table if not exists public.agent_keys (
  id            uuid primary key default gen_random_uuid(),
  wallet        text not null check (wallet = lower(wallet)),
  bot_id        uuid not null references public.chat_bots(id) on delete cascade,
  pubkey        text not null unique check (pubkey ~ '^[0-9a-f]{64}$'),
  -- Null once the permission has ended: an ended key can never sign again.
  secret_sealed text,
  -- The name in the grant; shown at posts as "über ...".
  name          text not null,
  status        text not null default 'pending' check (status in ('pending', 'active', 'ended')),
  granted_from  timestamptz,
  granted_until timestamptz,
  granted_at    timestamptz,
  ended_at      timestamptz,
  created_at    timestamptz not null default now(),
  check (status = 'ended' or secret_sealed is not null)
);
create unique index if not exists agent_keys_one_live on public.agent_keys (wallet, bot_id) where status <> 'ended';
create index if not exists agent_keys_owner_idx on public.agent_keys (wallet, bot_id, created_at desc);
alter table public.agent_keys enable row level security;
revoke all on public.agent_keys from anon, authenticated;

create table if not exists public.agent_post_outbox (
  event_id   text primary key check (event_id ~ '^[0-9a-f]{64}$'),
  post_id    uuid not null references public.posts(id) on delete cascade,
  event      jsonb not null,
  status     text not null default 'pending' check (status in ('pending', 'published', 'failed')),
  attempts   int not null default 0,
  message    text,
  created_at timestamptz not null default now()
);
create index if not exists agent_post_outbox_pending_idx on public.agent_post_outbox (created_at) where status = 'pending';
alter table public.agent_post_outbox enable row level security;
revoke all on public.agent_post_outbox from anon, authenticated;

-- A post that starts in Ortis is in the feed before it is in the index. Until then "not in the
-- index" says nothing, so sync_app_posts must not hide it.
alter table public.nostr_app_posts add column if not exists grace_until timestamptz;

do $$
declare d text := pg_get_functiondef('public.sync_app_posts(text[],text[])'::regprocedure);
declare anchor text := 'where a.event_id = any (p_missing) and a.post_id = p.id';
begin
  if position('grace_until' in d) > 0 then return; end if;
  if position(anchor in d) = 0 then raise exception 'unexpected function body'; end if;
  execute replace(d, anchor, anchor || ' and (a.grace_until is null or a.grace_until < now())');
end $$;

-- One transaction: the feed post, its signed event, and the two ledgers that stop the importer and
-- the person's phone from publishing it a second time.
create or replace function public.create_agent_post(
  p_wallet text, p_account_id uuid, p_content text, p_media text[], p_place_ags text, p_via text, p_event jsonb
) returns uuid
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_post uuid;
begin
  -- via_app is set afterwards on purpose: posts of connected apps are never announced to the whole
  -- town, but this one was read and approved by the person in Ortis like any post of their own.
  insert into posts (wallet_address, account_id, content, media_urls, category, feed_type, post_type, status, place_ags, created_at)
  values (lower(p_wallet), p_account_id, p_content, coalesce(p_media, '{}'), 'generell', 'main', 'user', 'published', p_place_ags,
          to_timestamp((p_event->>'created_at')::bigint))
  returning id into v_post;
  update posts set via_app = p_via where id = v_post;

  insert into nostr_app_posts (event_id, app_key, post_id, outcome, grace_until)
  values (p_event->>'id', p_event->>'pubkey', v_post, 'posted', now() + interval '30 minutes');
  -- No event id and no key: this table is public.
  insert into nostr_publications (source_type, source_id, pubkey_hex, event_id, status, relay_message)
  values ('post', v_post::text, repeat('0', 64), null, 'published', 'written by a personal agent')
  on conflict (source_type, source_id) do nothing;
  insert into agent_post_outbox (event_id, post_id, event) values (p_event->>'id', v_post, p_event);
  return v_post;
end $$;

-- The relay refused for good. The person approved the post, so it stays; without the ledger row
-- their phone publishes it under their own key, as it does for every other post.
create or replace function public.give_up_agent_post(p_event_id text, p_message text)
returns void
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_post uuid;
begin
  update agent_post_outbox set status = 'failed', message = left(p_message, 300)
   where event_id = p_event_id and status = 'pending' returning post_id into v_post;
  if v_post is null then return; end if;
  delete from nostr_app_posts where event_id = p_event_id;
  delete from nostr_publications where source_type = 'post' and source_id = v_post::text and pubkey_hex = repeat('0', 64);
  update posts set via_app = null where id = v_post;
end $$;

revoke all on function public.create_agent_post(text, uuid, text, text[], text, text, jsonb) from public, anon, authenticated;
revoke all on function public.give_up_agent_post(text, text) from public, anon, authenticated;
grant execute on function public.create_agent_post(text, uuid, text, text[], text, text, jsonb) to service_role;
grant execute on function public.give_up_agent_post(text, text) to service_role;

-- Off until switched on: 'true' = everyone, a comma list = those wallets.
insert into public.app_settings (key, value) values ('agent_keys_enabled', 'false') on conflict (key) do nothing;
