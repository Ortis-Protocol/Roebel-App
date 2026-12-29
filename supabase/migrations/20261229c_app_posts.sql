-- Posts written by connected apps (OSP-16 delegated keys, OSP-18 places) in the feed.
--
-- The edge function `import-app-posts` reads the node's index every two minutes and
-- calls the functions below. Three rules shape this file:
--   * posts.via_app holds only the app NAME the member approved in the grant. The signed
--     event id and the app key stay in nostr_app_posts, which only service_role can read:
--     posts is public and carries the wallet, so an event id there would link every
--     member's wallet to their Nostr key (see 20260727_nostr_identity_bridge.sql).
--   * Posts from apps never push to the whole town (OSP-18 section 4).
--   * The posting rules trigger runs unchanged, so limits are the same as in the app.

alter table public.posts add column if not exists via_app text;
comment on column public.posts.via_app is
  'Name of the connected app that wrote this post for the member, from the grant (OSP-16). Null = written in Ortis.';

create table if not exists public.nostr_app_posts (
  event_id   text primary key check (event_id ~ '^[0-9a-f]{64}$'),
  app_key    text not null check (app_key ~ '^[0-9a-f]{64}$'),
  post_id    uuid references public.posts(id) on delete set null,
  outcome    text not null check (outcome in ('posted', 'refused')),
  reason     text,
  -- Set while the post is hidden because its event left the index. Only then may the import bring it back.
  removed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists nostr_app_posts_post_idx on public.nostr_app_posts (post_id);
alter table public.nostr_app_posts enable row level security;
-- No policy on purpose: its absence is the access control.
revoke all on public.nostr_app_posts from anon, authenticated;

drop trigger if exists trg_notify_new_main_post on public.posts;
create trigger trg_notify_new_main_post
  after insert on public.posts
  for each row
  when (new.feed_type = 'main' and new.status = 'published' and new.post_type <> 'repost' and new.via_app is null)
  execute function public.notify_new_main_post();

-- Import one event. Returns {outcome, reason?, post_id?}. Safe to call twice.
create or replace function public.import_app_post(
  p_event_id text, p_app_key text, p_member text, p_app_name text, p_content text,
  p_media text[], p_category text, p_place_ags text, p_created_at timestamptz
) returns jsonb
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_wallet text;
  v_post uuid;
  v_reason text;
begin
  if exists (select 1 from nostr_app_posts where event_id = p_event_id) then
    return jsonb_build_object('outcome', 'known');
  end if;

  select u.wallet_address into v_wallet
    from nostr_identities n
    join users u on lower(u.wallet_address) = n.wallet_address
   where n.pubkey_hex = lower(p_member) and n.revoked_at is null
   limit 1;
  -- Not recorded: the member may register their key while the event is still recent.
  if v_wallet is null then
    return jsonb_build_object('outcome', 'skipped', 'reason', 'UNKNOWN_MEMBER');
  end if;

  begin
    insert into posts (wallet_address, content, media_urls, category, feed_type, post_type, place_ags, via_app, created_at)
    values (v_wallet, p_content, coalesce(p_media, '{}'), p_category, 'main', 'user', p_place_ags,
            coalesce(nullif(btrim(p_app_name), ''), 'Verbundene App'), least(p_created_at, now()))
    returning id into v_post;
  exception when raise_exception then
    -- The posting rules said no (rate limit, no location proof, new account). Final, as in
    -- the app: a refused post must not appear by surprise a day later.
    v_reason := split_part(sqlerrm, ':', 1);
  end;

  insert into nostr_app_posts (event_id, app_key, post_id, outcome, reason)
  values (p_event_id, lower(p_app_key), v_post, case when v_post is null then 'refused' else 'posted' end, v_reason);

  return jsonb_strip_nulls(jsonb_build_object(
    'outcome', case when v_post is null then 'refused' else 'posted' end, 'reason', v_reason, 'post_id', v_post));
end $$;

-- Hide posts whose event left the index (post, app permission or account deleted) and bring
-- back those this function hid earlier, e.g. while the index was being rebuilt. A post the
-- member deleted in Ortis or that moderation flagged is never brought back.
create or replace function public.sync_app_posts(p_present text[], p_missing text[])
returns jsonb
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_hidden int;
  v_restored int;
begin
  with hit as (
    update posts p set status = 'deleted', updated_at = now()
      from nostr_app_posts a
     where a.event_id = any (p_missing) and a.post_id = p.id and p.status = 'published'
    returning a.event_id
  ), mark as (
    update nostr_app_posts a set removed_at = now() from hit where a.event_id = hit.event_id returning 1
  ) select count(*) into v_hidden from mark;

  with hit as (
    update posts p set status = 'published', updated_at = now()
      from nostr_app_posts a
     where a.event_id = any (p_present) and a.removed_at is not null and a.post_id = p.id and p.status = 'deleted'
    returning a.event_id
  ), mark as (
    update nostr_app_posts a set removed_at = null from hit where a.event_id = hit.event_id returning 1
  ) select count(*) into v_restored from mark;

  return jsonb_build_object('hidden', v_hidden, 'restored', v_restored);
end $$;

revoke all on function public.import_app_post(text, text, text, text, text, text[], text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.sync_app_posts(text[], text[]) from public, anon, authenticated;
grant execute on function public.import_app_post(text, text, text, text, text, text[], text, text, timestamptz) to service_role;
grant execute on function public.sync_app_posts(text[], text[]) to service_role;
