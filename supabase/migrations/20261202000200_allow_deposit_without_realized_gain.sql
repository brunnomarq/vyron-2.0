begin;

alter table public.investment_transactions
  drop constraint investment_transactions_check,
  add constraint investment_transactions_realized_valid check (
    realized_cents is null or (
      kind = 'withdrawal'
      and realized_cents between -999999999999 and 999999999999
      and realized_cents <= amount_cents
    )
  );

commit;
