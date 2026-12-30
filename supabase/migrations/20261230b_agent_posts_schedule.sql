-- Every minute, but only when something is waiting. Apply after deploying publish-agent-posts.
do $do$
begin
  if exists (select 1 from cron.job where jobname = 'publish-agent-posts') then
    perform cron.unschedule('publish-agent-posts');
  end if;
  perform cron.schedule('publish-agent-posts', '* * * * *', $job$
    select net.http_post(
      url := 'https://wwbeqhkslxdxhktqzqti.supabase.co/functions/v1/publish-agent-posts',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'edge_send_notification_key')),
      body := '{}'::jsonb,
      timeout_milliseconds := 50000
    ) where exists (select 1 from public.agent_post_outbox where status = 'pending');
  $job$);
end $do$;
