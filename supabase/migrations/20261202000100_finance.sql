begin;

create table public.financial_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  institution text not null check (char_length(btrim(institution)) between 1 and 100),
  kind text not null check (char_length(btrim(kind)) between 1 and 60),
  opening_date date not null,
  opening_cents bigint not null check (abs(opening_cents) <= 999999999999),
  unique (user_id, id)
);

create table public.financial_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  account_id uuid not null,
  kind text not null check (kind in ('income', 'expense')),
  status text not null check (status in ('settled', 'pending')),
  description text not null check (char_length(btrim(description)) between 1 and 160),
  category text not null check (char_length(btrim(category)) between 1 and 80),
  reason text not null check (char_length(btrim(reason)) between 1 and 250),
  method text not null check (char_length(btrim(method)) between 1 and 80),
  amount_cents bigint not null check (amount_cents between 1 and 999999999999),
  date date not null,
  notes text not null default '' check (char_length(notes) <= 1000),
  foreign key (user_id, account_id) references public.financial_accounts(user_id, id)
);

create table public.financial_transfers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  from_account_id uuid not null,
  to_account_id uuid not null,
  date date not null,
  amount_cents bigint not null check (amount_cents between 1 and 999999999999),
  reason text not null check (char_length(btrim(reason)) between 1 and 250),
  notes text not null default '' check (char_length(notes) <= 1000),
  check (from_account_id <> to_account_id),
  foreign key (user_id, from_account_id) references public.financial_accounts(user_id, id),
  foreign key (user_id, to_account_id) references public.financial_accounts(user_id, id)
);

create table public.investments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  institution text not null check (char_length(btrim(institution)) between 1 and 100),
  kind text not null check (char_length(btrim(kind)) between 1 and 80),
  initial_cents bigint not null check (initial_cents between 1 and 999999999999),
  start_date date not null,
  source_account_id uuid,
  rate numeric(9,4) check (rate between 0 and 10000),
  rate_type text not null check (rate_type in ('fixed', 'index', 'none')),
  benchmark text not null default '' check (char_length(benchmark) <= 80),
  liquidity text not null check (char_length(btrim(liquidity)) between 1 and 80),
  maturity_date date check (maturity_date >= start_date),
  notes text not null default '' check (char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  check (rate_type <> 'fixed' or rate is not null),
  check (rate_type <> 'index' or (rate is not null and char_length(btrim(benchmark)) > 0)),
  unique (user_id, id),
  foreign key (user_id, source_account_id) references public.financial_accounts(user_id, id)
);

create table public.investment_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  investment_id uuid not null,
  account_id uuid not null,
  kind text not null check (kind in ('deposit', 'withdrawal')),
  amount_cents bigint not null check (amount_cents between 1 and 999999999999),
  realized_cents bigint check (abs(realized_cents) <= 999999999999 and kind = 'withdrawal' and realized_cents <= amount_cents),
  date date not null,
  notes text not null default '' check (char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  foreign key (user_id, investment_id) references public.investments(user_id, id),
  foreign key (user_id, account_id) references public.financial_accounts(user_id, id)
);

create table public.investment_performance (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  investment_id uuid not null,
  date date not null,
  value_cents bigint not null check (value_cents between 0 and 999999999999),
  notes text not null default '' check (char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  unique (user_id, investment_id, date),
  foreign key (user_id, investment_id) references public.investments(user_id, id)
);

create index financial_transactions_account_idx on public.financial_transactions(user_id, account_id, date);
create index financial_transfers_from_idx on public.financial_transfers(user_id, from_account_id, date);
create index financial_transfers_to_idx on public.financial_transfers(user_id, to_account_id, date);
create index investments_source_idx on public.investments(user_id, source_account_id);
create index investment_transactions_investment_idx on public.investment_transactions(user_id, investment_id, date);
create index investment_transactions_account_idx on public.investment_transactions(user_id, account_id, date);

alter table public.financial_accounts enable row level security;
alter table public.financial_transactions enable row level security;
alter table public.financial_transfers enable row level security;
alter table public.investments enable row level security;
alter table public.investment_transactions enable row level security;
alter table public.investment_performance enable row level security;

revoke all on table
  public.financial_accounts,
  public.financial_transactions,
  public.financial_transfers,
  public.investments,
  public.investment_transactions,
  public.investment_performance
from public, anon, authenticated;

grant select, insert, update, delete on table
  public.financial_accounts,
  public.financial_transactions,
  public.financial_transfers,
  public.investments,
  public.investment_transactions,
  public.investment_performance
to authenticated;

create policy owner_access on public.financial_accounts
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy owner_access on public.financial_transactions
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy owner_access on public.financial_transfers
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy owner_access on public.investments
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy owner_access on public.investment_transactions
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy owner_access on public.investment_performance
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

commit;
