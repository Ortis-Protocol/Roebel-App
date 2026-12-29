-- The org_profile rows of nostr_publications name the Nostr key the node signs an organisation's events
-- with. Since 2026-12-29 an owner authorises that key on Gnosis (OrgRegistry.setNostrKey), so nobody but
-- the node may write it: with the open policy "nostr_publications_all" anyone holding the app's anon key
-- could have put their own key there. The app only reads these rows; its own source types stay writable.
-- The node uses the service role, which bypasses row level security.
create policy org_profile_node_only_insert on public.nostr_publications
  as restrictive for insert to anon, authenticated with check (source_type <> 'org_profile');
create policy org_profile_node_only_update on public.nostr_publications
  as restrictive for update to anon, authenticated using (source_type <> 'org_profile') with check (source_type <> 'org_profile');
create policy org_profile_node_only_delete on public.nostr_publications
  as restrictive for delete to anon, authenticated using (source_type <> 'org_profile');
