begin;
create table public.vyron_receivables (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  party text not null check (length(btrim(party)) between 1 and 160),
  description text not null check (length(btrim(description)) between 1 and 240),
  cents bigint not null check (cents between 1 and 999999999999),
  due_on date not null check (due_on between date '0001-01-01' and date '9999-12-31'),
  received_on date check (received_on between date '0001-01-01' and (now() at time zone 'America/Sao_Paulo')::date),
  notes text not null default '' check (length(notes)<=2000),
  primary key (user_id,id)
);
alter table public.vyron_receivables enable row level security;
revoke all on public.vyron_receivables from public, anon, authenticated;
grant select, delete, insert (id,party,description,cents,due_on,received_on,notes),
  update (party,description,cents,due_on,received_on,notes) on public.vyron_receivables to authenticated;
create policy receivable_owner on public.vyron_receivables for all to authenticated
  using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
commit;
