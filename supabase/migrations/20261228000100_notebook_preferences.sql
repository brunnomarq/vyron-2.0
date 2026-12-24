begin;

create table vyron_private.notebook_before_unification as
select to_jsonb(e) as record from public.personal_entries e;
revoke all on vyron_private.notebook_before_unification from public, anon, authenticated;
alter table vyron_private.notebook_before_unification enable row level security;

alter table public.personal_entries
  add column tags text[] not null default array[]::text[],
  add column favorite boolean not null default false,
  add constraint vyron_entry_tags_limit check (cardinality(tags) <= 12 and length(array_to_string(tags, '')) <= 480);

create or replace function public.vyron_manage_record_trash(target uuid, category text, restore_item boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  owner uuid:=auth.uid();
  archived public.vyron_record_trash%rowtype;
begin
  select * into archived from public.vyron_record_trash where user_id=owner and kind=category and id=target for update;
  if not found then return false; end if;
  if restore_item then
    if category='task' then
      update public.vyron_tasks t set
        title=r.title,description=r.description,category=r.category,due=r.due,priority=r.priority,
        created_at_ms=r.created_at_ms,completed_at_ms=r.completed_at_ms,kanban_column=r.kanban_column,deleted=false
      from jsonb_populate_record(null::public.vyron_tasks,archived.snapshot) r
      where t.user_id=owner and t.id=target and t.deleted;
      if not found then return false; end if;
    else
      insert into public.personal_entries(user_id,id,kind,title,body,entry_date,reflection,created_at,tags,favorite)
        select owner,id,kind,title,body,entry_date,reflection,created_at,coalesce(tags,array[]::text[]),coalesce(favorite,false)
          from jsonb_populate_record(null::public.personal_entries,archived.snapshot)
        on conflict (id) do nothing;
      if not found then return false; end if;
    end if;
    insert into public.file_attachments(user_id,file_id,target_id,kind)
    select owner,f.id,target,category from public.user_files f
      where f.user_id=owner and f.state='ready' and (archived.snapshot->'files') ? f.id::text
    on conflict do nothing;
  end if;
  delete from public.vyron_record_trash where user_id=owner and id=target and kind=category;
  return true;
end;
$$;

create or replace function public.vyron_restore_workspace(backup uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  owner uuid := auth.uid();
  copy jsonb;
  task_count integer;
  entry_count integer;
  item_count integer;
begin
  if owner is null then raise exception 'Sessão inválida'; end if;
  select snapshot into copy from public.vyron_workspace_backups where user_id=owner and id=backup;
  if not found then raise exception 'Backup indisponível'; end if;
  insert into public.vyron_tasks(user_id,id,title,description,category,due,priority,created_at_ms,completed_at_ms,kanban_column)
    select owner,id,title,description,category,due,priority,created_at_ms,completed_at_ms,kanban_column
      from jsonb_populate_recordset(null::public.vyron_tasks,copy->'tasks')
    on conflict (user_id,id) do nothing;
  get diagnostics task_count = row_count;
  insert into public.personal_entries(user_id,id,kind,title,body,entry_date,reflection,created_at,tags,favorite)
    select owner,id,kind,title,body,entry_date,reflection,created_at,coalesce(tags,array[]::text[]),coalesce(favorite,false)
      from jsonb_populate_recordset(null::public.personal_entries,copy->'entries')
    on conflict (id) do nothing;
  get diagnostics entry_count = row_count;
  insert into public.vyron_personal_items(user_id,id,kind,title,category,due,detail,created_at)
    select owner,id,kind,title,category,due,detail,created_at
      from jsonb_populate_recordset(null::public.vyron_personal_items,copy->'planning')
    on conflict (user_id,id) do nothing;
  get diagnostics item_count = row_count;
  return jsonb_build_object('tasks',task_count,'entries',entry_count,'planning',item_count);
end;
$$;

commit;
