-- The public app key could change or delete any row of these tables. The live Röbel app (3.9.0) still writes some of
-- them directly, so those writes stay possible in exactly the form that app uses; everything else goes through the
-- web server (service role). The rest is closed in a later migration, after the next production update of the app.

-- The value of `<column>=eq.<value>` in the address of the current API request, only for requests to that table.
-- The gateway sets x-envoy-original-path itself; a caller cannot forge it.
create or replace function public.request_row(p_table text, p_column text)
returns text language sql stable set search_path = '' as $$
  select case when current_setting('request.path', true) = '/' || p_table then
    (regexp_match(
      split_part(nullif(current_setting('request.headers', true), '')::json ->> 'x-envoy-original-path', '?', 2),
      '(?:^|&)' || p_column || '=eq\.([A-Za-z0-9_-]+)(?:&|$)'))[1]
  end
$$;

-- An upsert has no such filter; it only reaches the row whose key it brings along. Refused when the gateway header is
-- missing, so that no client takes "not found" for "new device" and overwrites its settings.
create or replace function public.request_is_insert(p_table text)
returns boolean language sql stable set search_path = '' as $$
  select coalesce(current_setting('request.path', true) = '/' || p_table
    and current_setting('request.method', true) = 'POST'
    and nullif(current_setting('request.headers', true), '')::json ->> 'x-envoy-original-path' is not null, false)
$$;

-- Old policies never applied (row level security was off) and most allowed everything.
do $$
declare p record;
begin
  for p in select policyname, tablename from pg_policies where schemaname = 'public' and tablename in (
    'push_tokens', 'notification_preferences', 'notification_log', 'events', 'event_views', 'event_experiences',
    'event_tickets', 'feedback', 'marketplace_listings', 'post_reports', 'request_evidence', 'roebel_card_partners')
  loop execute format('drop policy %I on public.%I', p.policyname, p.tablename); end loop;
end $$;

revoke insert, update, delete, truncate, references, trigger on table
  public.push_tokens, public.notification_preferences, public.notification_log, public.events, public.event_views,
  public.event_experiences, public.event_tickets, public.feedback, public.marketplace_listings, public.post_reports,
  public.request_evidence, public.roebel_card_partners, public.news_articles, public.movies, public.announcements,
  public.help_collections, public.help_items, public.help_videos, public.lootbox_rewards, public.rewards_tasks
  from public, anon, authenticated;

-- Buyer names and mail addresses.
revoke select on table public.event_tickets from public, anon, authenticated;

alter table public.push_tokens enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.notification_log enable row level security;
alter table public.events enable row level security;
alter table public.event_views enable row level security;
alter table public.event_experiences enable row level security;
alter table public.event_tickets enable row level security;
alter table public.feedback enable row level security;
alter table public.marketplace_listings enable row level security;
alter table public.post_reports enable row level security;
alter table public.request_evidence enable row level security;
alter table public.roebel_card_partners enable row level security;

-- Devices: a request reaches the one row whose device id it names. No list, no deleting.
grant insert, update on table public.push_tokens, public.notification_preferences to anon, authenticated;
create policy "own device: read" on public.push_tokens for select to anon, authenticated
  using ((select public.request_is_insert('push_tokens')) or device_id = (select public.request_row('push_tokens', 'device_id')));
create policy "own device: add" on public.push_tokens for insert to anon, authenticated with check (true);
create policy "own device: change" on public.push_tokens for update to anon, authenticated
  using ((select public.request_is_insert('push_tokens')) or device_id = (select public.request_row('push_tokens', 'device_id')))
  with check (true);
create policy "own device: read" on public.notification_preferences for select to anon, authenticated
  using ((select public.request_is_insert('notification_preferences')) or device_id = (select public.request_row('notification_preferences', 'device_id')));
create policy "own device: add" on public.notification_preferences for insert to anon, authenticated with check (true);
create policy "own device: change" on public.notification_preferences for update to anon, authenticated
  using ((select public.request_is_insert('notification_preferences')) or device_id = (select public.request_row('notification_preferences', 'device_id')))
  with check (true);

-- The push log also holds texts of personal messages; only what went to everyone is readable.
create policy "broadcasts: read" on public.notification_log for select to anon, authenticated
  using (notification_type in ('event_new', 'news_breaking', 'news_featured', 'post_new', 'broadcast', 'proposal_new', 'category'));

-- Events: anyone may send one in for review, without a limit. Until the next app update organisers still change theirs
-- directly: one named event of an organisation, and it goes back to review.
grant insert, delete on table public.events to anon, authenticated;
grant update (title, description, date, time, end_time, location, category, organizer_name, organizer_email, organizer_phone,
  website_url, ticket_price, status, updated_at) on table public.events to anon, authenticated;
create policy "read" on public.events for select to anon, authenticated using (true);
create policy "send in for review" on public.events for insert to anon, authenticated
  with check (status = 'pending' and is_popular is not true and source_url is null);
create policy "organiser: change, back to review" on public.events for update to anon, authenticated
  using (account_id is not null and id::text = (select public.request_row('events', 'id')))
  with check (status = 'pending');
create policy "organiser: delete" on public.events for delete to anon, authenticated
  using (account_id is not null and id::text = (select public.request_row('events', 'id')));
drop policy if exists "Allow public update to event dates" on public.event_dates;

grant insert on table public.event_views, public.event_experiences, public.feedback, public.post_reports,
  public.request_evidence, public.roebel_card_partners, public.marketplace_listings to anon, authenticated;
create policy "read" on public.event_views for select to anon, authenticated using (true);
create policy "count a view" on public.event_views for insert to anon, authenticated with check (true);
create policy "read" on public.event_experiences for select to anon, authenticated using (status = 'published');
create policy "add" on public.event_experiences for insert to anon, authenticated with check (status = 'published');

-- Feedback carries contact data: the sender gets the new row back, nobody can read it later.
create policy "send" on public.feedback for insert to anon, authenticated with check (status = 'new');
create policy "answer to the sender" on public.feedback for select to anon, authenticated using (created_at = now());
create policy "report" on public.post_reports for insert to anon, authenticated with check (true);

create policy "read" on public.request_evidence for select to anon, authenticated using (true);
create policy "add" on public.request_evidence for insert to anon, authenticated
  with check (status = 'pending' and coalesce(attester_signatures, 0) = 0 and coalesce(citizen_signatures, 0) = 0);

create policy "read" on public.roebel_card_partners for select to anon, authenticated using (true);
create policy "apply" on public.roebel_card_partners for insert to anon, authenticated
  with check (status = 'pending' and approved_at is null and coalesce(pending_balance_cents, 0) = 0
    and coalesce(lifetime_volume_cents, 0) = 0 and iban_encrypted_bytea is null);

-- Listings: like events, one named listing until the next app update.
grant update (title, description, price, price_type, category, condition, media_urls, status, booking_event_type_uri, updated_at)
  on table public.marketplace_listings to anon, authenticated;
create policy "read" on public.marketplace_listings for select to anon, authenticated using (true);
create policy "add" on public.marketplace_listings for insert to anon, authenticated
  with check (status = 'active' and coalesce(views_count, 0) = 0 and sale_enabled is not true and source_url is null);
create policy "seller: change" on public.marketplace_listings for update to anon, authenticated
  using (source_url is null and id::text = (select public.request_row('marketplace_listings', 'id'))) with check (true);

-- Counters.
create or replace function public.increment_listing_views(listing_id uuid)
returns void language sql security definer set search_path = '' as $$
  update public.marketplace_listings set views_count = coalesce(views_count, 0) + 1 where id = listing_id
$$;
create or replace function public.increment_news_views(p_article_id uuid)
returns void language sql security definer set search_path = '' as $$
  update public.news_articles set view_count = coalesce(view_count, 0) + 1 where id = p_article_id and status = 'published'
$$;
grant execute on function public.increment_news_views(uuid) to anon, authenticated;

-- The live app writes view_count itself; whatever number it sends, the counter goes up by one.
grant update (view_count) on table public.news_articles to anon, authenticated;
create or replace function public.news_view_count_step()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then new.view_count := coalesce(old.view_count, 0) + 1; end if;
  return new;
end $$;
drop trigger if exists news_view_count_step on public.news_articles;
create trigger news_view_count_step before update of view_count on public.news_articles
  for each row execute function public.news_view_count_step();

-- Anyone could restore or delete any post, and replace the bank account of any partner.
revoke execute on function public.admin_restore_post(uuid) from public, anon, authenticated;
revoke execute on function public.admin_delete_post(uuid) from public, anon, authenticated;
create or replace function public.set_partner_iban(p_partner_id uuid, p_iban_plain text)
returns void language plpgsql security definer set search_path to 'public', 'extensions' as $function$
declare
  v_key text;
begin
  if coalesce(auth.role(), 'service_role') <> 'service_role' and exists (
    select 1 from roebel_card_partners where id = p_partner_id and (iban_encrypted_bytea is not null or status <> 'pending'))
  then
    raise exception 'iban_already_set' using errcode = 'P0009';
  end if;
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'roebel_iban_key' limit 1;
  if v_key is null or v_key = '' then raise exception 'iban_key_missing'; end if;
  if p_iban_plain is null or p_iban_plain = '' then raise exception 'iban_required'; end if;
  update roebel_card_partners
     set iban_encrypted_bytea = pgp_sym_encrypt(p_iban_plain, v_key),
         iban_last4           = right(regexp_replace(p_iban_plain, '\s', '', 'g'), 4),
         iban_encrypted       = null,
         updated_at           = now()
   where id = p_partner_id;
end;
$function$;
