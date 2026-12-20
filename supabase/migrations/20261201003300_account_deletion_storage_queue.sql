-- Auth deletion and durable cleanup requests are one transaction. Storage bytes
-- are removed later through the Storage API, never through storage.objects DML.
alter table public.media_deletion_queue
  drop constraint media_deletion_queue_owner_id_fkey,
  drop constraint media_deletion_queue_bucket_id_check,
  add constraint media_deletion_queue_bucket_id_check
    check (bucket_id in ('chat-media','avatars','jello-photos')),
  add column deletion_account_id uuid;

create index media_deletion_queue_account_pending_idx
  on public.media_deletion_queue(deletion_account_id, requested_at)
  where status = 'pending' and deletion_account_id is not null;

revoke execute on function public.delete_my_account(text) from public, anon, authenticated;

create function public.delete_account_and_queue_media(account_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from auth.users where id = account_id for update;
  if not found then raise exception 'Account unavailable'; end if;

  with candidates as (
    select 'jello-photos'::text as bucket_id, p.storage_path as path, p.owner_id
    from public.photos p join public.moments m on m.id = p.moment_id
    where account_id in (m.initiator_id, m.responder_id)
    union
    select 'chat-media', d.media_path, d.sender_id
    from public.direct_messages d
    where account_id in (d.sender_id, d.recipient_id) and d.media_path is not null
    union
    select o.bucket_id, o.name, account_id
    from storage.objects o
    where o.bucket_id in ('chat-media','avatars','jello-photos')
      and o.name like account_id::text || '/%'
    union
    select 'avatars', p.avatar_path, p.id
    from public.profiles p where p.id = account_id
      and p.avatar_path like account_id::text || '/%'
  )
  insert into public.media_deletion_queue(path,bucket_id,owner_id,byte_count,deletion_account_id)
  select distinct on (c.path) c.path,c.bucket_id,c.owner_id,coalesce((o.metadata->>'size')::bigint,0),account_id
  from candidates c join storage.objects o on o.bucket_id=c.bucket_id and o.name=c.path
  order by c.path,c.bucket_id
  on conflict(path) do update set deletion_account_id=excluded.deletion_account_id
  where public.media_deletion_queue.status='pending';

  delete from auth.users where id = account_id;
end $$;

revoke execute on function public.delete_account_and_queue_media(uuid) from public, anon, authenticated;
grant execute on function public.delete_account_and_queue_media(uuid) to service_role;
