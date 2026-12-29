-- invite_tokens: the public app key can no longer read (or do anything else with) the table. It listed every
-- invitation with its token, and whoever holds the token of an open link invitation can join the organisation.
--
-- App and web read through get_invite_by_token, get_invite_status and the org-membership function (service role).
-- App versions before 08c8016b show the buttons on answered invitations again; accepting is checked on the server.
--
-- Undo:
--   grant select on table public.invite_tokens to anon, authenticated;
--   create policy "invite_tokens_select" on public.invite_tokens for select using (true);
drop policy if exists "invite_tokens_select" on public.invite_tokens;
revoke all on table public.invite_tokens from public, anon, authenticated;
