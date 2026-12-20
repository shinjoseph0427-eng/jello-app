create table if not exists public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  check (sender_id <> recipient_id)
);

create index if not exists direct_messages_conversation_idx
  on public.direct_messages (least(sender_id, recipient_id), greatest(sender_id, recipient_id), created_at desc);

alter table public.direct_messages enable row level security;

drop policy if exists "message participants read" on public.direct_messages;
create policy "message participants read" on public.direct_messages
  for select to authenticated
  using (auth.uid() in (sender_id, recipient_id));

drop policy if exists "message sender insert" on public.direct_messages;
create policy "message sender insert" on public.direct_messages
  for insert to authenticated
  with check (
    sender_id = auth.uid()
    and exists (
      select 1 from public.friendships f
      where f.user_low = least(auth.uid(), recipient_id)
        and f.user_high = greatest(auth.uid(), recipient_id)
    )
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = auth.uid() and b.blocked_id = recipient_id)
         or (b.blocker_id = recipient_id and b.blocked_id = auth.uid())
    )
  );

create or replace function public.list_direct_messages(target_id uuid, before_time timestamptz default null, result_limit integer default 100)
returns table(id uuid, sender_id uuid, recipient_id uuid, body text, created_at timestamptz)
language sql
stable
security invoker
set search_path = public
as $$
  select m.id, m.sender_id, m.recipient_id, m.body, m.created_at
  from public.direct_messages m
  where ((m.sender_id = auth.uid() and m.recipient_id = target_id)
     or (m.sender_id = target_id and m.recipient_id = auth.uid()))
    and (before_time is null or m.created_at < before_time)
  order by m.created_at desc
  limit least(greatest(result_limit, 1), 100);
$$;

create or replace function public.send_direct_message(target_id uuid, message_body text)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  message_id uuid;
  clean_body text := btrim(message_body);
begin
  if auth.uid() is null or target_id is null or target_id = auth.uid() then
    raise exception 'Invalid recipient';
  end if;
  if clean_body = '' or char_length(clean_body) > 1000 then
    raise exception 'Message must be between 1 and 1000 characters';
  end if;
  insert into public.direct_messages(sender_id, recipient_id, body)
  values (auth.uid(), target_id, clean_body)
  returning id into message_id;
  return message_id;
end;
$$;

revoke all on table public.direct_messages from public;
grant select, insert on table public.direct_messages to authenticated;
revoke all on function public.list_direct_messages(uuid, timestamptz, integer) from public;
revoke all on function public.send_direct_message(uuid, text) from public;
grant execute on function public.list_direct_messages(uuid, timestamptz, integer) to authenticated;
grant execute on function public.send_direct_message(uuid, text) to authenticated;
