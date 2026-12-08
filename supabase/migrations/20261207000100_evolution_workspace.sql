begin;

create schema if not exists vyron_private;
revoke all on schema vyron_private from public, anon, authenticated;
create table vyron_private.evolution_before_20261207 as
  select 'tasks'::text as source, to_jsonb(t) as record from public.vyron_tasks t
  union all select 'entries',to_jsonb(p) from public.personal_entries p
  union all select 'file_metadata',to_jsonb(f) from public.user_files f
  union all select 'preferences',to_jsonb(v) from public.vyron_preferences v;
revoke all on vyron_private.evolution_before_20261207 from public, anon, authenticated;
alter table vyron_private.evolution_before_20261207 enable row level security;

alter table public.vyron_tasks add column kanban_column text check (kanban_column = 'doing' or kanban_column ~ '^[0-9a-f-]{36}$');
grant update (kanban_column) on public.vyron_tasks to authenticated;

alter table public.personal_entries add column reflection text not null default ''
  check (char_length(reflection) <= 8000);
alter table public.user_files add column folder text not null default ''
  check (char_length(folder) <= 100);
alter table public.user_files add column discarded_at timestamptz;
grant update (folder,discarded_at) on public.user_files to authenticated;

alter table public.vyron_preferences drop constraint vyron_preferences_check;
alter table public.vyron_preferences add constraint vyron_preferences_check
  check ((key='name' and length(value)<=48)
    or (key='theme' and value in ('light','dark','system'))
    or (key='dashboard' and value ~ '^[01]{4}$'));

create table public.vyron_personal_items (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  kind text not null check (kind in (
    'column', 'event', 'goal', 'quick_note', 'routine', 'timer', 'vision',
    'course', 'flashcard', 'book', 'track', 'knowledge'
  )),
  title text not null check (char_length(btrim(title)) between 1 and 150),
  category text not null default '' check (char_length(category) <= 80),
  due date,
  detail jsonb not null default '{}' check (jsonb_typeof(detail) = 'object' and octet_length(detail::text) <= 48000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (user_id, id)
);
create index vyron_personal_items_by_kind on public.vyron_personal_items(user_id, kind, deleted_at, id);
alter table public.vyron_personal_items enable row level security;
revoke all on public.vyron_personal_items from public, anon, authenticated;
grant select, delete, insert (id, kind, title, category, due, detail),
  update (title, category, due, detail, deleted_at)
  on public.vyron_personal_items to authenticated;
create policy vyron_items_read on public.vyron_personal_items for select to authenticated
  using (user_id = (select auth.uid()));
create policy vyron_items_create on public.vyron_personal_items for insert to authenticated
  with check (user_id = (select auth.uid()) and deleted_at is null);
create policy vyron_items_edit on public.vyron_personal_items for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy vyron_items_purge on public.vyron_personal_items for delete to authenticated
  using (user_id = (select auth.uid()) and deleted_at is not null);

create function public.vyron_touch_personal_item()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger vyron_touch_personal_item before update on public.vyron_personal_items
for each row execute function public.vyron_touch_personal_item();

create table public.vyron_activity (
  user_id uuid not null references auth.users(id) on delete cascade,
  id bigint generated always as identity primary key,
  item_kind text not null,
  item_id uuid not null,
  action text not null check (action in ('create','edit','remove','restore','complete','reopen','purge')),
  happened_at timestamptz not null default now()
);
create index vyron_activity_by_owner on public.vyron_activity(user_id, happened_at desc);
alter table public.vyron_activity enable row level security;
revoke all on public.vyron_activity from public, anon, authenticated;
grant select on public.vyron_activity to authenticated;
create policy vyron_activity_owner on public.vyron_activity for select to authenticated
  using (user_id = (select auth.uid()));

create function public.vyron_log_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  item_kind text;
  change text;
begin
  if auth.uid() is null then return null; end if;
  if tg_table_name = 'vyron_tasks' then
    item_kind := 'task';
    if tg_op = 'UPDATE' then
      change := case when new.deleted and not old.deleted then 'remove'
        when old.deleted and not new.deleted then 'restore'
        when new.completed_at_ms is not null and old.completed_at_ms is null then 'complete'
        when new.completed_at_ms is null and old.completed_at_ms is not null then 'reopen' else 'edit' end;
    end if;
  else
    item_kind := case when tg_op = 'DELETE' then old.kind else new.kind end;
    if tg_op = 'UPDATE' then
      change := case when new.deleted_at is not null and old.deleted_at is null then 'remove'
        when new.deleted_at is null and old.deleted_at is not null then 'restore' else 'edit' end;
    end if;
  end if;
  change := coalesce(change, case tg_op when 'INSERT' then 'create' when 'DELETE' then 'purge' else 'edit' end);
  insert into public.vyron_activity(user_id, item_kind, item_id, action)
  values (auth.uid(), item_kind, case when tg_op = 'DELETE' then old.id else new.id end, change);
  return null;
end;
$$;
revoke all on function public.vyron_log_activity() from public, anon, authenticated;
create trigger vyron_activity_items after insert or update or delete on public.vyron_personal_items
for each row execute function public.vyron_log_activity();
create trigger vyron_activity_tasks after insert or update on public.vyron_tasks
for each row execute function public.vyron_log_activity();

create table public.vyron_record_trash (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  kind text not null,
  title text not null,
  deleted_at timestamptz not null default now(),
  snapshot jsonb not null,
  primary key(user_id,kind,id)
);
alter table public.vyron_record_trash enable row level security;
revoke all on public.vyron_record_trash from public,anon,authenticated;
grant select on public.vyron_record_trash to authenticated;
create policy vyron_record_trash_owner on public.vyron_record_trash for select to authenticated using(user_id=(select auth.uid()));

create function public.vyron_archive_record()
returns trigger language plpgsql security definer set search_path='' as $$
declare category text;
begin
  if auth.uid() = old.user_id then
    category := case when tg_table_name='vyron_tasks' then 'task' else to_jsonb(old)->>'kind' end;
    insert into public.vyron_record_trash(user_id,id,kind,title,snapshot)
    values(old.user_id,old.id,category,old.title,to_jsonb(old)||jsonb_build_object('files',(
      select coalesce(jsonb_agg(link.file_id),'[]'::jsonb)
      from public.file_attachments link where link.user_id=old.user_id and link.target_id=old.id and link.kind=category
    )))
    on conflict (user_id,kind,id) do update set title=excluded.title,deleted_at=now(),snapshot=excluded.snapshot;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.vyron_archive_record() from public,anon,authenticated;
create trigger vyron_archive_task before update on public.vyron_tasks for each row
  when (new.deleted and not old.deleted) execute function public.vyron_archive_record();
create trigger vyron_archive_entry before delete on public.personal_entries for each row execute function public.vyron_archive_record();

create function public.vyron_manage_record_trash(target uuid, category text, restore_item boolean)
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
      insert into public.personal_entries(user_id,id,kind,title,body,entry_date,reflection,created_at)
        select owner,id,kind,title,body,entry_date,reflection,created_at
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
revoke all on function public.vyron_manage_record_trash(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.vyron_manage_record_trash(uuid,text,boolean) to authenticated;

create table public.vyron_workspace_backups (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  backup_day date not null,
  created_at timestamptz not null default now(),
  snapshot jsonb not null,
  primary key (user_id,id),
  unique (user_id,backup_day)
);
alter table public.vyron_workspace_backups enable row level security;
revoke all on public.vyron_workspace_backups from public, anon, authenticated;
grant select on public.vyron_workspace_backups to authenticated;
create policy vyron_backup_owner on public.vyron_workspace_backups for select to authenticated
  using (user_id=(select auth.uid()));

create function public.vyron_backup_workspace()
returns timestamptz language plpgsql security definer set search_path='' as $$
declare
  owner uuid := auth.uid();
  day date := timezone('UTC', now())::date;
  saved timestamptz;
begin
  if owner is null then raise exception 'Sessão inválida'; end if;
  select created_at into saved from public.vyron_workspace_backups
    where user_id=owner and backup_day=day;
  if found then return saved; end if;
  insert into public.vyron_workspace_backups(user_id,backup_day,snapshot)
    select owner, day, jsonb_build_object(
      'tasks', coalesce((select jsonb_agg(to_jsonb(t)-'user_id') from public.vyron_tasks t where user_id=owner and not deleted),'[]'::jsonb),
      'entries', coalesce((select jsonb_agg(to_jsonb(p)-'user_id') from public.personal_entries p where user_id=owner),'[]'::jsonb),
      'planning', coalesce((select jsonb_agg(to_jsonb(i)-'user_id') from public.vyron_personal_items i where user_id=owner and deleted_at is null),'[]'::jsonb)
    ) on conflict (user_id,backup_day) do nothing;
  return (select created_at from public.vyron_workspace_backups where user_id=owner and backup_day=day);
end;
$$;

create function public.vyron_restore_workspace(backup uuid)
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
  insert into public.personal_entries(user_id,id,kind,title,body,entry_date,reflection,created_at)
    select owner,id,kind,title,body,entry_date,reflection,created_at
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
revoke all on function public.vyron_backup_workspace(),public.vyron_restore_workspace(uuid) from public,anon,authenticated;
grant execute on function public.vyron_backup_workspace(),public.vyron_restore_workspace(uuid) to authenticated;

commit;
