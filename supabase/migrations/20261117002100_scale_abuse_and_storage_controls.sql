-- Server-enforced quotas and upload reservations. Client-side checks are UX only.
create table if not exists public.user_rate_windows (
  user_id uuid not null references public.profiles(id) on delete cascade,
  action text not null,
  window_start timestamptz not null,
  event_count integer not null default 0 check (event_count >= 0),
  byte_count bigint not null default 0 check (byte_count >= 0),
  primary key (user_id, action, window_start)
);
alter table public.user_rate_windows enable row level security;

create table if not exists public.user_storage_usage (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  byte_count bigint not null default 0 check (byte_count >= 0),
  updated_at timestamptz not null default now()
);
alter table public.user_storage_usage enable row level security;

create table if not exists public.media_upload_reservations (
  path text primary key,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  target_id uuid references public.profiles(id) on delete cascade,
  bucket_id text not null check (bucket_id in ('chat-media','avatars')),
  media_kind text not null check (media_kind in ('image','audio','avatar')),
  expected_bytes bigint not null check (expected_bytes between 1 and 10485760),
  content_type text not null,
  status text not null default 'reserved' check (status in ('reserved','completed','expired')),
  expires_at timestamptz not null default (now() + interval '10 minutes'),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists media_reservations_owner_status_idx on public.media_upload_reservations(owner_id,status,expires_at);
alter table public.media_upload_reservations enable row level security;

create or replace function public.consume_user_budget(action_name text, window_size interval, max_events integer, added_bytes bigint default 0, max_bytes bigint default 0)
returns void language plpgsql security definer set search_path=public as $$
declare actor uuid:=auth.uid(); bucket timestamptz; next_count integer; next_bytes bigint;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  bucket:=to_timestamp(floor(extract(epoch from now())/extract(epoch from window_size))*extract(epoch from window_size));
  insert into user_rate_windows(user_id,action,window_start,event_count,byte_count)
  values(actor,action_name,bucket,1,greatest(added_bytes,0))
  on conflict(user_id,action,window_start) do update set event_count=user_rate_windows.event_count+1,byte_count=user_rate_windows.byte_count+greatest(added_bytes,0)
  returning event_count,byte_count into next_count,next_bytes;
  if next_count>max_events or (max_bytes>0 and next_bytes>max_bytes) then raise exception 'Rate limit reached. Try again later.' using errcode='P0001'; end if;
end $$;
revoke all on function public.consume_user_budget(text,interval,integer,bigint,bigint) from public,authenticated;

create or replace function public.reserve_media_upload(target_id uuid, message_kind text, byte_size bigint, mime_type text)
returns text language plpgsql security definer set search_path=public,storage as $$
declare actor uuid:=auth.uid(); object_path text; usage_bytes bigint; pending_bytes bigint;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if message_kind not in ('image','audio','avatar') then raise exception 'Unsupported media type'; end if;
  if (message_kind in ('image','avatar') and (mime_type<>'image/jpeg' or byte_size>8388608)) or (message_kind='audio' and (mime_type not in ('audio/mp4','audio/m4a','audio/x-m4a') or byte_size>10485760)) or byte_size<1 then raise exception 'File type or size is not allowed'; end if;
  if message_kind<>'avatar' then
    if target_id is null or target_id=actor or not exists(select 1 from public.friendships f where f.user_low=least(actor,target_id) and f.user_high=greatest(actor,target_id)) or exists(select 1 from public.blocks b where (b.blocker_id=actor and b.blocked_id=target_id) or (b.blocker_id=target_id and b.blocked_id=actor)) then raise exception 'Recipient is unavailable'; end if;
    perform public.consume_user_budget('chat-media-hour',interval '1 hour',20,byte_size,104857600);
    object_path:=actor::text||'/'||target_id::text||'/'||gen_random_uuid()::text||case when message_kind='image' then '.jpg' else '.m4a' end;
  else
    perform public.consume_user_budget('avatar-hour',interval '1 hour',5,byte_size,20971520);
    object_path:=actor::text||'/profile-'||gen_random_uuid()::text||'.jpg';
  end if;
  select coalesce(u.byte_count,0) into usage_bytes from public.user_storage_usage u where u.user_id=actor;
  select coalesce(sum(r.expected_bytes),0) into pending_bytes from public.media_upload_reservations r where r.owner_id=actor and r.status='reserved' and r.expires_at>now();
  if coalesce(usage_bytes,0)+pending_bytes+byte_size>2147483648 then raise exception 'Storage limit reached'; end if;
  insert into public.media_upload_reservations(path,owner_id,target_id,bucket_id,media_kind,expected_bytes,content_type) values(object_path,actor,target_id,case when message_kind='avatar' then 'avatars' else 'chat-media' end,message_kind,byte_size,mime_type);
  return object_path;
end $$;
revoke all on function public.reserve_media_upload(uuid,text,bigint,text) from public;
grant execute on function public.reserve_media_upload(uuid,text,bigint,text) to authenticated;

-- Enforce bucket-level limits as a second layer in the Storage service.
update storage.buckets set file_size_limit=10485760,allowed_mime_types=array['image/jpeg','audio/mp4','audio/m4a','audio/x-m4a'] where id='chat-media';
update storage.buckets set file_size_limit=8388608,allowed_mime_types=array['image/jpeg'] where id='avatars';

drop policy if exists "chat media owner insert" on storage.objects;
drop policy if exists "chat media friend read" on storage.objects;
create policy "reserved chat media insert" on storage.objects for insert to authenticated with check (
  bucket_id='chat-media' and exists(select 1 from public.media_upload_reservations r where r.path=name and r.owner_id=auth.uid() and r.bucket_id=bucket_id and r.status='reserved' and r.expires_at>now())
);
create policy "message participant media read" on storage.objects for select to authenticated using (
  bucket_id='chat-media' and exists(select 1 from public.direct_messages m where m.media_path=name and auth.uid() in(m.sender_id,m.recipient_id))
);
drop policy if exists "avatar owner write" on storage.objects;
drop policy if exists "avatar owner update" on storage.objects;
create policy "reserved avatar insert" on storage.objects for insert to authenticated with check (
  bucket_id='avatars' and exists(select 1 from public.media_upload_reservations r where r.path=name and r.owner_id=auth.uid() and r.bucket_id=bucket_id and r.status='reserved' and r.expires_at>now())
);

revoke insert on public.direct_messages from authenticated;

create or replace function public.send_direct_message(target_id uuid,message_body text) returns uuid language plpgsql security definer set search_path=public as $$
declare actor uuid:=auth.uid(); clean_body text:=btrim(message_body); result uuid;
begin
  if actor is null or target_id is null or target_id=actor or not exists(select 1 from friendships f where f.user_low=least(actor,target_id) and f.user_high=greatest(actor,target_id)) or exists(select 1 from blocks b where (b.blocker_id=actor and b.blocked_id=target_id) or (b.blocker_id=target_id and b.blocked_id=actor)) then raise exception 'Recipient is unavailable'; end if;
  if clean_body is null or clean_body='' or char_length(clean_body)>1000 then raise exception 'Message must be between 1 and 1000 characters'; end if;
  perform public.consume_user_budget('dm-minute',interval '1 minute',30,0,0); perform public.consume_user_budget('dm-day',interval '1 day',500,0,0);
  insert into direct_messages(sender_id,recipient_id,body,kind) values(actor,target_id,clean_body,'text') returning id into result; return result;
end $$;

create or replace function public.send_direct_media(target_id uuid,message_kind text,path text,duration integer default null) returns uuid language plpgsql security definer set search_path=public,storage as $$
declare actor uuid:=auth.uid(); reservation public.media_upload_reservations%rowtype; actual_size bigint; result uuid;
begin
  select * into reservation from public.media_upload_reservations r where r.path=path and r.owner_id=actor and r.target_id=target_id and r.media_kind=message_kind and r.bucket_id='chat-media' and r.status='reserved' and r.expires_at>now() for update;
  if not found then raise exception 'Upload reservation is invalid or expired'; end if;
  select coalesce((o.metadata->>'size')::bigint,0) into actual_size from storage.objects o where o.bucket_id='chat-media' and o.name=path;
  if actual_size<1 or actual_size>reservation.expected_bytes then raise exception 'Uploaded file failed validation'; end if;
  if message_kind='audio' and (duration is null or duration<250 or duration>300000) then raise exception 'Voice message duration is invalid'; end if;
  insert into public.direct_messages(sender_id,recipient_id,kind,media_path,duration_ms) values(actor,target_id,message_kind,path,duration) returning id into result;
  update public.media_upload_reservations set status='completed',completed_at=now() where media_upload_reservations.path=send_direct_media.path;
  insert into public.user_storage_usage(user_id,byte_count) values(actor,actual_size) on conflict(user_id) do update set byte_count=user_storage_usage.byte_count+excluded.byte_count,updated_at=now();
  return result;
end $$;

create or replace function public.set_avatar(path text) returns void language plpgsql security definer set search_path=public,storage as $$
declare actor uuid:=auth.uid(); reservation public.media_upload_reservations%rowtype; actual_size bigint; old_path text;
begin
  select * into reservation from public.media_upload_reservations r where r.path=path and r.owner_id=actor and r.media_kind='avatar' and r.status='reserved' and r.expires_at>now() for update;
  if not found then raise exception 'Upload reservation is invalid or expired'; end if;
  select coalesce((o.metadata->>'size')::bigint,0) into actual_size from storage.objects o where o.bucket_id='avatars' and o.name=path;
  if actual_size<1 or actual_size>reservation.expected_bytes then raise exception 'Uploaded avatar failed validation'; end if;
  select avatar_path into old_path from profiles where id=actor for update;
  update profiles set avatar_path=path,updated_at=now() where id=actor;
  update media_upload_reservations set status='completed',completed_at=now() where media_upload_reservations.path=set_avatar.path;
  insert into user_storage_usage(user_id,byte_count) values(actor,actual_size) on conflict(user_id) do update set byte_count=greatest(0,user_storage_usage.byte_count+excluded.byte_count),updated_at=now();
end $$;

revoke all on function public.send_direct_message(uuid,text),public.send_direct_media(uuid,text,text,integer),public.set_avatar(text) from public;
grant execute on function public.send_direct_message(uuid,text),public.send_direct_media(uuid,text,text,integer),public.set_avatar(text) to authenticated;

create index if not exists direct_messages_sender_created_idx on public.direct_messages(sender_id,created_at desc);
create index if not exists direct_messages_recipient_created_idx on public.direct_messages(recipient_id,created_at desc);
create index if not exists rate_windows_cleanup_idx on public.user_rate_windows(window_start);

create or replace function public.prune_abuse_control_state() returns void language sql security definer set search_path=public as $$
  delete from public.user_rate_windows where window_start<now()-interval '2 days';
  update public.media_upload_reservations set status='expired' where status='reserved' and expires_at<now();
$$;
revoke all on function public.prune_abuse_control_state() from public,authenticated;
