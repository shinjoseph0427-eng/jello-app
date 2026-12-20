-- Storage policies cannot directly read the private reservation table through its RLS.
-- Keep reservation rows private and expose only this exact owner/path/bucket predicate.
create or replace function public.has_active_upload_reservation(object_path text, object_bucket text)
returns boolean
language sql
stable
security definer
set search_path=public
as $$
  select auth.uid() is not null and exists(
    select 1
    from public.media_upload_reservations r
    where r.path=$1
      and r.bucket_id=$2
      and r.owner_id=auth.uid()
      and r.status='reserved'
      and r.expires_at>now()
  )
$$;
revoke all on function public.has_active_upload_reservation(text,text) from public;
grant execute on function public.has_active_upload_reservation(text,text) to authenticated;

drop policy if exists "reserved chat media insert" on storage.objects;
drop policy if exists "reserved chat media update" on storage.objects;
create policy "reserved chat media insert" on storage.objects for insert to authenticated
with check(bucket_id='chat-media' and public.has_active_upload_reservation(name,'chat-media'));
create policy "reserved chat media update" on storage.objects for update to authenticated
using(bucket_id='chat-media' and public.has_active_upload_reservation(name,'chat-media'))
with check(bucket_id='chat-media' and public.has_active_upload_reservation(name,'chat-media'));

drop policy if exists "reserved avatar insert" on storage.objects;
drop policy if exists "reserved avatar update" on storage.objects;
create policy "reserved avatar insert" on storage.objects for insert to authenticated
with check(bucket_id='avatars' and public.has_active_upload_reservation(name,'avatars'));
create policy "reserved avatar update" on storage.objects for update to authenticated
using(bucket_id='avatars' and public.has_active_upload_reservation(name,'avatars'))
with check(bucket_id='avatars' and public.has_active_upload_reservation(name,'avatars'));

drop policy if exists "reserved moment photo insert" on storage.objects;
drop policy if exists "reserved moment photo update" on storage.objects;
create policy "reserved moment photo insert" on storage.objects for insert to authenticated
with check(bucket_id='jello-photos' and public.has_active_upload_reservation(name,'jello-photos'));
create policy "reserved moment photo update" on storage.objects for update to authenticated
using(bucket_id='jello-photos' and public.has_active_upload_reservation(name,'jello-photos'))
with check(bucket_id='jello-photos' and public.has_active_upload_reservation(name,'jello-photos'));
