begin;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists vyron_private;
revoke all on schema vyron_private from public, anon, authenticated;

create table vyron_private.finance_pin (
  user_id uuid primary key references auth.users(id) on delete cascade,
  verifier text not null,
  timeout_minutes integer not null check (timeout_minutes in (5,15,30,60)),
  failures integer not null default 0,
  blocked_until timestamptz
);
create table vyron_private.finance_access (
  user_id uuid not null references vyron_private.finance_pin(user_id) on delete cascade,
  session_id text not null,
  expires_at timestamptz not null,
  primary key (user_id, session_id)
);
alter table vyron_private.finance_pin enable row level security;
alter table vyron_private.finance_access enable row level security;

create function public.vyron_finance_accessible()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    not exists (select 1 from vyron_private.finance_pin where user_id = auth.uid())
    or exists (select 1 from vyron_private.finance_access a where a.user_id = auth.uid()
      and a.session_id = auth.jwt()->>'session_id' and a.expires_at > now())
  );
$$;

create function public.vyron_finance_pin_status()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'configured', exists (select 1 from vyron_private.finance_pin where user_id = auth.uid()),
    'expires_at', (select expires_at from vyron_private.finance_access a where a.user_id = auth.uid()
      and a.session_id = auth.jwt()->>'session_id' and a.expires_at > now()),
    'timeout_minutes', coalesce((select timeout_minutes from vyron_private.finance_pin where user_id=auth.uid()), 15)
  );
$$;

create function public.vyron_finance_pin_submit(prior_pin text, new_pin text, minutes integer default 15)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := auth.uid();
  session_key text := auth.jwt()->>'session_id';
  config vyron_private.finance_pin%rowtype;
  expiration timestamptz;
begin
  if owner is null or session_key is null then raise exception 'Sessão inválida'; end if;
  if new_pin is not null and (new_pin !~ '^[0-9]{4}$' or minutes not in (5,15,30,60) or minutes is null) then
    return jsonb_build_object('state','invalid');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner::text, 0));
  select * into config from vyron_private.finance_pin where user_id=owner for update;
  if found then
    if config.blocked_until > now() then return jsonb_build_object('state','blocked','retry_at',config.blocked_until); end if;
    if prior_pin is null or prior_pin !~ '^[0-9]{4}$' or extensions.crypt(prior_pin, config.verifier) <> config.verifier then
      config.failures := case when config.blocked_until is not null then 1 else config.failures+1 end;
      update vyron_private.finance_pin set failures=config.failures,
        blocked_until=case when config.failures>=5 then now()+interval '15 minutes' end where user_id=owner;
      return jsonb_build_object('state',case when config.failures>=5 then 'blocked' else 'incorrect' end);
    end if;
  elsif new_pin is null then
    return jsonb_build_object('state','setup');
  end if;
  if new_pin is not null then
    insert into vyron_private.finance_pin(user_id,verifier,timeout_minutes)
      values(owner,extensions.crypt(new_pin,extensions.gen_salt('bf',11)),minutes)
      on conflict(user_id) do update set verifier=excluded.verifier,timeout_minutes=excluded.timeout_minutes,failures=0,blocked_until=null;
    delete from vyron_private.finance_access where user_id=owner;
  else
    minutes := config.timeout_minutes;
    update vyron_private.finance_pin set failures=0,blocked_until=null where user_id=owner;
  end if;
  expiration := now()+make_interval(mins=>minutes);
  delete from vyron_private.finance_access where user_id=owner and expires_at<=now();
  insert into vyron_private.finance_access(user_id,session_id,expires_at) values(owner,session_key,expiration)
    on conflict(user_id,session_id) do update set expires_at=excluded.expires_at;
  return jsonb_build_object('state','open','expires_at',expiration);
end;
$$;

create function public.vyron_finance_pin_lock()
returns void language sql security definer set search_path = '' as $$
  delete from vyron_private.finance_access
  where user_id = auth.uid() and session_id = auth.jwt()->>'session_id';
$$;

revoke all on function public.vyron_finance_accessible(), public.vyron_finance_pin_status(),
  public.vyron_finance_pin_submit(text,text,integer), public.vyron_finance_pin_lock() from public, anon, authenticated;
grant execute on function public.vyron_finance_accessible(), public.vyron_finance_pin_status(),
  public.vyron_finance_pin_submit(text,text,integer), public.vyron_finance_pin_lock() to authenticated;

create table public.vyron_finance_plans (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  kind text not null check (kind in ('subscription','card','purchase','asset','debt','goal','recurring')),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  cents bigint not null check(cents between 0 and 9999999999999),
  due date,
  detail jsonb not null default '{}' check (jsonb_typeof(detail)='object' and octet_length(detail::text)<=24000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id,id)
);
alter table public.vyron_finance_plans enable row level security;
revoke all on public.vyron_finance_plans from public, anon, authenticated;
grant select, delete, insert(id,kind,title,cents,due,detail), update(title,cents,due,detail) on public.vyron_finance_plans to authenticated;
create policy vyron_finance_plans_owner on public.vyron_finance_plans for all to authenticated
  using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
create trigger vyron_touch_finance_plan before update on public.vyron_finance_plans
for each row execute function public.vyron_touch_personal_item();

do $$
declare target text;
begin
  foreach target in array array['financial_accounts','financial_transactions','financial_transfers','investments',
    'investment_transactions','investment_performance','vyron_finance_plans'] loop
    execute format('create policy vyron_pin_required on public.%I as restrictive for all to authenticated
      using ((select public.vyron_finance_accessible())) with check ((select public.vyron_finance_accessible()))', target);
  end loop;
end;
$$;

create policy vyron_pin_for_financial_links on public.file_attachments as restrictive for all to authenticated
  using (kind not in ('finance','transfer','investment') or (select public.vyron_finance_accessible()))
  with check (kind not in ('finance','transfer','investment') or (select public.vyron_finance_accessible()));

create policy vyron_pin_for_financial_activity on public.vyron_activity as restrictive for select to authenticated
  using (item_kind <> 'finance' or (select public.vyron_finance_accessible()));

create function public.vyron_log_finance_activity()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then return null; end if;
  insert into public.vyron_activity(user_id,item_kind,item_id,action)
    values(auth.uid(),'finance',case when tg_op='DELETE' then old.id else new.id end,
      case tg_op when 'INSERT' then 'create' when 'DELETE' then 'remove' else 'edit' end);
  return null;
end;
$$;
revoke all on function public.vyron_log_finance_activity() from public, anon, authenticated;
do $$
declare target text;
begin
  foreach target in array array['financial_accounts','financial_transactions','financial_transfers','investments',
    'investment_transactions','investment_performance','vyron_finance_plans'] loop
    execute format('create trigger vyron_finance_activity after insert or update or delete on public.%I
      for each row execute function public.vyron_log_finance_activity()', target);
  end loop;
end;
$$;

commit;
