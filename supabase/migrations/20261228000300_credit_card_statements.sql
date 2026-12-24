begin;

create table vyron_private.credit_cards_before_statements as
select to_jsonb(card) as record from public.vyron_finance_plans card where card.kind = 'card';
revoke all on vyron_private.credit_cards_before_statements from public, anon, authenticated;
alter table vyron_private.credit_cards_before_statements enable row level security;

create table public.vyron_card_purchases (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  card_id uuid not null,
  description text not null check (length(btrim(description)) between 1 and 160),
  category text not null default '' check (length(category) <= 80),
  purchased_on date not null,
  first_bill_month date not null check (extract(day from first_bill_month) = 1),
  cents bigint not null check (cents between 1 and 999999999999),
  installments smallint not null check (installments between 1 and 48 and installments <= cents),
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, card_id) references public.vyron_finance_plans(user_id, id)
);

create table public.vyron_card_bills (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  card_id uuid not null,
  bill_month date not null check (extract(day from bill_month) = 1),
  paid_on date not null default current_date,
  primary key (user_id, card_id, bill_month),
  foreign key (user_id, card_id) references public.vyron_finance_plans(user_id, id)
);

create index vyron_card_purchases_card on public.vyron_card_purchases(user_id, card_id, first_bill_month);
create trigger vyron_touch_card_purchase before update on public.vyron_card_purchases
for each row execute function public.vyron_touch_personal_item();

alter table public.vyron_card_purchases enable row level security;
alter table public.vyron_card_bills enable row level security;
revoke all on public.vyron_card_purchases, public.vyron_card_bills from public, anon, authenticated;
grant select, delete, insert (id, card_id, description, category, purchased_on, first_bill_month, cents, installments),
  update (description, category, purchased_on, first_bill_month, cents, installments)
  on public.vyron_card_purchases to authenticated;
grant select, delete, insert (card_id, bill_month, paid_on) on public.vyron_card_bills to authenticated;

create policy vyron_card_purchase_owner on public.vyron_card_purchases for all to authenticated
  using (user_id=(select auth.uid()))
  with check (user_id=(select auth.uid()) and exists(
    select 1 from public.vyron_finance_plans card
    where card.user_id=(select auth.uid()) and card.id=card_id and card.kind='card'
  ));
create policy vyron_card_bill_owner on public.vyron_card_bills for all to authenticated
  using (user_id=(select auth.uid()))
  with check (user_id=(select auth.uid()) and exists(
    select 1 from public.vyron_finance_plans card
    where card.user_id=(select auth.uid()) and card.id=card_id and card.kind='card'
  ));

create function public.vyron_guard_card_statement()
returns trigger language plpgsql set search_path = '' as $$
declare
  owner uuid := case when tg_op='DELETE' then old.user_id else new.user_id end;
  card uuid := case when tg_op='DELETE' then old.card_id else new.card_id end;
begin
  if tg_op='DELETE' and auth.uid() is null then return old; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner::text || card::text, 0));
  if tg_table_name='vyron_card_purchases' then
    if (tg_op<>'INSERT' and exists (
      select 1 from public.vyron_card_bills b where b.user_id=owner and b.card_id=card
      and b.bill_month >= old.first_bill_month
      and b.bill_month < old.first_bill_month + make_interval(months=>old.installments)
    )) or
    (tg_op<>'DELETE' and exists (
      select 1 from public.vyron_card_bills b where b.user_id=owner and b.card_id=card
      and b.bill_month >= new.first_bill_month
      and b.bill_month < new.first_bill_month + make_interval(months=>new.installments)
    )) then
      raise exception 'Esta compra inclui uma fatura marcada como paga. Reabra a fatura para alterar a compra.';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.vyron_guard_card_statement() from public, anon, authenticated;
create trigger vyron_guard_card_purchase before insert or update or delete on public.vyron_card_purchases
for each row execute function public.vyron_guard_card_statement();
create trigger vyron_guard_card_payment before insert or delete on public.vyron_card_bills
for each row execute function public.vyron_guard_card_statement();

notify pgrst, 'reload schema';
commit;
