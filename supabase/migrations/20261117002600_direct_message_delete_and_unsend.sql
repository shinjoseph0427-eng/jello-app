alter table public.direct_messages add column if not exists deleted_at timestamptz;
alter table public.direct_messages add column if not exists deleted_by uuid references public.profiles(id) on delete set null;
alter table public.direct_messages drop constraint if exists direct_messages_content_check;
alter table public.direct_messages add constraint direct_messages_content_check check (
  deleted_at is not null
  or (kind='text' and char_length(body) between 1 and 1000)
  or (kind in ('image','audio') and media_path is not null)
);

create table if not exists public.direct_message_hidden (
  message_id uuid not null references public.direct_messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  hidden_at timestamptz not null default now(),
  primary key(message_id,user_id)
);
alter table public.direct_message_hidden enable row level security;

create table if not exists public.media_deletion_queue (
  path text primary key,
  bucket_id text not null check(bucket_id in ('chat-media')),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  byte_count bigint not null default 0 check(byte_count>=0),
  status text not null default 'pending' check(status in ('pending','completed')),
  requested_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists media_deletion_queue_pending_idx on public.media_deletion_queue(status,requested_at);
alter table public.media_deletion_queue enable row level security;

create or replace function public.list_direct_messages(target_id uuid,before_time timestamptz default null,result_limit integer default 100)
returns table(id uuid,sender_id uuid,recipient_id uuid,body text,created_at timestamptz,kind text,media_path text,duration_ms integer)
language sql stable security definer set search_path=public as $$
  select m.id,m.sender_id,m.recipient_id,m.body,m.created_at,m.kind,m.media_path,m.duration_ms
  from public.direct_messages m
  where auth.uid() is not null
    and ((m.sender_id=auth.uid() and m.recipient_id=target_id) or(m.sender_id=target_id and m.recipient_id=auth.uid()))
    and m.deleted_at is null
    and not exists(select 1 from public.direct_message_hidden h where h.message_id=m.id and h.user_id=auth.uid())
    and(before_time is null or m.created_at<before_time)
  order by m.created_at desc
  limit least(greatest(result_limit,1),100)
$$;

create or replace function public.delete_direct_message_for_me(target_message_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare actor uuid:=auth.uid();
begin
  if actor is null or not exists(
    select 1 from public.direct_messages m
    where m.id=target_message_id and actor in(m.sender_id,m.recipient_id)
  ) then raise exception 'Message is unavailable'; end if;
  insert into public.direct_message_hidden(message_id,user_id) values(target_message_id,actor)
  on conflict(message_id,user_id) do nothing;
end $$;

create or replace function public.unsend_direct_message(target_message_id uuid)
returns void language plpgsql security definer set search_path=public,storage as $$
declare actor uuid:=auth.uid(); message_row public.direct_messages%rowtype; actual_size bigint:=0;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  select * into message_row from public.direct_messages m where m.id=target_message_id for update;
  if not found or message_row.sender_id<>actor then raise exception 'Only the sender can unsend this message'; end if;
  if message_row.deleted_at is not null then return; end if;
  if message_row.created_at<now()-interval '15 minutes' then raise exception 'Messages can only be unsent for 15 minutes'; end if;
  if message_row.media_path is not null then
    select coalesce((o.metadata->>'size')::bigint,0) into actual_size
    from storage.objects o where o.bucket_id='chat-media' and o.name=message_row.media_path;
    insert into public.media_deletion_queue(path,bucket_id,owner_id,byte_count)
    values(message_row.media_path,'chat-media',actor,coalesce(actual_size,0))
    on conflict(path) do update set status='pending',requested_at=now(),completed_at=null;
  end if;
  update public.direct_messages set body=null,deleted_at=now(),deleted_by=actor where id=target_message_id;
end $$;

create or replace function public.can_read_direct_media(object_path text)
returns boolean language sql stable security definer set search_path=public as $$
  select auth.uid() is not null and exists(
    select 1 from public.direct_messages m
    where m.media_path=$1 and m.deleted_at is null and auth.uid() in(m.sender_id,m.recipient_id)
  )
$$;

create or replace function public.complete_media_deletions(deleted_paths text[])
returns integer language plpgsql security definer set search_path=public as $$
declare completed_count integer;
begin
  with completed as (
    update public.media_deletion_queue q set status='completed',completed_at=now()
    where q.status='pending' and q.path=any(deleted_paths)
    returning q.owner_id,q.byte_count
  ), totals as (
    select owner_id,sum(byte_count)::bigint bytes from completed group by owner_id
  )
  update public.user_storage_usage u set byte_count=greatest(0,u.byte_count-t.bytes),updated_at=now()
  from totals t where u.user_id=t.owner_id;
  get diagnostics completed_count=row_count;
  return completed_count;
end $$;

drop policy if exists "message participant media read" on storage.objects;
create policy "message participant media read" on storage.objects for select to authenticated
using(bucket_id='chat-media' and public.can_read_direct_media(name));

revoke select on public.direct_messages from authenticated;
revoke all on table public.direct_message_hidden,public.media_deletion_queue from public,authenticated;
revoke all on function public.list_direct_messages(uuid,timestamptz,integer),public.delete_direct_message_for_me(uuid),public.unsend_direct_message(uuid),public.can_read_direct_media(text),public.complete_media_deletions(text[]) from public;
grant execute on function public.list_direct_messages(uuid,timestamptz,integer),public.delete_direct_message_for_me(uuid),public.unsend_direct_message(uuid),public.can_read_direct_media(text) to authenticated;
grant execute on function public.complete_media_deletions(text[]) to service_role;
