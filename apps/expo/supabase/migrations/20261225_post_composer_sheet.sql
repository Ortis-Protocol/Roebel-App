-- Post composer sheet (2026-12-25): reply settings, scheduled posts, post insights.
-- Additive only. Old app builds keep working: new columns have defaults and the
-- changed increment_post_views keeps its signature.

-- ─── 1. Who can reply ───────────────────────────────────────────────────────

alter table public.posts
  add column if not exists reply_audience text not null default 'everyone';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'posts_reply_audience_check') then
    alter table public.posts
      add constraint posts_reply_audience_check
      check (reply_audience in ('everyone', 'followers', 'following'));
  end if;
end $$;

create or replace function public.enforce_reply_audience()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_post public.posts%rowtype;
begin
  select * into v_post from public.posts where id = new.post_id;
  if not found or v_post.reply_audience = 'everyone' then
    return new;
  end if;
  -- The author can always answer under the own post; Mecky answers mentions.
  if lower(new.wallet_address) = lower(v_post.wallet_address) or new.wallet_address = 'mecky_bot' then
    return new;
  end if;

  if v_post.reply_audience = 'followers' then
    -- Posts from before the accounts model have no account to follow.
    if v_post.account_id is null then
      return new;
    end if;
    if exists (
      select 1 from public.account_follows f
      where lower(f.follower_wallet) = lower(new.wallet_address)
        and f.target_account_id = v_post.account_id
    ) then
      return new;
    end if;
  elsif v_post.reply_audience = 'following' then
    if new.account_id is not null and exists (
      select 1 from public.account_follows f
      where lower(f.follower_wallet) = lower(v_post.wallet_address)
        and f.target_account_id = new.account_id
    ) then
      return new;
    end if;
  end if;

  raise exception 'REPLIES_RESTRICTED:%', v_post.reply_audience using errcode = 'P0001';
end;
$$;

drop trigger if exists trg_enforce_reply_audience on public.post_comments;
create trigger trg_enforce_reply_audience
  before insert on public.post_comments
  for each row execute function public.enforce_reply_audience();

-- ─── 2. Scheduled posts ─────────────────────────────────────────────────────
-- A scheduled post waits here and becomes a normal posts row when it is due,
-- so every insert trigger (posting rules, push, counts) runs at publish time.

create table if not exists public.scheduled_posts (
  id uuid primary key default gen_random_uuid(),
  wallet_address text not null,
  account_id uuid references public.accounts(id) on delete cascade,
  payload jsonb not null,
  scheduled_at timestamptz not null,
  status text not null default 'scheduled'
    check (status in ('scheduled', 'published', 'failed')),
  post_id uuid references public.posts(id) on delete set null,
  error text,
  -- Set once the author's device has signed the published post onto the public record.
  mirrored_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists scheduled_posts_due_idx
  on public.scheduled_posts (scheduled_at) where status = 'scheduled';
create index if not exists scheduled_posts_wallet_idx
  on public.scheduled_posts (lower(wallet_address));

-- Only reachable through the functions below.
alter table public.scheduled_posts enable row level security;
revoke all on public.scheduled_posts from anon, authenticated;

create or replace function public.schedule_post(
  p_wallet text,
  p_payload jsonb,
  p_scheduled_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id uuid;
  v_pending int;
begin
  if p_wallet is null or btrim(p_wallet) = '' then
    raise exception 'USER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.users where lower(wallet_address) = lower(p_wallet)) then
    raise exception 'USER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_scheduled_at is null or p_scheduled_at <= now() or p_scheduled_at > now() + interval '90 days' then
    raise exception 'SCHEDULE_TIME_INVALID' using errcode = 'P0001';
  end if;
  if char_length(coalesce(p_payload->>'content', '')) > 500 then
    raise exception 'CONTENT_TOO_LONG' using errcode = 'P0001';
  end if;

  select count(*) into v_pending
    from public.scheduled_posts
   where lower(wallet_address) = lower(p_wallet) and status = 'scheduled';
  if v_pending >= 20 then
    raise exception 'SCHEDULE_LIMIT' using errcode = 'P0001';
  end if;

  insert into public.scheduled_posts (wallet_address, account_id, payload, scheduled_at)
  values (
    p_wallet,
    nullif(p_payload->>'account_id', '')::uuid,
    p_payload,
    p_scheduled_at
  )
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.list_scheduled_posts(p_wallet text)
returns setof jsonb
language sql
security definer
stable
set search_path to 'public'
as $$
  select jsonb_build_object(
    'id', s.id,
    'account_id', s.account_id,
    'payload', s.payload,
    'scheduled_at', s.scheduled_at,
    'status', s.status,
    'error', s.error
  )
  from public.scheduled_posts s
  where lower(s.wallet_address) = lower(p_wallet)
    and s.status in ('scheduled', 'failed')
  order by s.scheduled_at asc;
$$;

create or replace function public.cancel_scheduled_post(p_id uuid, p_wallet text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  delete from public.scheduled_posts
   where id = p_id
     and lower(wallet_address) = lower(p_wallet)
     and status in ('scheduled', 'failed');
end;
$$;

-- Returns the published-but-unsigned posts of this wallet once, so the
-- author's device can sign them onto the public record (Nostr) on next open.
create or replace function public.claim_scheduled_post_mirrors(p_wallet text)
returns setof uuid
language sql
security definer
set search_path to 'public'
as $$
  update public.scheduled_posts
     set mirrored_at = now()
   where lower(wallet_address) = lower(p_wallet)
     and status = 'published'
     and mirrored_at is null
     and post_id is not null
  returning post_id;
$$;

create or replace function public.publish_due_scheduled_posts()
returns int
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  r record;
  v_post_id uuid;
  v_count int := 0;
  v_is_citizen boolean;
  v_notify_url text;
  v_key text;
begin
  for r in
    select * from public.scheduled_posts
     where status = 'scheduled' and scheduled_at <= now()
     order by scheduled_at
     limit 50
     for update skip locked
  loop
    begin
      insert into public.posts (
        wallet_address, account_id, content, category, feed_type, post_type,
        media_urls, video_url,
        linked_event_id, linked_marketplace_id, linked_mini_app_id, linked_deal_id,
        sticker_reward_id, stadtkasse_snapshot, quoted_post_id, reply_audience, status
      ) values (
        r.wallet_address,
        r.account_id,
        coalesce(r.payload->>'content', ''),
        coalesce(r.payload->>'category', 'generell'),
        coalesce(r.payload->>'feed_type', 'main'),
        coalesce(r.payload->>'post_type', 'user'),
        coalesce(
          (select array_agg(x) from jsonb_array_elements_text(
             case when jsonb_typeof(r.payload->'media_urls') = 'array'
                  then r.payload->'media_urls' else '[]'::jsonb end) as t(x)),
          '{}'::text[]
        ),
        nullif(r.payload->>'video_url', ''),
        nullif(r.payload->>'linked_event_id', '')::uuid,
        nullif(r.payload->>'linked_marketplace_id', '')::uuid,
        nullif(r.payload->>'linked_mini_app_id', '')::uuid,
        nullif(r.payload->>'linked_deal_id', '')::uuid,
        nullif(r.payload->>'sticker_reward_id', '')::uuid,
        case when jsonb_typeof(r.payload->'stadtkasse_snapshot') = 'object'
             then r.payload->'stadtkasse_snapshot' end,
        nullif(r.payload->>'quoted_post_id', '')::uuid,
        coalesce(r.payload->>'reply_audience', 'everyone'),
        'published'
      )
      returning id into v_post_id;

      if jsonb_typeof(r.payload->'poll'->'options') = 'array' then
        insert into public.post_polls (post_id, poll_type, options, expires_at)
        values (
          v_post_id,
          coalesce(r.payload->'poll'->>'poll_type', 'single'),
          (select array_agg(x) from jsonb_array_elements_text(r.payload->'poll'->'options') as t(x)),
          now() + interval '7 days'
        );
      end if;

      update public.scheduled_posts
         set status = 'published', post_id = v_post_id, error = null
       where id = r.id;
      v_count := v_count + 1;
    exception when others then
      update public.scheduled_posts
         set status = 'failed', error = left(sqlerrm, 300)
       where id = r.id;
      continue;
    end;

    -- Same background moderation the app starts for a non-citizen's own post.
    begin
      select coalesce(u.is_verified_citizen, false) or u.tier = 'citizen' into v_is_citizen
        from public.users u where lower(u.wallet_address) = lower(r.wallet_address) limit 1;
      if not coalesce(v_is_citizen, false) and coalesce(r.payload->>'post_type', 'user') = 'user' then
        select decrypted_secret into v_notify_url from vault.decrypted_secrets where name = 'edge_send_notification_url';
        select decrypted_secret into v_key from vault.decrypted_secrets where name = 'edge_send_notification_key';
        if v_notify_url is not null and v_key is not null then
          perform net.http_post(
            url := regexp_replace(v_notify_url, '/functions/v1/.*$', '/functions/v1/moderate-post'),
            headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
            body := jsonb_build_object('post_id', v_post_id),
            timeout_milliseconds := 5000
          );
        end if;
      end if;
    exception when others then
      raise warning 'publish_due_scheduled_posts: moderation call failed for post %: %', v_post_id, sqlerrm;
    end;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.publish_due_scheduled_posts() from public, anon, authenticated;
grant execute on function public.schedule_post(text, jsonb, timestamptz) to anon, authenticated;
grant execute on function public.list_scheduled_posts(text) to anon, authenticated;
grant execute on function public.cancel_scheduled_post(uuid, text) to anon, authenticated;
grant execute on function public.claim_scheduled_post_mirrors(text) to anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'publish-scheduled-posts') then
    perform cron.unschedule('publish-scheduled-posts');
  end if;
  perform cron.schedule('publish-scheduled-posts', '* * * * *', 'select public.publish_due_scheduled_posts()');
end $$;

-- ─── 3. Post insights ───────────────────────────────────────────────────────
-- post_views keeps one row per viewer; the hourly table adds the time axis.

create table if not exists public.post_view_hourly (
  post_id uuid not null references public.posts(id) on delete cascade,
  hour timestamptz not null,
  views int not null default 0,
  primary key (post_id, hour)
);
alter table public.post_view_hourly enable row level security;
revoke all on public.post_view_hourly from anon, authenticated;

create or replace function public.increment_post_views(p_post_ids uuid[], p_wallet text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if p_wallet is null or btrim(p_wallet) = '' or p_post_ids is null or array_length(p_post_ids, 1) is null then
    return;
  end if;

  insert into public.post_views (post_id, wallet_address)
    select distinct unnest(p_post_ids), lower(p_wallet)
  on conflict (post_id, wallet_address)
    do update set view_count = post_views.view_count + 1,
                  last_viewed_at = now();

  update public.posts
     set views_count = views_count + 1
   where id = any(p_post_ids)
     and status = 'published';

  insert into public.post_view_hourly (post_id, hour, views)
    select p.id, date_trunc('hour', now()), 1
      from public.posts p
     where p.id = any(p_post_ids)
       and p.status = 'published'
  on conflict (post_id, hour)
    do update set views = post_view_hourly.views + 1;
end;
$$;

create or replace function public.get_post_insights(p_post_id uuid, p_wallet text)
returns jsonb
language plpgsql
security definer
stable
set search_path to 'public'
as $$
declare
  v_post public.posts%rowtype;
begin
  select * into v_post from public.posts where id = p_post_id;
  if not found or p_wallet is null or lower(v_post.wallet_address) <> lower(p_wallet) then
    raise exception 'NOT_OWNER' using errcode = 'P0001';
  end if;

  return jsonb_build_object(
    'created_at', v_post.created_at,
    'views', coalesce(v_post.views_count, 0),
    'viewers', (select count(*) from public.post_views v where v.post_id = p_post_id),
    'likes', coalesce(v_post.likes_count, 0),
    'comments', coalesce(v_post.comments_count, 0),
    'reposts', (select count(*) from public.posts q
                 where q.quoted_post_id = p_post_id and q.post_type = 'repost' and q.status = 'published'),
    'quotes', (select count(*) from public.posts q
                where q.quoted_post_id = p_post_id and q.post_type = 'quote' and q.status = 'published'),
    'series', coalesce(
      (select jsonb_agg(jsonb_build_object('t', h.hour, 'v', h.views) order by h.hour)
         from public.post_view_hourly h where h.post_id = p_post_id),
      '[]'::jsonb
    )
  );
end;
$$;

grant execute on function public.get_post_insights(uuid, text) to anon, authenticated;
