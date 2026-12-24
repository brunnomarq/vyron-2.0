begin;

-- Preserve financial records before changing access. PIN credentials and leases are excluded.
create table vyron_private.finance_before_pin_removal (
  source text not null,
  record jsonb not null
);
revoke all on vyron_private.finance_before_pin_removal from public, anon, authenticated;
alter table vyron_private.finance_before_pin_removal enable row level security;

do $$
declare target text;
begin
  foreach target in array array['financial_accounts','financial_transactions','financial_transfers','investments',
    'investment_transactions','investment_performance','vyron_finance_plans'] loop
    execute format('insert into vyron_private.finance_before_pin_removal select %L, to_jsonb(t) from public.%I t',target,target);
    execute format('drop policy vyron_pin_required on public.%I',target);
  end loop;
end;
$$;

insert into vyron_private.finance_before_pin_removal
select 'file_attachments',to_jsonb(a) from public.file_attachments a
where a.kind in ('finance','transfer','investment');

drop policy vyron_pin_for_financial_links on public.file_attachments;
drop policy vyron_pin_for_financial_activity on public.vyron_activity;
drop function public.vyron_finance_pin_submit(text,text,integer);
drop function public.vyron_finance_pin_status();
drop function public.vyron_finance_pin_lock();
drop function public.vyron_finance_accessible();
drop table vyron_private.finance_access;
drop table vyron_private.finance_pin;

commit;
