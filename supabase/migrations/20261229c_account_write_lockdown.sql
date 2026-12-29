-- Account write lockdown (applied 2026-12-29). Closes SECURITY_FINDINGS_2026-07-28 §1 and §2: until now
-- anyone with the app's anon key could insert themselves into account_owners, rename or delete any
-- account, or forge an admin invite. Every write now goes through the org-membership function, the web
-- API (service role) or a security definer function. Reads are unchanged.
--
-- Replaces 20260802_account_membership_lockdown.sql, which was never applied. Difference: invite_tokens
-- stays readable, because the app's InviteNotificationCard and the fallbacks in lib/supabase-invites.ts
-- still read it. Close that read once they use get_invite_by_token.
--
-- Checked before applying: the app has made no direct writes since beec7214 (2026-07-31, before 3.9.0), and
-- the API logs of 2026-12-22 to 29 show writes to these tables from servers only.
--
-- Undo: recreate the dropped policy, e.g.
--   create policy "accounts_insert" on public.accounts for insert with check (true);
drop policy if exists "accounts_insert" on public.accounts;
drop policy if exists "accounts_update" on public.accounts;
drop policy if exists "accounts_delete" on public.accounts;
drop policy if exists "account_owners_insert" on public.account_owners;
drop policy if exists "account_owners_delete" on public.account_owners;
drop policy if exists "invite_tokens_insert" on public.invite_tokens;
drop policy if exists "invite_tokens_update" on public.invite_tokens;
