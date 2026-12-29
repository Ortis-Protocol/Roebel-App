-- Guest rules (20261229f) also for posts from connected apps: 3 per day in other towns, shown
-- with "aus <Ort>". The home town is a setting on the phone and an app's post does not carry
-- it, so it is read from the member's latest own post; without one it is Röbel, as in the app.
do $$
declare
  d text := pg_get_functiondef('public.import_app_post(text,text,text,text,text,text[],text,text,timestamptz)'::regprocedure);
  n text;
begin
  if position('author_place_ags' in d) > 0 then return; end if;
  n := replace(d, E'  v_reason text;\nbegin\n', E'  v_reason text;\n  v_home text;\nbegin\n');
  n := replace(n, E'  begin\n    insert into posts (', E'  -- Home town: only known from what the member''s own app sent with their latest post.\n  select coalesce(p.author_place_ags, p.place_ags) into v_home\n    from posts p\n   where lower(p.wallet_address) = lower(v_wallet)\n     and p.via_app is null and p.account_id is null and p.post_type = ''user''\n   order by p.created_at desc\n   limit 1;\n  v_home := coalesce(v_home, ''13071124'');\n\n  begin\n    insert into posts (');
  n := replace(n, 'post_type, place_ags, via_app, created_at)', 'post_type, place_ags, author_place_ags, via_app, created_at)');
  n := replace(n, E'''user'', p_place_ags,\n', E'''user'', p_place_ags, nullif(v_home, p_place_ags),\n');
  if position(E'  v_home text;\n' in n) = 0 or position('into v_home' in n) = 0
     or position('place_ags, author_place_ags, via_app' in n) = 0 or position('nullif(v_home, p_place_ags)' in n) = 0 then
    raise exception 'unexpected function body';
  end if;
  execute n;
end $$;
