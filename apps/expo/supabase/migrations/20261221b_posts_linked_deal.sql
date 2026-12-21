-- A post can carry an org deal (business_deals), like it carries an event or a listing.
-- The only FK from posts to business_deals, so no embed becomes ambiguous (PGRST201).
alter table public.posts
  add column if not exists linked_deal_id uuid references public.business_deals(id) on delete set null;
create index if not exists posts_linked_deal_id_idx on public.posts (linked_deal_id) where linked_deal_id is not null;

-- feed_post_json: same as before plus 'linked_deal' (null when absent or not active).
create or replace function public.feed_post_json(p_post posts, p_include_quoted boolean default true)
 returns jsonb
 language plpgsql
 stable
as $function$
declare
  v jsonb;
  v_quoted public.posts;
begin
  -- Shape mirrors the client's FEED_POST_SELECT PostgREST embed exactly:
  -- author/account/sticker/linked_event/linked_marketplace/linked_deal/linked_mini_app as
  -- objects (null when absent), links as array, poll as object (unique
  -- post_id), quoted_post one level deep. mergeAccountIntoAuthor on the
  -- client does the author.account fold, same as for PostgREST responses.
  v := to_jsonb(p_post) || jsonb_build_object(
    'author', (
      select jsonb_build_object(
        'wallet_address', u.wallet_address,
        'username', u.username,
        'profile_picture_url', u.profile_picture_url,
        'is_verified_citizen', u.is_verified_citizen,
        'tier', u.tier,
        'equipped_frame_asset_url', u.equipped_frame_asset_url
      )
      from public.users u
      where u.wallet_address = p_post.wallet_address
    ),
    'account', (
      select jsonb_build_object(
        'id', a.id, 'account_type', a.account_type,
        'name', a.name, 'avatar_url', a.avatar_url
      )
      from public.accounts a
      where a.id = p_post.account_id
    ),
    'links', coalesce(
      (select jsonb_agg(to_jsonb(l))
       from public.post_links l where l.post_id = p_post.id),
      '[]'::jsonb
    ),
    'poll', (
      select to_jsonb(pp)
      from public.post_polls pp
      where pp.post_id = p_post.id
      limit 1
    ),
    'linked_event', (
      select jsonb_build_object(
        'id', e.id, 'title', e.title, 'date', e.date, 'time', e.time,
        'location', e.location, 'image_url', e.image_url, 'category', e.category
      )
      from public.events e
      where e.id = p_post.linked_event_id
    ),
    'linked_marketplace', (
      select jsonb_build_object(
        'id', m.id, 'title', m.title, 'price', m.price,
        'price_type', m.price_type, 'category', m.category,
        'condition', m.condition, 'media_urls', m.media_urls,
        'neighborhood', m.neighborhood
      )
      from public.marketplace_listings m
      where m.id = p_post.linked_marketplace_id
    ),
    'linked_deal', (
      select jsonb_build_object(
        'id', d.id, 'title', d.title, 'deal_type', d.deal_type,
        'deal_value', d.deal_value, 'image_url', d.image_url,
        'end_date', d.end_date, 'status', d.status,
        'business', (
          select jsonb_build_object('id', b.id, 'name', b.name, 'logo_url', b.logo_url)
          from public.businesses b where b.id = d.business_id
        )
      )
      from public.business_deals d
      where d.id = p_post.linked_deal_id and d.status = 'active'
    ),
    'sticker', (
      select jsonb_build_object(
        'id', lr.id, 'type', lr.type, 'name', lr.name, 'asset_url', lr.asset_url
      )
      from public.lootbox_rewards lr
      where lr.id = p_post.sticker_reward_id
    ),
    'linked_mini_app', (
      select jsonb_build_object(
        'id', ma.id, 'slug', ma.slug, 'name', ma.name,
        'description', ma.description, 'icon_url', ma.icon_url,
        'primary_color', ma.primary_color, 'category', ma.category
      )
      from public.mini_apps ma
      where ma.id = p_post.linked_mini_app_id and ma.status = 'live'
    )
  );

  if p_include_quoted and p_post.quoted_post_id is not null then
    select * into v_quoted
    from public.posts
    where id = p_post.quoted_post_id and status = 'published';
    if found then
      v := v || jsonb_build_object(
        'quoted_post', public.feed_post_json(v_quoted, false)
      );
    else
      v := v || jsonb_build_object('quoted_post', null);
    end if;
  end if;

  return v;
end;
$function$;

-- New post type for a shared deal.
alter table public.posts drop constraint posts_post_type_check;
alter table public.posts add constraint posts_post_type_check check (post_type = any (array[
  'user', 'mecky', 'event_share', 'marketplace_share', 'event_experience', 'repost', 'quote',
  'mini_app_share', 'org_experience', 'deal_share'
]::text[]));
