-- Gentle, user-initiated nudges between friends ("Alex wants to see what you're up to!").
-- Nothing here runs automatically: a nudge is only created when a person taps Nudge.
-- Limits: one nudge per friend every 12 hours, and at most 10 nudges per sender per day.

alter table public.notification_outbox drop constraint if exists notification_outbox_event_type_check;
alter table public.notification_outbox add constraint notification_outbox_event_type_check check (
  event_type in ('friend_request','friend_accepted','moment_received','moment_completed','reaction','public_approval_requested','moment_published','nudge')
);

create table if not exists public.nudges (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists nudges_pair_recent on public.nudges(sender_id, recipient_id, created_at desc);
create index if not exists nudges_sender_recent on public.nudges(sender_id, created_at desc);
alter table public.nudges enable row level security;
revoke all on public.nudges from anon, authenticated;

create or replace function public.send_nudge(target_id uuid)
returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  last_nudge timestamptz;
  sender_name text;
  cooldown constant interval := interval '12 hours';
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if target_id is null or target_id = me then raise exception 'Invalid friend' using errcode = '22023'; end if;
  if not exists (
    select 1 from public.friendships f
    where f.user_low = least(me, target_id) and f.user_high = greatest(me, target_id)
  ) or exists (
    select 1 from public.blocks b
    where (b.blocker_id = me and b.blocked_id = target_id) or (b.blocker_id = target_id and b.blocked_id = me)
  ) then
    raise exception 'Not friends' using errcode = '42501';
  end if;

  -- Serialize per sender so concurrent taps cannot slip past the cooldown.
  perform pg_advisory_xact_lock(hashtextextended(me::text || ':nudge', 0));

  select max(n.created_at) into last_nudge
  from public.nudges n where n.sender_id = me and n.recipient_id = target_id;
  if last_nudge is not null and last_nudge > now() - cooldown then
    raise exception 'Nudge cooldown' using errcode = 'P0001', detail = (last_nudge + cooldown)::text;
  end if;
  if (select count(*) from public.nudges n where n.sender_id = me and n.created_at > now() - interval '24 hours') >= 10 then
    raise exception 'Nudge limit' using errcode = 'P0001';
  end if;

  insert into public.nudges(sender_id, recipient_id) values (me, target_id);
  select p.display_name into sender_name from public.profiles p where p.id = me;
  -- Push delivery only reaches devices that granted notification permission (registered tokens);
  -- the inbox entry is always created.
  insert into public.notification_outbox(recipient_id, actor_id, event_type, entity_id, title, body, data, idempotency_key)
  values (
    target_id, me, 'nudge', me, 'Jello',
    coalesce(sender_name, 'A friend') || ' wants to see what you''re up to!',
    jsonb_build_object('url', '/'),
    'nudge:' || me::text || ':' || target_id::text || ':' || floor(extract(epoch from now()))::text
  );
  return now() + cooldown;
end;
$$;

-- Friends the caller nudged recently, with when they can be nudged again.
create or replace function public.list_nudge_cooldowns()
returns table(recipient_id uuid, available_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select n.recipient_id, max(n.created_at) + interval '12 hours'
  from public.nudges n
  where n.sender_id = auth.uid() and n.created_at > now() - interval '12 hours'
  group by n.recipient_id;
$$;

revoke all on function public.send_nudge(uuid) from public;
revoke all on function public.list_nudge_cooldowns() from public;
grant execute on function public.send_nudge(uuid) to authenticated;
grant execute on function public.list_nudge_cooldowns() to authenticated;
