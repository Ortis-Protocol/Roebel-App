-- Tables no app version writes to. Row level security was on, but the write policies were always true,
-- so anyone with the public key could change or delete the rows. Writes now go through the website server
-- (service role, after a login check). Checked against the store builds d7510f64 and 3b1e136c.

do $$
declare
  p record;
  public_read text[] := array['daily_advisories', 'pois', 'service_alerts', 'story_collections', 'story_slides', 'tour_stops', 'tours',
    'transit_departures', 'transit_lines', 'transit_stops', 'wildlife_seasonal_events', 'wildlife_species'];
  server_only text[] := array['flyers', 'funding_program_sources', 'funding_programs', 'mecky_drafts', 'mecky_outreach_log',
    'org_funding_matches', 'org_funding_profiles'];
  t text;
begin
  foreach t in array public_read || server_only loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke insert, update, delete, truncate, references, trigger on table public.%I from public, anon, authenticated', t);
  end loop;
  foreach t in array server_only loop
    execute format('revoke select on table public.%I from public, anon, authenticated', t);
  end loop;
  for p in select policyname, tablename from pg_policies
    where schemaname = 'public' and ((tablename = any (public_read) and cmd <> 'SELECT') or tablename = any (server_only))
  loop execute format('drop policy %I on public.%I', p.policyname, p.tablename); end loop;
end $$;

-- The app only adds rows here; changing them is admin work.
revoke update, delete, truncate, references, trigger on table public.help_requests, public.wildlife_sightings from public, anon, authenticated;
drop policy if exists "help_requests_update" on public.help_requests;
drop policy if exists "wildlife_sightings_update" on public.wildlife_sightings;
