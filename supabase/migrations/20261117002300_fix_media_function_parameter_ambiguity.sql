-- Qualify RPC parameters so PL/pgSQL never confuses them with table columns.
create or replace function public.send_direct_media(target_id uuid,message_kind text,path text,duration integer default null)
returns uuid language plpgsql security definer set search_path=public,storage as $$
declare actor uuid:=auth.uid(); reservation public.media_upload_reservations%rowtype; actual_size bigint; result uuid;
begin
  select * into reservation from public.media_upload_reservations r
  where r.path=send_direct_media.path and r.owner_id=actor
    and r.target_id=send_direct_media.target_id and r.media_kind=send_direct_media.message_kind
    and r.bucket_id='chat-media' and r.status='reserved' and r.expires_at>now() for update;
  if not found then raise exception 'Upload reservation is invalid or expired'; end if;
  select coalesce((o.metadata->>'size')::bigint,0) into actual_size from storage.objects o
    where o.bucket_id='chat-media' and o.name=send_direct_media.path;
  if actual_size<1 or actual_size>reservation.expected_bytes then raise exception 'Uploaded file failed validation'; end if;
  if send_direct_media.message_kind='audio' and (send_direct_media.duration is null or send_direct_media.duration<250 or send_direct_media.duration>300000) then
    raise exception 'Voice message duration is invalid';
  end if;
  insert into public.direct_messages(sender_id,recipient_id,kind,media_path,duration_ms)
  values(actor,send_direct_media.target_id,send_direct_media.message_kind,send_direct_media.path,send_direct_media.duration) returning id into result;
  update public.media_upload_reservations set status='completed',completed_at=now() where media_upload_reservations.path=send_direct_media.path;
  insert into public.user_storage_usage(user_id,byte_count) values(actor,actual_size)
  on conflict(user_id) do update set byte_count=user_storage_usage.byte_count+excluded.byte_count,updated_at=now();
  return result;
end $$;

create or replace function public.set_avatar(path text)
returns void language plpgsql security definer set search_path=public,storage as $$
declare actor uuid:=auth.uid(); reservation public.media_upload_reservations%rowtype; actual_size bigint; old_path text;
begin
  select * into reservation from public.media_upload_reservations r
  where r.path=set_avatar.path and r.owner_id=actor and r.media_kind='avatar'
    and r.status='reserved' and r.expires_at>now() for update;
  if not found then raise exception 'Upload reservation is invalid or expired'; end if;
  select coalesce((o.metadata->>'size')::bigint,0) into actual_size from storage.objects o
    where o.bucket_id='avatars' and o.name=set_avatar.path;
  if actual_size<1 or actual_size>reservation.expected_bytes then raise exception 'Uploaded avatar failed validation'; end if;
  select avatar_path into old_path from public.profiles where id=actor for update;
  update public.profiles set avatar_path=set_avatar.path,updated_at=now() where id=actor;
  update public.media_upload_reservations set status='completed',completed_at=now() where media_upload_reservations.path=set_avatar.path;
  insert into public.user_storage_usage(user_id,byte_count) values(actor,actual_size)
  on conflict(user_id) do update set byte_count=greatest(0,user_storage_usage.byte_count+excluded.byte_count),updated_at=now();
end $$;

revoke all on function public.send_direct_media(uuid,text,text,integer),public.set_avatar(text) from public;
grant execute on function public.send_direct_media(uuid,text,text,integer),public.set_avatar(text) to authenticated;
