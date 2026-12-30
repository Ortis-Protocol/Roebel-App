-- Live updates for direct messages and notifications without their content. Only adds things; released apps are not affected.
-- Each person gets a channel with a random name that only the server hands out, to its owner. The signal says that
-- something changed; the content is fetched through the server.
create table public.private_channels (
  wallet_address text primary key check (wallet_address = lower(wallet_address)),
  topic uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table public.private_channels enable row level security;
revoke all on table public.private_channels from public, anon, authenticated;
grant all on table public.private_channels to service_role;

create or replace function public.signal_private_channels(p_wallets text[], p_event text, p_payload jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_topic uuid;
begin
  for v_topic in select c.topic from public.private_channels c where c.wallet_address = any (p_wallets) loop
    perform realtime.send(p_payload, p_event, 'me:' || v_topic::text, false);
  end loop;
exception when others then
  -- A missed signal must never stop a message.
  raise warning 'signal_private_channels: %', sqlerrm;
end $$;
revoke execute on function public.signal_private_channels(text[], text, jsonb) from public, anon, authenticated;

create or replace function public.signal_new_direct_message()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.signal_private_channels(
    array(select distinct lower(ao.wallet_address)
          from public.conversations c
          join public.account_owners ao on ao.account_id in (c.participant_one_account_id, c.participant_two_account_id)
          where c.id = new.conversation_id and coalesce(ao.role, 'owner') in ('owner', 'admin')),
    'message', jsonb_build_object('conversation_id', new.conversation_id));
  return null;
end $$;
revoke execute on function public.signal_new_direct_message() from public, anon, authenticated;
create trigger signal_new_direct_message after insert on public.direct_messages
  for each row execute function public.signal_new_direct_message();

create or replace function public.signal_new_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.signal_private_channels(array[lower(new.recipient_wallet)], 'notification', '{}'::jsonb);
  return null;
end $$;
revoke execute on function public.signal_new_notification() from public, anon, authenticated;
create trigger signal_new_notification after insert on public.notifications
  for each row execute function public.signal_new_notification();
