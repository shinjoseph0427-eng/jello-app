-- Bound Moment storage and write traffic. A valid Moment is required before Storage accepts bytes.
alter table public.media_upload_reservations drop constraint if exists media_upload_reservations_bucket_id_check;
alter table public.media_upload_reservations add constraint media_upload_reservations_bucket_id_check
  check (bucket_id in ('chat-media','avatars','jello-photos'));
alter table public.media_upload_reservations drop constraint if exists media_upload_reservations_media_kind_check;
alter table public.media_upload_reservations add constraint media_upload_reservations_media_kind_check
  check (media_kind in ('image','audio','avatar','moment'));

update storage.buckets
set file_size_limit=8388608, allowed_mime_types=array['image/jpeg']
where id='jello-photos';

create or replace function public.reserve_moment_photo_upload(
  target_moment_id uuid,
  photo_side smallint,
  byte_size bigint,
  mime_type text
) returns text
language plpgsql security definer set search_path=public as $$
declare
  actor uuid:=auth.uid();
  moment_row public.moments%rowtype;
  object_path text;
  usage_bytes bigint;
  pending_bytes bigint;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if photo_side not in (1,2) or mime_type<>'image/jpeg' or byte_size not between 1 and 8388608 then
    raise exception 'File type or size is not allowed';
  end if;
  select * into moment_row from public.moments where id=target_moment_id for update;
  if not found or moment_row.expires_at<=now() then raise exception 'Moment is unavailable'; end if;
  if (photo_side=1 and (moment_row.initiator_id<>actor or moment_row.status<>'pending_upload'))
     or (photo_side=2 and (moment_row.responder_id<>actor or moment_row.status<>'waiting_for_friend')) then
    raise exception 'Photo cannot be uploaded in this state';
  end if;

  perform public.consume_user_budget('moment-photo-hour',interval '1 hour',30,byte_size,125829120);
  perform public.consume_user_budget('moment-photo-day',interval '1 day',100,byte_size,524288000);
  object_path:=actor::text||'/'||target_moment_id::text||'/'||photo_side::text||'.jpg';
  select coalesce(u.byte_count,0) into usage_bytes from public.user_storage_usage u where u.user_id=actor;
  select coalesce(sum(r.expected_bytes),0) into pending_bytes from public.media_upload_reservations r
    where r.owner_id=actor and r.status='reserved' and r.expires_at>now() and r.path<>object_path;
  if coalesce(usage_bytes,0)+pending_bytes+byte_size>2147483648 then raise exception 'Storage limit reached'; end if;

  insert into public.media_upload_reservations(path,owner_id,target_id,bucket_id,media_kind,expected_bytes,content_type,status,expires_at,created_at,completed_at)
  values(object_path,actor,null,'jello-photos','moment',byte_size,mime_type,'reserved',now()+interval '10 minutes',now(),null)
  on conflict(path) do update set
    expected_bytes=excluded.expected_bytes,content_type=excluded.content_type,status='reserved',
    expires_at=excluded.expires_at,created_at=excluded.created_at,completed_at=null
  where media_upload_reservations.owner_id=actor and media_upload_reservations.status<>'completed';
  if not found then raise exception 'Moment photo is already complete'; end if;
  return object_path;
end $$;
revoke all on function public.reserve_moment_photo_upload(uuid,smallint,bigint,text) from public;
grant execute on function public.reserve_moment_photo_upload(uuid,smallint,bigint,text) to authenticated;

drop policy if exists "photo object owner insert" on storage.objects;
drop policy if exists "photo object owner update" on storage.objects;
drop policy if exists "photo object owner delete" on storage.objects;
create policy "reserved moment photo insert" on storage.objects for insert to authenticated with check (
  bucket_id='jello-photos' and exists(select 1 from public.media_upload_reservations r
    where r.path=name and r.owner_id=auth.uid() and r.bucket_id='jello-photos' and r.media_kind='moment'
      and r.status='reserved' and r.expires_at>now())
);
create policy "reserved moment photo update" on storage.objects for update to authenticated
using (bucket_id='jello-photos' and exists(select 1 from public.media_upload_reservations r
  where r.path=name and r.owner_id=auth.uid() and r.status='reserved' and r.expires_at>now()))
with check (bucket_id='jello-photos' and exists(select 1 from public.media_upload_reservations r
  where r.path=name and r.owner_id=auth.uid() and r.status='reserved' and r.expires_at>now()));
create policy "reserved moment photo delete" on storage.objects for delete to authenticated using (
  bucket_id='jello-photos' and exists(select 1 from public.media_upload_reservations r
    where r.path=name and r.owner_id=auth.uid() and r.status='reserved')
);

create or replace function public.create_moment(target_id uuid, request_key uuid, selected_layout text default 'left')
returns uuid language plpgsql security definer set search_path=public as $$
declare actor uuid:=auth.uid(); moment_id uuid;
begin
  if actor is null or target_id is null or actor=target_id then raise exception 'Recipient is unavailable'; end if;
  if selected_layout not in ('left','right','top','bottom') then raise exception 'Invalid moment layout'; end if;
  if not exists(select 1 from friendships where user_low=least(actor,target_id) and user_high=greatest(actor,target_id))
     or exists(select 1 from blocks where (blocker_id=actor and blocked_id=target_id) or (blocker_id=target_id and blocked_id=actor)) then
    raise exception 'You can only send moments to available friends';
  end if;
  perform public.consume_user_budget('moment-create-hour',interval '1 hour',20,0,0);
  perform public.consume_user_budget('moment-create-day',interval '1 day',100,0,0);
  insert into moments(initiator_id,responder_id,idempotency_key,layout)
  values(actor,target_id,request_key,selected_layout)
  on conflict(initiator_id,idempotency_key) do update set idempotency_key=excluded.idempotency_key
  returning id into moment_id;
  return moment_id;
end $$;

create or replace function public.attach_moment_photo(
  target_moment_id uuid, photo_side smallint, object_path text, photo_width integer, photo_height integer
) returns void language plpgsql security definer set search_path=public,storage as $$
declare
  actor uuid:=auth.uid(); moment_row public.moments%rowtype; existing_photo public.photos%rowtype;
  reservation public.media_upload_reservations%rowtype; actual_size bigint;
begin
  if actor is null then raise exception 'Sign in required'; end if;
  if photo_side not in (1,2) or photo_width<=0 or photo_height<=0 or photo_width>10000 or photo_height>10000 then raise exception 'Invalid photo metadata'; end if;
  if object_path<>actor::text||'/'||target_moment_id::text||'/'||photo_side::text||'.jpg' then raise exception 'Invalid photo path'; end if;
  select * into moment_row from public.moments where id=target_moment_id for update;
  if not found then raise exception 'Moment not found'; end if;
  select * into existing_photo from public.photos where moment_id=target_moment_id and side=photo_side;
  if found then
    if existing_photo.owner_id=actor and existing_photo.storage_path=object_path then return; end if;
    raise exception 'Photo side already belongs to another object';
  end if;
  if moment_row.expires_at<=now() then raise exception 'Moment expired'; end if;
  if (photo_side=1 and (moment_row.initiator_id<>actor or moment_row.status<>'pending_upload'))
     or (photo_side=2 and (moment_row.responder_id<>actor or moment_row.status<>'waiting_for_friend')) then raise exception 'Photo cannot be attached in this state'; end if;
  select * into reservation from public.media_upload_reservations r where r.path=object_path and r.owner_id=actor
    and r.bucket_id='jello-photos' and r.media_kind='moment' and r.status='reserved' and r.expires_at>now() for update;
  if not found then raise exception 'Upload reservation is invalid or expired'; end if;
  select coalesce((o.metadata->>'size')::bigint,0) into actual_size from storage.objects o where o.bucket_id='jello-photos' and o.name=object_path;
  if actual_size<1 or actual_size>reservation.expected_bytes then raise exception 'Uploaded photo failed validation'; end if;
  insert into public.photos(moment_id,owner_id,side,storage_path,width,height)
  values(target_moment_id,actor,photo_side,object_path,photo_width,photo_height);
  update public.moments set status=case when photo_side=1 then 'waiting_for_friend'::moment_status else 'completed'::moment_status end,
    completed_at=case when photo_side=2 then now() else completed_at end where id=target_moment_id;
  update public.media_upload_reservations set status='completed',completed_at=now() where path=object_path;
  insert into public.user_storage_usage(user_id,byte_count) values(actor,actual_size)
    on conflict(user_id) do update set byte_count=user_storage_usage.byte_count+excluded.byte_count,updated_at=now();
end $$;
revoke all on function public.create_moment(uuid,uuid,text),public.attach_moment_photo(uuid,smallint,text,integer,integer) from public;
grant execute on function public.create_moment(uuid,uuid,text),public.attach_moment_photo(uuid,smallint,text,integer,integer) to authenticated;
