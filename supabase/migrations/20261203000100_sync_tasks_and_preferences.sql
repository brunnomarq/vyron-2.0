begin;

create table public.vyron_tasks (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id uuid not null,
  title text not null,
  description text not null default '',
  category text not null default '',
  due date,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  created_at_ms bigint not null check (created_at_ms >= 0),
  completed_at_ms bigint check (completed_at_ms >= 0),
  deleted boolean not null default false,
  primary key (user_id, id),
  check (deleted or length(btrim(title)) > 0)
);

create table public.vyron_preferences (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  key text not null,
  value text not null,
  primary key (user_id, key),
  check ((key = 'name' and length(value) <= 48)
    or (key = 'theme' and value in ('light', 'dark', 'system')))
);

alter table public.vyron_tasks enable row level security;
alter table public.vyron_preferences enable row level security;

revoke all on public.vyron_tasks, public.vyron_preferences from public, anon, authenticated;
grant select, insert on public.vyron_tasks to authenticated;
grant update (title, description, category, due, priority, completed_at_ms, deleted)
  on public.vyron_tasks to authenticated;
grant select, insert, update on public.vyron_preferences to authenticated;

create policy vyron_tasks_read on public.vyron_tasks for select to authenticated
  using (user_id = (select auth.uid()));
create policy vyron_tasks_insert on public.vyron_tasks for insert to authenticated
  with check (user_id = (select auth.uid()) and not deleted);
create policy vyron_tasks_update on public.vyron_tasks for update to authenticated
  using (user_id = (select auth.uid()) and not deleted)
  with check (user_id = (select auth.uid()));

create policy vyron_preferences_owner on public.vyron_preferences for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Preserve only the identity of a deleted task so a device importing old data
-- later cannot bring it back. Keep attachment cleanup in the same transaction.
create function public.vyron_clear_deleted_task()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.file_attachments
    where user_id = new.user_id and kind = 'task' and target_id = new.id;
  new.title := '';
  new.description := '';
  new.category := '';
  new.due := null;
  new.priority := 'normal';
  new.created_at_ms := 0;
  new.completed_at_ms := null;
  return new;
end;
$$;

create trigger vyron_clear_deleted_task
before update on public.vyron_tasks
for each row when (new.deleted)
execute function public.vyron_clear_deleted_task();

commit;
