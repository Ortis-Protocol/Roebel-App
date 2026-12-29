-- The invitation card in the app only needs to know whether ONE invitation it already holds the id of
-- is still open. This returns that single word, so the app no longer reads invite_tokens directly and
-- the table's anon read policy ("invite_tokens_select") can be dropped once the app update is out.
-- Additive: nothing that works today changes.
create or replace function public.get_invite_status(p_invite_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when i.status = 'pending' and i.expires_at < now() then 'expired' else i.status end
  from public.invite_tokens i
  where i.id = p_invite_id;
$$;

revoke all on function public.get_invite_status(uuid) from public;
grant execute on function public.get_invite_status(uuid) to anon, authenticated, service_role;
