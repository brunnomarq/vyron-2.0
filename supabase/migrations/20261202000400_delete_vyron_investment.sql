begin;

create function public.vyron_delete_investment(target_id uuid) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
begin
  perform 1 from public.investments
    where id = target_id and user_id = owner_id for update;
  if not found then return false; end if;

  delete from public.investment_transactions where user_id = owner_id and investment_id = target_id;
  delete from public.investment_performance where user_id = owner_id and investment_id = target_id;
  delete from public.investments where id = target_id and user_id = owner_id;
  return found;
end $$;

revoke all on function public.vyron_delete_investment(uuid) from public, anon;
grant execute on function public.vyron_delete_investment(uuid) to authenticated;

commit;
