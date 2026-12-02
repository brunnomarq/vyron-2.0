begin;

create table public.vyron_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique check (length(endpoint) <= 2048 and endpoint ~ '^https://[^/?#]+/[^#]+$'),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth_key text not null check (auth_key ~ '^[A-Za-z0-9_-]{22}$'),
  reminder_time time not null,
  timezone text not null,
  last_sent_on date,
  retry_after timestamptz not null default '-infinity',
  last_test_at timestamptz
);
create index vyron_push_owner on public.vyron_push_subscriptions(user_id);

alter table public.vyron_push_subscriptions enable row level security;
revoke all on public.vyron_push_subscriptions from public, anon, authenticated;
grant select, delete on public.vyron_push_subscriptions to authenticated;
grant insert (endpoint, p256dh, auth_key, reminder_time, timezone) on public.vyron_push_subscriptions to authenticated;
grant update (endpoint, p256dh, auth_key, reminder_time, timezone) on public.vyron_push_subscriptions to authenticated;
grant select, update, delete on public.vyron_push_subscriptions to service_role;

create policy vyron_push_owner_access on public.vyron_push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create function public.vyron_push_validate_subscription() returns trigger
language plpgsql set search_path = '' as $$
declare
  host text := lower(split_part(split_part(new.endpoint, '/', 3), ':', 1));
begin
  if new.endpoint !~ '^https://[A-Za-z0-9.-]+(?::443)?/[^#]+$' or not (
    host in ('fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com','notify.windows.com')
      or host like '%.notify.windows.com' or host like '%.push.apple.com'
  ) then raise exception 'Serviço de notificações incompatível.'; end if;

  if not exists (select 1 from pg_catalog.pg_timezone_names tz where tz.name = new.timezone) then
    raise exception 'Fuso horário inválido.';
  end if;
  return new;
end $$;
create trigger vyron_push_validate before insert or update of endpoint, timezone on public.vyron_push_subscriptions
  for each row execute function public.vyron_push_validate_subscription();

create function public.vyron_push_claim_due()
returns table (id uuid, endpoint text, p256dh text, auth_key text, local_day date)
language sql security invoker set search_path = '' as $$
  with due as (
    select s.id, (now() at time zone s.timezone)::date local_day
    from public.vyron_push_subscriptions s
    where s.retry_after <= now()
      and (now() at time zone s.timezone)::time >= s.reminder_time
      and (s.last_sent_on is null or s.last_sent_on < (now() at time zone s.timezone)::date)
    order by s.retry_after, s.id
    limit 30
    for update skip locked
  )
  update public.vyron_push_subscriptions s
    set retry_after = now() + interval '15 minutes'
    from due where s.id = due.id
    returning s.id, s.endpoint, s.p256dh, s.auth_key, due.local_day
$$;

revoke all on function public.vyron_push_validate_subscription(), public.vyron_push_claim_due() from public, anon, authenticated;
grant execute on function public.vyron_push_claim_due() to service_role;

commit;
