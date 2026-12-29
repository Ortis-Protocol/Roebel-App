-- Guest posts (OSP-18): a member may post to any place the node serves, not only their own.
-- * posts.author_place_ags = the author's home town when the post was written, sent by the app.
--   Differs from place_ags → guest post, shown with "aus <Ort>".
-- * At most 3 guest posts per person in 24 hours, never a town-wide push.
-- * The served places are the list in app_settings.app_posts_import (shared with app posts).
-- * Scheduled posts keep their place; before this they always landed in Röbel.
-- The home town is a setting on the phone, so the server trusts the value the app sends.

alter table public.posts add column if not exists author_place_ags text
  check (author_place_ags is null or author_place_ags ~ '^\d{8}$');

create index if not exists posts_guest_wallet_idx
  on public.posts (lower(wallet_address), created_at)
  where author_place_ags is not null and author_place_ags <> place_ags;

/** Places members may post to, for the picker in the composer. */
create or replace function public.postable_places()
returns table (ags text, name text)
language sql stable security definer
set search_path to 'public'
as $$
  select p.ags, p.name
    from public.places p
   where p.ags in (
     select jsonb_array_elements_text(s.value::text::jsonb -> 'places')
       from public.app_settings s where s.key = 'app_posts_import'
   )
   order by p.name;
$$;
revoke all on function public.postable_places() from public;
grant execute on function public.postable_places() to anon, authenticated, service_role;

create or replace function public.enforce_guest_post_rules()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_count  int;
  v_oldest timestamptz;
begin
  if not exists (select 1 from public.postable_places() p where p.ags = new.place_ags) then
    raise exception 'GUEST_PLACE_UNKNOWN' using errcode = 'P0001';
  end if;

  -- Two posts sent at the same moment must not both pass the count.
  perform pg_advisory_xact_lock(hashtext('guest_post:' || lower(new.wallet_address)));

  select count(*), min(created_at) into v_count, v_oldest
    from public.posts
   where lower(wallet_address) = lower(new.wallet_address)
     and author_place_ags is not null
     and author_place_ags <> place_ags
     and status <> 'deleted'
     and created_at > now() - interval '24 hours';

  if v_count >= 3 then
    raise exception 'GUEST_LIMIT_DAY:%',
      to_char(v_oldest + interval '24 hours', 'YYYY-MM-DD"T"HH24:MI:SSOF')
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_guest_post_rules() from public, anon, authenticated;

drop trigger if exists enforce_guest_post_rules_trg on public.posts;
create trigger enforce_guest_post_rules_trg
  before insert on public.posts
  for each row
  when (new.author_place_ags is not null and new.author_place_ags <> new.place_ags)
  execute function public.enforce_guest_post_rules();

-- Same trigger as 20261229d plus the guest condition.
drop trigger if exists trg_notify_new_main_post on public.posts;
create trigger trg_notify_new_main_post
  after insert on public.posts
  for each row
  when (
    new.feed_type = 'main'
    and new.status = 'published'
    and new.post_type <> 'repost'
    and new.via_app is null
    and (new.author_place_ags is null or new.author_place_ags = new.place_ags)
  )
  execute function public.notify_new_main_post();

-- Scheduled posts: carry the place and the author's home town. Patched in place so the rest of
-- the function stays exactly as it is live.
do $$
declare
  v_def text := pg_get_functiondef('public.publish_due_scheduled_posts()'::regprocedure);
  v_new text;
begin
  if position('author_place_ags' in v_def) > 0 then return; end if;
  v_new := replace(v_def,
    'quoted_post_id, reply_audience, status' || chr(10) || '      ) values (',
    'quoted_post_id, reply_audience, place_ags, author_place_ags, status' || chr(10) || '      ) values (');
  v_new := replace(v_new,
    'coalesce(r.payload->>''reply_audience'', ''everyone''),',
    'coalesce(r.payload->>''reply_audience'', ''everyone''),' || chr(10) ||
    '        coalesce(nullif(r.payload->>''place_ags'', ''''), ''13071124''),' || chr(10) ||
    '        nullif(r.payload->>''author_place_ags'', ''''),');
  if position('author_place_ags, status' in v_new) = 0 or position('->>''author_place_ags''' in v_new) = 0 then
    raise exception 'publish_due_scheduled_posts changed; patch it by hand';
  end if;
  execute v_new;
end;
$$;
