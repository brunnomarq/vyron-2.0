begin;

insert into auth.users (id, aud, role, email) values
  ('97a2f439-ac5b-4bef-a000-000000000001','authenticated','authenticated','push-fixture-a@example.invalid'),
  ('97a2f439-ac5b-4bef-a000-000000000002','authenticated','authenticated','push-fixture-b@example.invalid');

set local role authenticated;
select set_config('request.jwt.claim.sub','97a2f439-ac5b-4bef-a000-000000000001',true);
insert into public.vyron_push_subscriptions (endpoint,p256dh,auth_key,reminder_time,timezone)
values ('https://fcm.googleapis.com/fcm/send/vyron-test-a',repeat('A',87),repeat('B',22),'00:00','UTC')
on conflict (endpoint) do update set reminder_time = excluded.reminder_time;

do $$
begin
  begin
    update public.vyron_push_subscriptions set last_sent_on = current_date;
    raise exception 'client updated a delivery control';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.vyron_push_subscriptions(endpoint,p256dh,auth_key,reminder_time,timezone)
      values ('https://fcm.googleapis.com.evil.invalid/test', repeat('A',87), repeat('B',22),'00:00','UTC');
    raise exception 'untrusted push endpoint accepted';
  exception when raise_exception then
    if sqlerrm <> 'Serviço de notificações incompatível.' then raise; end if;
  end;
end $$;

select set_config('request.jwt.claim.sub','97a2f439-ac5b-4bef-a000-000000000002',true);
do $$
begin
  if exists (select 1 from public.vyron_push_subscriptions) then raise exception 'subscription exposed to another user'; end if;
  begin
    perform 1 from public.vyron_push_claim_due();
    raise exception 'client claimed schedule deliveries';
  exception when insufficient_privilege then null;
  end;
end $$;

set local role service_role;
do $$
begin
  if not exists (select 1 from public.vyron_push_claim_due() where endpoint = 'https://fcm.googleapis.com/fcm/send/vyron-test-a') then
    raise exception 'scheduled test device was not claimed';
  end if;
  if exists (select 1 from public.vyron_push_claim_due() where endpoint = 'https://fcm.googleapis.com/fcm/send/vyron-test-a') then
    raise exception 'scheduled test device could be claimed twice';
  end if;
end $$;

rollback;
select 'Agendamento, isolamento e validação de destinatários conferidos' as resultado;
