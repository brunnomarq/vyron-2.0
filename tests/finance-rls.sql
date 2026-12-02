-- Execute como postgres após aplicar a migração. Os registros são revertidos.
begin;

insert into auth.users (id, aud, role, email)
values ('7c1cc4f2-fbc2-4f9b-9000-000000000001', 'authenticated', 'authenticated', 'vyron-qa-1@example.invalid'),
       ('7c1cc4f2-fbc2-4f9b-9000-000000000002', 'authenticated', 'authenticated', 'vyron-qa-2@example.invalid');

set local role authenticated;
select set_config('request.jwt.claim.sub', '7c1cc4f2-fbc2-4f9b-9000-000000000001', true);

insert into public.financial_accounts (id, name, institution, kind, opening_date, opening_cents)
values ('7c1cc4f2-fbc2-4f9b-9001-000000000001', 'QA A', 'QA', 'Carteira', current_date, 20000),
       ('7c1cc4f2-fbc2-4f9b-9001-000000000002', 'QA B', 'QA', 'Carteira', current_date, 0);

insert into public.financial_transactions (id, account_id, kind, status, description, category, reason, method, amount_cents, date)
values ('7c1cc4f2-fbc2-4f9b-9002-000000000001', '7c1cc4f2-fbc2-4f9b-9001-000000000001', 'income', 'settled', 'QA entrada', 'Salário', 'Teste', 'Pix', 10000, current_date),
       ('7c1cc4f2-fbc2-4f9b-9002-000000000002', '7c1cc4f2-fbc2-4f9b-9001-000000000002', 'expense', 'pending', 'QA saída', 'Saúde', 'Teste', 'Pix', 3000, current_date)
on conflict (id) do update set amount_cents = excluded.amount_cents;

insert into public.financial_transfers (from_account_id, to_account_id, date, amount_cents, reason)
values ('7c1cc4f2-fbc2-4f9b-9001-000000000001', '7c1cc4f2-fbc2-4f9b-9001-000000000002', current_date, 4000, 'QA transferência');

insert into public.investments (id, name, institution, kind, initial_cents, start_date, source_account_id, rate, rate_type, liquidity)
values ('7c1cc4f2-fbc2-4f9b-9003-000000000001', 'QA CDB', 'QA', 'CDB', 4000, current_date, '7c1cc4f2-fbc2-4f9b-9001-000000000001', 10, 'fixed', 'Diária');

insert into public.investment_transactions (investment_id, account_id, kind, amount_cents, realized_cents, date)
values ('7c1cc4f2-fbc2-4f9b-9003-000000000001', '7c1cc4f2-fbc2-4f9b-9001-000000000001', 'deposit', 2000, null, current_date),
       ('7c1cc4f2-fbc2-4f9b-9003-000000000001', '7c1cc4f2-fbc2-4f9b-9001-000000000002', 'withdrawal', 1000, 100, current_date);

insert into public.investment_performance (investment_id, date, value_cents)
values ('7c1cc4f2-fbc2-4f9b-9003-000000000001', current_date, 5300);

do $$
begin
  if (select count(*) from public.financial_accounts) <> 2
    or (select count(*) from public.financial_transactions) <> 2
    or (select count(*) from public.financial_transfers) <> 1
    or (select count(*) from public.investments) <> 1
    or (select count(*) from public.investment_transactions) <> 2
    or (select value_cents from public.investment_performance) is distinct from 5300 then
    raise exception 'owner cannot read own records';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '7c1cc4f2-fbc2-4f9b-9000-000000000002', true);

do $$
begin
  if exists (select from public.financial_accounts)
    or exists (select from public.financial_transactions)
    or exists (select from public.financial_transfers)
    or exists (select from public.investments)
    or exists (select from public.investment_transactions)
    or exists (select from public.investment_performance) then
    raise exception 'RLS allowed reading another user';
  end if;
  update public.financial_accounts set name = 'blocked' where id = '7c1cc4f2-fbc2-4f9b-9001-000000000001';
  if found then raise exception 'RLS allowed updating another user'; end if;
  delete from public.financial_transactions where id = '7c1cc4f2-fbc2-4f9b-9002-000000000001';
  if found then raise exception 'RLS allowed deleting another user'; end if;
  begin
    insert into public.financial_transactions (account_id, kind, status, description, category, reason, method, amount_cents, date)
    values ('7c1cc4f2-fbc2-4f9b-9001-000000000001', 'income', 'settled', 'QA', 'QA', 'QA', 'Pix', 1, current_date);
    raise exception 'cross-account reference accepted';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into public.financial_accounts (user_id, name, institution, kind, opening_date, opening_cents)
    values ('7c1cc4f2-fbc2-4f9b-9000-000000000001', 'QA', 'QA', 'QA', current_date, 0);
    raise exception 'RLS accepted forged owner';
  exception when insufficient_privilege then null;
  end;
end $$;

set local role anon;
do $$
begin
  begin
    perform 1 from public.financial_accounts;
    raise exception 'anonymous access allowed';
  exception when insufficient_privilege then null;
  end;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '7c1cc4f2-fbc2-4f9b-9000-000000000002', true);
do $$
begin
  if public.vyron_delete_investment('7c1cc4f2-fbc2-4f9b-9003-000000000001') then
    raise exception 'another account removed the investment';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '7c1cc4f2-fbc2-4f9b-9000-000000000001', true);
do $$
begin
  if not public.vyron_delete_investment('7c1cc4f2-fbc2-4f9b-9003-000000000001') then
    raise exception 'owner could not remove the investment';
  end if;
  if exists (select from public.investments)
    or exists (select from public.investment_transactions)
    or exists (select from public.investment_performance)
    or (select count(*) from public.financial_accounts) <> 2
    or (select count(*) from public.financial_transfers) <> 1
    or (select count(*) from public.financial_transactions) <> 2 then
    raise exception 'removed records outside the investment or left records behind';
  end if;
end $$;

rollback;
select 'CRUD, vínculos e isolamento validados; registros de teste revertidos' as resultado;
