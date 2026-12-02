begin;

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'vyron_push_cron') then
    raise exception 'Configure o segredo vyron_push_cron no Vault antes de ativar os lembretes.';
  end if;
end $$;

select cron.schedule(
  'vyron-mobile-reminders',
  '*/5 * * * *',
  $schedule$
    select net.http_post(
      url := 'https://orkzujchsfroikzithrc.supabase.co/functions/v1/vyron-push',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'X-Vyron-Cron-Secret', (select decrypted_secret from vault.decrypted_secrets where name = 'vyron_push_cron')
      ),
      body := '{"action":"dispatch"}'::jsonb,
      timeout_milliseconds := 45000
    );
  $schedule$
);

commit;
