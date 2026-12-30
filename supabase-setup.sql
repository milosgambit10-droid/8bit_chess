-- 8bit Chess backend: schema matches the Supabase project already connected.
-- Dashboard > Authentication > Sign In / Providers: enable Anonymous Sign-Ins.

create table if not exists public.app_documents (
  path text primary key,
  data jsonb not null default '{}'::jsonb,
  owner_uid uuid not null default auth.uid() references auth.users(id) on delete cascade,
  guest_uid uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.app_documents enable row level security;
grant select, insert, update, delete on public.app_documents to authenticated;

drop policy if exists "read shared 8bit documents" on public.app_documents;
create policy "read shared 8bit documents" on public.app_documents for select to authenticated using (
  path like 'matches/%' or path like 'names/%' or path like 'clubs/%'
  or path = 'data/users/' || auth.uid()::text || '/accounts'
);
drop policy if exists "insert 8bit documents" on public.app_documents;
create policy "insert 8bit documents" on public.app_documents for insert to authenticated with check (
  owner_uid = auth.uid() and (path like 'matches/%' or path like 'names/%' or path like 'clubs/%'
  or path = 'data/users/' || auth.uid()::text || '/accounts')
);
drop policy if exists "update 8bit documents" on public.app_documents;
create policy "update 8bit documents" on public.app_documents for update to authenticated
using (owner_uid = auth.uid() or guest_uid = auth.uid() or (path like 'matches/%' and guest_uid is null)
  or path like 'names/%' or path like 'clubs/%' or path = 'data/users/' || auth.uid()::text || '/accounts')
with check (owner_uid = auth.uid() or guest_uid = auth.uid() or (path like 'matches/%' and guest_uid = auth.uid())
  or path like 'names/%' or path like 'clubs/%' or path = 'data/users/' || auth.uid()::text || '/accounts');
drop policy if exists "delete own 8bit documents" on public.app_documents;
create policy "delete own 8bit documents" on public.app_documents for delete to authenticated using (
  owner_uid = auth.uid() or (path like 'clubs/%' and auth.uid() is not null)
  or (path like 'names/%' and auth.uid() is not null)
  or (path like 'matches/%' and (owner_uid = auth.uid() or guest_uid = auth.uid()))
);

create or replace function public.claim_8bit_guest_uid()
returns trigger language plpgsql security invoker set search_path = public as $$
begin
  if new.path like 'matches/%' and old.guest_uid is null
     and old.data->'guest' is null and new.data->'guest' is not null
     and old.owner_uid <> auth.uid() then
    new.guest_uid := auth.uid();
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists app_documents_claim_guest on public.app_documents;
create trigger app_documents_claim_guest before update on public.app_documents
for each row execute function public.claim_8bit_guest_uid();

create table if not exists public.app_locks (path text primary key, holder text not null, expires_at timestamptz not null);
alter table public.app_locks enable row level security;
grant select, insert, update, delete on public.app_locks to authenticated;
drop policy if exists "authenticated lock access" on public.app_locks;
create policy "authenticated lock access" on public.app_locks for all to authenticated using (true) with check (true);
create or replace function public.acquire_8bit_lock(p_path text, p_holder text, p_ttl_ms integer)
returns boolean language plpgsql security invoker set search_path = public as $$
declare affected integer := 0;
begin
  insert into public.app_locks(path,holder,expires_at) values (p_path,p_holder,now()+make_interval(secs => greatest(1,p_ttl_ms)::double precision/1000))
  on conflict(path) do update set holder=excluded.holder, expires_at=excluded.expires_at
  where public.app_locks.expires_at < now() or public.app_locks.holder=excluded.holder;
  get diagnostics affected = row_count;
  return affected > 0;
end; $$;
grant execute on function public.acquire_8bit_lock(text,text,integer) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit)
values ('club-files','club-files',true,31457280)
on conflict(id) do update set public=true,file_size_limit=31457280;
drop policy if exists "8bit authenticated uploads" on storage.objects;
create policy "8bit authenticated uploads" on storage.objects for insert to authenticated with check(bucket_id='club-files');
drop policy if exists "8bit public reads" on storage.objects;
create policy "8bit public reads" on storage.objects for select to public using(bucket_id='club-files');
drop policy if exists "8bit authenticated deletes" on storage.objects;
create policy "8bit authenticated deletes" on storage.objects for delete to authenticated using(bucket_id='club-files');

do $$ begin alter publication supabase_realtime add table public.app_documents; exception when duplicate_object then null; when undefined_object then null; end $$;
