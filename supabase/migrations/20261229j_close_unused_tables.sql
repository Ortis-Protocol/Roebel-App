-- Tables no app or website code writes. The public key could still write them, and read the admin
-- password hash, phone numbers and verification codes.

-- Private: no reading, no writing with the public key.
revoke all on table public.admins, public.phone_verification_sessions, public.citizens_registration, public.points_card_audit
  from public, anon, authenticated;

-- No writing with the public key; reading stays as it was.
revoke insert, update, delete, truncate, references, trigger on table public.organizations, public.roebel_stamp_partners
  from public, anon, authenticated;

-- The audit row is written by a trigger that runs as whoever changes the points card. It must keep working without
-- table rights, but current_user would then always be the owner, so the request role is recorded instead.
create or replace function public.log_points_card_reset()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if (old.points_balance > 0 or old.total_earned > 0 or old.streak_days > 0)
     and new.points_balance = 0 and new.total_earned = 0
     and new.total_spent = 0 and new.streak_days = 0
  then
    insert into public.points_card_audit
      (wallet_address, old_balance, old_earned, old_spent, old_streak,
       new_balance, new_earned, new_spent, new_streak,
       triggered_by, application, query_text)
    values
      (old.wallet_address, old.points_balance, old.total_earned, old.total_spent, old.streak_days,
       new.points_balance, new.total_earned, new.total_spent, new.streak_days,
       coalesce(nullif(current_setting('role', true), 'none'), session_user), current_setting('application_name', true), current_query());
  end if;
  return new;
end;
$function$;

-- Old phone sign-up (last used October 2025, no caller left): it could attach any wallet to a phone number.
revoke execute on function public.initiate_phone_verification(text, text, text, text) from public, anon, authenticated;
revoke execute on function public.verify_phone_code(uuid, text) from public, anon, authenticated;
revoke execute on function public.link_wallet_to_phone(uuid, text) from public, anon, authenticated;
