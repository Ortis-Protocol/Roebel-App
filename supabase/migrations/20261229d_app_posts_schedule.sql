-- Switch on the import of posts from connected apps and run it every two minutes.
-- `places`: every town the Röbel node serves (Röbel, Wittstock, Neubrandenburg, Büchen,
-- Strausberg). Until the node manifest can name them (OSP-18 section 2), the list lives here.
insert into public.app_settings (key, value)
values ('app_posts_import',
        '{"enabled":true,"home":"13071124","places":["13071124","12068468","13071107","01053020","12064472"]}')
on conflict (key) do nothing;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'import-app-posts') then
    perform cron.unschedule('import-app-posts');
  end if;
  perform cron.schedule('import-app-posts', '*/2 * * * *', $job$
    select net.http_post(
      url := 'https://wwbeqhkslxdxhktqzqti.supabase.co/functions/v1/import-app-posts',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'edge_send_notification_key')),
      body := '{}'::jsonb,
      timeout_milliseconds := 60000
    );
  $job$);
end $$;
