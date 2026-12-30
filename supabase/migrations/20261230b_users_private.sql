-- Contact data moves out of `users` into a table only the server reads; `users` keeps the (now always empty) columns,
-- so `select *` in released apps goes on working. Needs the login service and buyer-card-interest that read users_private.

-- No sign-up or login may write between the copy and the trigger.
lock table public.users in share row exclusive mode;

create table public.users_private (
  wallet_address text primary key
    references public.users (wallet_address) on update cascade on delete cascade deferrable initially deferred,
  email text,
  phone_number text,
  location_lat numeric,
  location_lng numeric,
  updated_at timestamptz not null default now()
);
alter table public.users_private enable row level security;
revoke all on table public.users_private from public, anon, authenticated;
grant all on table public.users_private to service_role;

insert into public.users_private (wallet_address, email, phone_number, location_lat, location_lng)
select wallet_address, email, phone_number, location_verified_lat, location_verified_lng
from public.users
where coalesce(email, phone_number) is not null or location_verified_lat is not null or location_verified_lng is not null;

-- Released apps and server code still write these columns: the value is taken over here and the column stays empty.
-- Only the server may replace a stored value; a request with the app key can only fill an empty one.
create or replace function public.users_take_private_fields()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_server boolean := coalesce(nullif(current_setting('request.jwt.claims', true), '')::json ->> 'role', 'service_role') = 'service_role';
begin
  if num_nonnulls(new.email, new.phone_number, new.location_verified_lat, new.location_verified_lng) > 0 then
    insert into public.users_private as p (wallet_address, email, phone_number)
    values (new.wallet_address, nullif(btrim(new.email), ''), nullif(btrim(new.phone_number), ''))
    on conflict (wallet_address) do update set
      email = case when v_server then coalesce(excluded.email, p.email) else coalesce(p.email, excluded.email) end,
      phone_number = case when v_server then coalesce(excluded.phone_number, p.phone_number) else coalesce(p.phone_number, excluded.phone_number) end,
      updated_at = now();
    new.email := null;
    new.phone_number := null;
    -- Where someone stood when the check ran is not kept; location_verified_at says that it passed.
    new.location_verified_lat := null;
    new.location_verified_lng := null;
  end if;
  return new;
end $$;
revoke execute on function public.users_take_private_fields() from public, anon, authenticated;

-- Emptied before the trigger exists, and without touching updated_at.
alter table public.users disable trigger update_users_updated_at;
update public.users set email = null, phone_number = null, location_verified_lat = null, location_verified_lng = null
where num_nonnulls(email, phone_number, location_verified_lat, location_verified_lng) > 0;
alter table public.users enable trigger update_users_updated_at;

create trigger users_take_private_fields before insert or update on public.users
  for each row execute function public.users_take_private_fields();

-- The newsletter enrolment follows the email. Created after the copy above, so nobody is enrolled by it.
drop trigger if exists trg_newsletter_auto_enroll on public.users;
create trigger trg_newsletter_auto_enroll after insert or update of email on public.users_private
  for each row execute function public.newsletter_auto_enroll_user();
