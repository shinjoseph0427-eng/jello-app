-- Self start: each person passes to at most 2 friends at a time (relay across circles).
-- Group start: invitations for every open spot (up to twice the spots left).
create or replace function public.invite_to_chain(target_chain uuid, actor uuid, friend_ids uuid[])
returns integer language plpgsql security definer set search_path = public as $$
declare chain chains%rowtype; invitees uuid[]; free integer; actor_name text;
begin
  select * into chain from chains where id=target_chain;
  select coalesce(array_agg(distinct f),'{}') into invitees from unnest(coalesce(friend_ids,'{}')) f
  where f is not null and f <> actor and f <> chain.creator_id
    and not exists(select 1 from chain_participants p where p.chain_id=target_chain and p.user_id=f and p.state in ('accepted','contributed'))
    and not exists(select 1 from chain_participants p where p.chain_id=target_chain and p.user_id=f and p.state='invited'
      and exists(select 1 from chain_invites i where i.chain_id=target_chain and i.recipient_id=f and i.status='pending' and i.expires_at>now()));
  -- Everyone picked is already in or invited (e.g. a retried request): nothing to do.
  if cardinality(invitees) = 0 then return 0; end if;
  perform public.chain_rate_check(actor, 'invite', 100);
  if exists(select 1 from unnest(invitees) f where not public.are_friends(actor,f) or public.users_blocked(actor,f)) then
    raise exception 'You can only pass to a friend';
  end if;
  free := public.chain_spots_left(target_chain);
  if free <= 0 then raise exception 'This Thread is full'; end if;
  if public.chain_open_invites(target_chain) + cardinality(invitees) > free * 2 then
    raise exception 'Too many people for the spots left';
  end if;
  -- Self start is a relay across friend circles: each person who added passes to at most 2 at a
  -- time (a lapsed or declined invitation frees its place). Group start fills all spots at once.
  if chain.start_mode = 'self' and (select count(*) from chain_participants p where p.chain_id=target_chain and p.invited_by=actor
      and p.state='invited' and exists(select 1 from chain_invites i where i.chain_id=target_chain and i.recipient_id=p.user_id
        and i.status='pending' and i.expires_at>now())) + cardinality(invitees) > 2 then
    raise exception 'You can pass to 2 friends at a time';
  end if;
  insert into chain_participants(chain_id,user_id,invited_by,state) select target_chain,f,actor,'invited' from unnest(invitees) f
    on conflict(chain_id,user_id) do update set invited_by=excluded.invited_by,state='invited';
  insert into chain_invites(chain_id,inviter_id,recipient_id,expires_at) select target_chain,actor,f,now()+interval '24 hours' from unnest(invitees) f;
  select display_name into actor_name from profiles where id=actor;
  insert into notification_outbox(recipient_id,actor_id,event_type,entity_id,title,body,data,idempotency_key)
  select f,actor,'chain_turn',target_chain,chain.title,
    coalesce(actor_name,'A friend')||' passed you a Thread. '||free::text||case when free=1 then ' spot left.' else ' spots left.' end,
    jsonb_build_object('url','/chains/'||target_chain::text),'chain-pass:'||target_chain::text||':'||f::text||':'||extract(epoch from now())::bigint::text
  from unnest(invitees) f on conflict(idempotency_key) do nothing;
  update chains set updated_at=now() where id=target_chain;
  return cardinality(invitees);
end $$;

-- Fix: create_chain_invite called gen_random_bytes without its schema; on Supabase pgcrypto
-- lives in `extensions`, so "Invite people" failed. Also refuses links for a full Thread.
create or replace function public.create_chain_invite(target_chain uuid)
returns text language plpgsql security definer set search_path = public as $$
declare raw_token text; actor uuid:=auth.uid(); chain chains%rowtype;
begin
  select * into chain from chains where id=target_chain for update;
  if not found or not public.is_chain_member(target_chain,actor) then raise exception 'Chain unavailable' using errcode='42501'; end if;
  if chain.status<>'active' or public.chain_spots_left(target_chain) <= 0 then raise exception 'This Thread is full'; end if;
  perform public.chain_rate_check(actor, 'invite', 100);
  raw_token:=encode(extensions.gen_random_bytes(24),'hex');
  insert into chain_invites(chain_id,inviter_id,token_hash,expires_at) values(target_chain,actor,encode(extensions.digest(raw_token,'sha256'),'hex'),now()+interval '7 days');
  return raw_token;
end $$;
revoke all on function public.create_chain_invite(uuid) from public, anon;
grant execute on function public.create_chain_invite(uuid) to authenticated;
