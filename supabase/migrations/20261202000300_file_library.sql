begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vyron-files', 'vyron-files', false, 6291456, array[
  'application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'text/plain',
  'image/png', 'image/jpeg', 'image/webp'
])
on conflict (id) do nothing;

do $$
begin
  if not exists (select 1 from storage.buckets
    where id = 'vyron-files' and name = 'vyron-files' and not public
    and file_size_limit is not null and allowed_mime_types is not null) then
    raise exception 'O bucket existente precisa ser privado e restringir tamanhos e tipos.';
  end if;
end $$;

create table public.file_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now()
);
create unique index file_categories_owner_name on public.file_categories(user_id, lower(btrim(name)));

create table public.user_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  file_name text not null check (char_length(btrim(file_name)) between 1 and 240),
  original_name text not null check (char_length(btrim(original_name)) between 1 and 240),
  file_path text not null unique,
  file_type text not null,
  file_size bigint not null check (file_size > 0),
  extension text not null check (extension in ('pdf', 'docx', 'xlsx', 'pptx', 'txt', 'png', 'jpg', 'webp')),
  category text not null default 'Outros' check (char_length(btrim(category)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 1000),
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  state text not null default 'pending' check (state in ('pending', 'ready', 'deleting')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, content_hash),
  check (file_path = user_id::text || '/' || id::text || '.' || extension)
);
create index user_files_owner_recent on public.user_files(user_id, created_at desc);

create table public.personal_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('notes', 'study', 'journal')),
  title text not null check (char_length(btrim(title)) between 1 and 150),
  body text not null default '' check (char_length(body) <= 20000),
  entry_date date not null default current_date,
  created_at timestamptz not null default now(),
  unique (user_id, id, kind)
);
create index personal_entries_owner_kind on public.personal_entries(user_id, kind, entry_date desc);
create unique index financial_transactions_owner_id on public.financial_transactions(user_id, id);
create unique index financial_transfers_owner_id on public.financial_transfers(user_id, id);

create table public.file_attachments (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  file_id uuid not null,
  kind text not null check (kind in ('task', 'notes', 'study', 'journal', 'finance', 'transfer', 'investment')),
  target_id uuid not null,
  created_at timestamptz not null default now(),
  entry_id uuid generated always as (case when kind in ('notes', 'study', 'journal') then target_id end) stored,
  finance_id uuid generated always as (case when kind = 'finance' then target_id end) stored,
  transfer_id uuid generated always as (case when kind = 'transfer' then target_id end) stored,
  investment_id uuid generated always as (case when kind = 'investment' then target_id end) stored,
  primary key (user_id, file_id, kind, target_id),
  foreign key (user_id, file_id) references public.user_files(user_id, id) on delete cascade,
  foreign key (user_id, entry_id, kind) references public.personal_entries(user_id, id, kind) on delete cascade,
  foreign key (user_id, finance_id) references public.financial_transactions(user_id, id) on delete cascade,
  foreign key (user_id, transfer_id) references public.financial_transfers(user_id, id) on delete cascade,
  foreign key (user_id, investment_id) references public.investments(user_id, id) on delete cascade
);
create index file_attachments_target on public.file_attachments(user_id, kind, target_id);

alter table public.user_files enable row level security;
alter table public.file_categories enable row level security;
alter table public.personal_entries enable row level security;
alter table public.file_attachments enable row level security;

revoke all on table public.user_files, public.file_categories, public.personal_entries, public.file_attachments from public, anon, authenticated;
grant select on public.user_files to authenticated;
grant update (file_name, category, description) on public.user_files to authenticated;
grant select, insert, update, delete on public.file_categories, public.personal_entries to authenticated;
grant select, insert, delete on public.file_attachments to authenticated;

create policy files_read_owner on public.user_files for select to authenticated using (user_id = (select auth.uid()));
create policy files_edit_owner on public.user_files for update to authenticated
  using (user_id = (select auth.uid()) and state = 'ready') with check (user_id = (select auth.uid()) and state = 'ready');
create policy categories_owner on public.file_categories for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy entries_owner on public.personal_entries for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy attachment_owner on public.file_attachments for all to authenticated
  using (user_id = (select auth.uid())) with check (
    user_id = (select auth.uid()) and exists (
      select 1 from public.user_files f where f.id = file_id and f.user_id = (select auth.uid()) and f.state = 'ready'
    )
  );

create policy vyron_object_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'vyron-files' and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.user_files f where f.user_id = (select auth.uid()) and f.file_path = name and f.state = 'pending'
  )
);
create policy vyron_object_owner_read on storage.objects for select to authenticated using (
  bucket_id = 'vyron-files' and (storage.foldername(name))[1] = (select auth.uid())::text
);
create policy vyron_object_owner_remove on storage.objects for delete to authenticated using (
  bucket_id = 'vyron-files' and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.user_files f where f.user_id = (select auth.uid()) and f.file_path = name and f.state = 'deleting'
  )
);

create function public.vyron_file_limits() returns table (max_bytes bigint, mime_types text[])
language sql stable security definer set search_path = '' as $$
  select b.file_size_limit, b.allowed_mime_types from storage.buckets b where b.id = 'vyron-files' and not b.public
$$;

create function public.vyron_reserve_file(
  original text, ext text, bytes bigint, fingerprint text, file_category text
) returns public.user_files language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  entry_id uuid := gen_random_uuid();
  mime text;
  result public.user_files;
begin
  if owner_id is null then raise exception 'Entre no VYRON.'; end if;
  mime := case ext
    when 'pdf' then 'application/pdf'
    when 'docx' then 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    when 'xlsx' then 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    when 'pptx' then 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    when 'txt' then 'text/plain' when 'png' then 'image/png' when 'jpg' then 'image/jpeg' when 'webp' then 'image/webp'
  end;
  if mime is null or bytes <= 0 or not exists (
    select 1 from storage.buckets b where b.id = 'vyron-files' and not b.public
    and bytes <= b.file_size_limit and mime = any(b.allowed_mime_types)
  ) then raise exception 'Formato ou tamanho não permitido neste projeto.'; end if;
  insert into public.user_files (id, user_id, file_name, original_name, file_path, file_type, file_size, extension, category, content_hash)
  values (entry_id, owner_id, original, original, owner_id::text || '/' || entry_id::text || '.' || ext, mime, bytes, ext, file_category, fingerprint)
  on conflict (user_id, content_hash) do nothing returning * into result;
  if result.id is null then
    select * into result from public.user_files where user_id = owner_id and content_hash = fingerprint;
  end if;
  return result;
end $$;

create function public.vyron_finish_file(entry_id uuid) returns public.user_files
language plpgsql security definer set search_path = '' as $$
declare
  result public.user_files;
begin
  update public.user_files f set state = 'ready', updated_at = now()
  where f.id = entry_id and f.user_id = auth.uid() and f.state in ('pending', 'ready')
    and exists (
      select 1 from storage.objects o where o.bucket_id = 'vyron-files' and o.name = f.file_path
        and o.metadata->>'size' = f.file_size::text and o.metadata->>'mimetype' = f.file_type
    )
  returning * into result;
  if result.id is null then raise exception 'O armazenamento ainda não confirmou tamanho e formato do arquivo.'; end if;
  return result;
end $$;

create function public.vyron_begin_file_delete(entry_id uuid) returns text
language sql security definer set search_path = '' as $$
  update public.user_files f set state = 'deleting', updated_at = now()
  where f.id = entry_id and f.user_id = auth.uid() returning f.file_path
$$;

create function public.vyron_finish_file_delete(entry_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.user_files f join storage.objects o
    on o.name = f.file_path and o.bucket_id = 'vyron-files'
    where f.id = entry_id and f.user_id = auth.uid()) then
    raise exception 'O arquivo ainda está no armazenamento.';
  end if;
  delete from public.user_files where id = entry_id and user_id = auth.uid() and state = 'deleting';
end $$;

revoke all on function public.vyron_file_limits(), public.vyron_reserve_file(text, text, bigint, text, text),
  public.vyron_finish_file(uuid), public.vyron_begin_file_delete(uuid), public.vyron_finish_file_delete(uuid) from public, anon;
grant execute on function public.vyron_file_limits(), public.vyron_reserve_file(text, text, bigint, text, text),
  public.vyron_finish_file(uuid), public.vyron_begin_file_delete(uuid), public.vyron_finish_file_delete(uuid) to authenticated;

commit;
