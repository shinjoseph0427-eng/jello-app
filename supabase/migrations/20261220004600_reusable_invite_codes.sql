-- One reusable personal invite code per person, shared as jellotwosides.com/i/<code>.
-- Existing one-time token links (friend_invites) keep working unchanged.
-- Invite-accepted notifications now include the new friend's name.

create table if not exists public.invite_codes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code text not null unique check (code ~ '^[a-z2-9]{7}$'),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
alter table public.invite_codes enable row level security;
drop policy if exists "invite code owner read" on public.invite_codes;
create policy "invite code owner read" on public.invite_codes for select to authenticated using (user_id = auth.uid());

-- Short, unambiguous codes: no 0/o, 1/l/i.
create or replace function public.generate_invite_code()
returns text language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  bytes bytea := extensions.gen_random_bytes(7);
  result text := '';
begin
  for position in 0..6 loop
    result := result || substr(alphabet, (get_byte(bytes, position) % length(alphabet)) + 1, 1);
  end loop;
  return result;
end;
$$;

create or replace function public.get_my_invite_code()
returns text language plpgsql security definer set search_path = '' as $$
declare
  existing text;
  attempt int := 0;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select code into existing from public.invite_codes where user_id = auth.uid() and revoked_at is null;
  if existing is not null then return existing; end if;
  loop
    attempt := attempt + 1;
    begin
      insert into public.invite_codes(user_id, code) values (auth.uid(), public.generate_invite_code())
      on conflict (user_id) do update set code = excluded.code, created_at = now(), revoked_at = null
      returning code into existing;
      return existing;
    exception when unique_violation then
      if attempt >= 5 then raise; end if;
    end;
  end loop;
end;
$$;

-- Misses return no rows instead of raising, so the lookup budget is kept and guessing stays slow.
create or replace function public.get_invite_code(invite_code text)
returns table(sender_id uuid, username text, display_name text, avatar_path text)
language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  perform public.consume_user_budget('lookup-invite-code', interval '1 hour', 60, 0, 0);
  return query
  select p.id, p.username, p.display_name, p.avatar_path
  from public.invite_codes c join public.profiles p on p.id = c.user_id
  where c.code = lower(trim(invite_code)) and c.revoked_at is null
    and c.user_id <> auth.uid()
    and public.is_app_review_account(c.user_id) = public.is_app_review_account(auth.uid())
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = auth.uid() and b.blocked_id = c.user_id) or (b.blocker_id = c.user_id and b.blocked_id = auth.uid())
    )
  limit 1;
end;
$$;

create or replace function public.accept_invite_code(invite_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  sender uuid;
  acceptor_name text;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  -- Slows down guessing codes; a real person accepts a handful of invites at most.
  -- Unavailable codes return null (not an error) so this budget is not rolled back.
  perform public.consume_user_budget('accept-invite-code', interval '1 day', 30, 0, 0);
  select c.user_id into sender from public.invite_codes c
  where c.code = lower(trim(invite_code)) and c.revoked_at is null;
  if sender is null
    or public.is_app_review_account(sender) <> public.is_app_review_account(auth.uid())
    or exists (
      select 1 from public.blocks b
      where (b.blocker_id = auth.uid() and b.blocked_id = sender) or (b.blocker_id = sender and b.blocked_id = auth.uid())
    ) then
    return null;
  end if;
  if sender = auth.uid() then return null; end if;
  if exists (select 1 from public.friendships f where f.user_low = least(auth.uid(), sender) and f.user_high = greatest(auth.uid(), sender)) then
    return sender;
  end if;
  if public.friend_count(auth.uid()) >= 20 or public.friend_count(sender) >= 20 then
    raise exception 'A close-friends circle is full';
  end if;
  insert into public.friendships(user_low, user_high) values (least(auth.uid(), sender), greatest(auth.uid(), sender))
  on conflict do nothing;
  select coalesce(nullif(p.display_name, ''), p.username, 'A friend') into acceptor_name from public.profiles p where p.id = auth.uid();
  insert into public.notification_outbox(recipient_id, actor_id, event_type, entity_id, title, body, data, idempotency_key)
  values (sender, auth.uid(), 'friend_accepted', auth.uid(), 'New Jello friend',
    coalesce(acceptor_name, 'A friend') || ' accepted your invite.', jsonb_build_object('url', '/friends'),
    'invite-code-accepted:' || sender::text || ':' || auth.uid()::text)
  on conflict (idempotency_key) do nothing;
  return sender;
end;
$$;

-- Same behaviour as before, plus the new friend's name in the notification.
create or replace function public.accept_friend_invite(raw_token text)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare
  invite_row friend_invites%rowtype;
  acceptor_name text;
begin
  select * into invite_row from friend_invites
  where token_hash = encode(extensions.digest(raw_token, 'sha256'), 'hex') for update;
  if not found or invite_row.revoked_at is not null or invite_row.expires_at <= now() then raise exception 'Invite unavailable'; end if;
  if invite_row.accepted_at is not null then
    if invite_row.accepted_by = auth.uid() then return invite_row.sender_id; end if;
    raise exception 'Invite already used';
  end if;
  if auth.uid() is null or invite_row.sender_id = auth.uid() then raise exception 'Invalid invite'; end if;
  if exists(select 1 from blocks where (blocker_id=auth.uid() and blocked_id=invite_row.sender_id) or (blocker_id=invite_row.sender_id and blocked_id=auth.uid())) then raise exception 'Invite unavailable'; end if;
  if public.friend_count(auth.uid()) >= 20 or public.friend_count(invite_row.sender_id) >= 20 then raise exception 'A close-friends circle is full'; end if;
  insert into friendships(user_low,user_high) values (least(auth.uid(),invite_row.sender_id),greatest(auth.uid(),invite_row.sender_id)) on conflict do nothing;
  update friend_invites set accepted_by=auth.uid(), accepted_at=now() where id=invite_row.id;
  select coalesce(nullif(p.display_name, ''), p.username, 'A friend') into acceptor_name from profiles p where p.id = auth.uid();
  insert into notification_outbox(recipient_id,actor_id,event_type,entity_id,title,body,data,idempotency_key)
  values(invite_row.sender_id,auth.uid(),'friend_accepted',auth.uid(),'New Jello friend',
    coalesce(acceptor_name, 'A friend') || ' accepted your invite.',jsonb_build_object('url','/friends'),'invite-accepted:'||invite_row.id::text)
  on conflict(idempotency_key) do nothing;
  return invite_row.sender_id;
end;
$$;

revoke all on function public.generate_invite_code() from public, anon, authenticated;
revoke all on function public.get_my_invite_code() from public, anon;
revoke all on function public.get_invite_code(text) from public, anon;
revoke all on function public.accept_invite_code(text) from public, anon;
grant execute on function public.get_my_invite_code() to authenticated;
grant execute on function public.get_invite_code(text) to authenticated;
grant execute on function public.accept_invite_code(text) to authenticated;
