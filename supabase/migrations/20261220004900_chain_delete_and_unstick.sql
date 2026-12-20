-- Thread rules: open spots, first come first served. (The app mirrors these in
-- src/features/chains/rules.ts.)
--
--   Starting
--   * self start  (create_chain, or camera send to one friend): 5 spots.
--   * group start (create_group_chain, or camera send to 2-9 friends): 5 or 10 spots; friends added
--     up front are members right away.
--   Spots
--   * spots left = slots - moments added - live claims. Nobody holds "the turn"; anyone in the
--     Thread who hasn't added yet may add while a spot is left.
--   * Pressing record claims a spot for 10 minutes (claim_chain_slot), so a clip being recorded is
--     never lost to someone faster. An unused claim lapses on its own.
--   * The last spot filled completes the Thread. After that nothing can be claimed, added, passed
--     or joined.
--   Passing
--   * Anyone who added a moment (or the creator) can pass to several friends at once while spots
--     are left. Open invitations can't exceed twice the spots left. Each invitation lasts 24 hours.
--   * An invited friend joins (accept_chain_turn) to watch, then adds like everyone else.
--   Deleting
--   * You can delete your own moment; its spot opens again.

alter table public.chains add column if not exists start_mode text not null default 'self' check (start_mode in ('self','group'));

create table if not exists public.chain_slot_claims (
  chain_id uuid not null references public.chains(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  expires_at timestamptz not null,
  primary key(chain_id, user_id)
);
alter table public.chain_slot_claims enable row level security;
revoke all on public.chain_slot_claims from anon, authenticated;

-- Scale: every per-user lookup has an index, so cost tracks your own Threads, not everyone's.
create index if not exists chain_participants_user on public.chain_participants(user_id, chain_id);
create index if not exists chain_invites_recipient_open on public.chain_invites(recipient_id, chain_id) where status = 'pending';
create index if not exists chain_invites_inviter_created on public.chain_invites(inviter_id, created_at desc);
create index if not exists chain_contributions_owner on public.chain_contributions(owner_id);
create index if not exists chains_updated on public.chains(updated_at desc);

-- Abuse guard: at most `max_count` actions of one kind per hour per person.
create or replace function public.chain_rate_check(actor uuid, kind text, max_count integer)
returns void language plpgsql stable security definer set search_path = public as $$
declare used integer;
begin
  if kind = 'thread' then
    select count(*) into used from chains where creator_id = actor and created_at > now() - interval '1 hour';
  elsif kind = 'invite' then
    select count(*) into used from chain_invites where inviter_id = actor and created_at > now() - interval '1 hour';
  else
    return;
  end if;
  if used >= max_count then raise exception 'Rate limit exceeded. Try again later.' using errcode = 'P0001'; end if;
end $$;
revoke all on function public.chain_rate_check(uuid,text,integer) from public, anon, authenticated;

-- Spots still free, not counting `except_user`'s own live claim.
create or replace function public.chain_spots_left(target_chain uuid, except_user uuid default null)
returns integer language sql stable security definer set search_path = '' as $$
  select greatest(0, c.target_count
    - (select count(*) from public.chain_contributions x where x.chain_id = c.id)
    - (select count(*) from public.chain_slot_claims k where k.chain_id = c.id and k.expires_at > now()
         and k.user_id is distinct from except_user
         and not exists(select 1 from public.chain_contributions x where x.chain_id = c.id and x.owner_id = k.user_id)))::integer
  from public.chains c where c.id = target_chain;
$$;
revoke all on function public.chain_spots_left(uuid,uuid) from public, anon, authenticated;

-- Invitations still open (invited, not joined, not expired).
create or replace function public.chain_open_invites(target_chain uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.chain_participants p
  where p.chain_id = target_chain and p.state = 'invited'
    and exists(select 1 from public.chain_invites i where i.chain_id = p.chain_id and i.recipient_id = p.user_id
      and i.status = 'pending' and i.expires_at > now());
$$;
revoke all on function public.chain_open_invites(uuid) from public, anon, authenticated;

-- Closes a Thread whose last spot was just filled.
create or replace function public.complete_chain(target_chain uuid, actor uuid)
returns void language plpgsql security definer set search_path = public as $$
declare total integer;
begin
  select count(*) into total from chain_contributions where chain_id = target_chain;
  update chain_participants set state='expired' where chain_id=target_chain and state='invited';
  update chain_invites set status='expired' where chain_id=target_chain and status='pending';
  delete from chain_slot_claims where chain_id=target_chain;
  update chains set status='completed',turn_status='completed',current_participant_id=null,turn_expires_at=null,completed_at=now(),updated_at=now()
  where id=target_chain;
  perform public.notify_chain_viewers(target_chain, actor, 'chain_completed', 'Your Thread is complete.',
    total::text||' lives. One story.', 'chain-complete:'||target_chain::text);
end $$;
revoke all on function public.complete_chain(uuid,uuid) from public, anon, authenticated;

-- Invites friends to an active Thread (shared by pass and camera start).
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
revoke all on function public.invite_to_chain(uuid,uuid,uuid[]) from public, anon, authenticated;

-- Hold a spot while you record (10 minutes). Calling again refreshes your hold.
create or replace function public.claim_chain_slot(target_chain uuid)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare actor uuid := auth.uid(); chain chains%rowtype; result timestamptz := now() + interval '10 minutes';
begin
  select * into chain from chains where id=target_chain for update;
  if not found or chain.status <> 'active' then raise exception 'This Thread is full'; end if;
  if not public.can_view_chain(target_chain, actor) then raise exception 'Accept the Thread first' using errcode='42501'; end if;
  if exists(select 1 from chain_contributions where chain_id=target_chain and owner_id=actor) then raise exception 'You already added to this Chain'; end if;
  if public.chain_spots_left(target_chain, actor) <= 0 then raise exception 'This Thread is full'; end if;
  delete from chain_slot_claims where chain_id=target_chain and expires_at<=now();
  insert into chain_slot_claims(chain_id,user_id,expires_at) values(target_chain,actor,result)
    on conflict(chain_id,user_id) do update set expires_at=excluded.expires_at;
  return result;
end $$;

create or replace function public.contribute_chain(target_chain uuid, video_path text, poster_path text, allow_export boolean default true, capture_mode text default 'video')
returns uuid language plpgsql security definer set search_path = public as $$
declare actor uuid := auth.uid(); chain chains%rowtype; clip clip_verifications%rowtype; next_position integer; total integer; result uuid;
  actor_name text; left_after integer;
begin
  -- A retry after a dropped response: the clip is already in, return it instead of failing.
  select id into result from chain_contributions where storage_path=video_path and owner_id=actor and chain_id=target_chain;
  if found then return result; end if;
  select * into chain from chains where id=target_chain for update;
  if not found or chain.status <> 'active' then raise exception 'This Thread is full'; end if;
  if not public.can_view_chain(target_chain, actor) then raise exception 'Accept the Thread first' using errcode='42501'; end if;
  if exists(select 1 from chain_contributions where chain_id=target_chain and owner_id=actor) then raise exception 'You already added to this Chain'; end if;
  -- Your own live claim guarantees a spot; without one, a spot must be free.
  if not exists(select 1 from chain_slot_claims where chain_id=target_chain and user_id=actor and expires_at>now())
    and public.chain_spots_left(target_chain, actor) <= 0 then raise exception 'This Thread is full'; end if;
  select count(*), coalesce(max(position),0)+1 into total, next_position from chain_contributions where chain_id=target_chain;
  if total >= chain.target_count or next_position > 20 then raise exception 'This Thread is full'; end if;
  clip := public.consume_clip_reservation(actor,video_path,poster_path);
  if clip.duration_ms > 3200 then raise exception 'Clip has not been verified'; end if;
  if clip.moderation_status = 'rejected' then raise exception 'This clip can’t be shared'; end if;
  if clip.moderation_status <> 'approved' and not public.clip_sharing_allowed(actor) then
    raise exception 'Video sharing isn’t available yet' using errcode = 'P0001';
  end if;
  insert into chain_contributions(chain_id,owner_id,position,storage_path,poster_path,duration_ms,width,height,export_allowed,capture_mode)
  values(target_chain,actor,next_position,video_path,poster_path,clip.duration_ms,clip.width,clip.height,coalesce(allow_export,true),
    case when capture_mode = 'loop' then 'loop' else 'video' end) returning id into result;
  delete from chain_slot_claims where chain_id=target_chain and user_id=actor;
  update chain_participants set state='contributed',joined_at=coalesce(joined_at,now()) where chain_id=target_chain and user_id=actor;
  select display_name into actor_name from profiles where id=actor;
  if total + 1 >= chain.target_count then
    perform public.complete_chain(target_chain, actor);
  else
    update chains set updated_at=now() where id=target_chain;
    perform public.notify_chain_viewers(target_chain, actor, 'chain_grew', 'Your Thread just grew.',
      coalesce(actor_name,'Someone')||' added a little moment.', 'chain-grew:'||result::text);
    -- One spot left: a nudge to everyone invited who hasn't joined yet.
    left_after := public.chain_spots_left(target_chain);
    if left_after = 1 then
      insert into notification_outbox(recipient_id,actor_id,event_type,entity_id,title,body,data,idempotency_key)
      select p.user_id,actor,'chain_turn',target_chain,chain.title,'1 spot left. Add your 3 seconds.',
        jsonb_build_object('url','/chains/'||target_chain::text),'chain-last-spot:'||target_chain::text||':'||p.user_id::text
      from chain_participants p where p.chain_id=target_chain and p.state in ('invited','accepted')
        and not public.users_blocked(p.user_id, actor)
      on conflict(idempotency_key) do nothing;
    end if;
  end if;
  return result;
end $$;

create or replace function public.delete_chain_contribution(target_contribution uuid)
returns void language plpgsql security definer set search_path = public as $$
declare actor uuid := auth.uid(); item chain_contributions%rowtype;
begin
  if actor is null then raise exception 'Sign in required' using errcode='42501'; end if;
  select * into item from chain_contributions where id=target_contribution and owner_id=actor;
  if not found then raise exception 'Moment unavailable' using errcode='42501'; end if;
  perform 1 from chains where id=item.chain_id for update;
  delete from chain_contributions where id=item.id;
  -- Still in the Thread and still watching; free to add a new moment while it's open.
  update chain_participants set state='accepted' where chain_id=item.chain_id and user_id=actor;
  update chains set updated_at=now() where id=item.chain_id;
end $$;

-- Pass to several friends at once.
create or replace function public.pass_chain_many(target_chain uuid, friend_ids uuid[])
returns integer language plpgsql security definer set search_path = public as $$
declare actor uuid := auth.uid(); chain chains%rowtype;
begin
  select * into chain from chains where id=target_chain for update;
  if not found or chain.status <> 'active' then raise exception 'This Thread is full'; end if;
  if actor <> chain.creator_id and not exists(select 1 from chain_contributions where chain_id=target_chain and owner_id=actor) then
    raise exception 'Add your moment first' using errcode='42501';
  end if;
  return public.invite_to_chain(target_chain, actor, friend_ids);
end $$;

-- Older app versions pass to one friend.
create or replace function public.pass_chain(target_chain uuid, next_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin perform public.pass_chain_many(target_chain, array[next_user]); end $$;

-- An invited friend joins to watch (and add while a spot is left).
create or replace function public.accept_chain_turn(target_chain uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update chain_participants p set state='accepted',joined_at=coalesce(p.joined_at,now())
  from chains c
  where p.chain_id=target_chain and p.user_id=auth.uid() and p.state='invited' and c.id=p.chain_id and c.status='active'
    and exists(select 1 from chain_invites i where i.chain_id=target_chain and i.recipient_id=auth.uid() and i.status='pending' and i.expires_at>now());
  if not found then raise exception 'This invite has closed' using errcode='42501'; end if;
  update chain_invites set status='accepted',accepted_by=auth.uid() where chain_id=target_chain and recipient_id=auth.uid() and status='pending';
end $$;

create or replace function public.decline_chain(target_chain uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update chain_participants set state='declined' where chain_id=target_chain and user_id=auth.uid() and state='invited';
  if not found then raise exception 'Chain unavailable' using errcode='42501'; end if;
  update chain_invites set status='declined' where chain_id=target_chain and recipient_id=auth.uid() and status='pending';
end $$;

-- Self start: 5 spots, you add first.
create or replace function public.create_chain(prompt text, chain_title text, recording_instruction text, desired_count integer default 5)
returns uuid language plpgsql security definer set search_path = public as $$
declare actor uuid := auth.uid(); result uuid;
begin
  if actor is null then raise exception 'Sign in required' using errcode='42501'; end if;
  if prompt not in ('life_lately','in_motion','pass_the_phone','fit_check','no_context','one_good_thing','right_now','same_energy','make_me_laugh','gym_check','college_life','my_pov','custom') then raise exception 'Invalid Chain prompt'; end if;
  perform public.chain_rate_check(actor, 'thread', 30);
  insert into chains(creator_id,prompt_key,title,instruction,target_count,start_mode,current_participant_id,turn_status,turn_expires_at)
  values(actor,prompt,left(btrim(chain_title),80),left(btrim(recording_instruction),240),5,'self',null,'ready_to_pass',null)
  returning id into result;
  insert into chain_participants(chain_id,user_id,invited_by,state,joined_at) values(result,actor,actor,'accepted',now());
  return result;
end $$;

-- Group start: a named Thread; friends added here are members right away.
create or replace function public.create_group_chain(chain_title text, desired_count integer, member_ids uuid[] default '{}')
returns uuid language plpgsql security definer set search_path = public as $$
declare actor uuid := auth.uid(); result uuid; slots integer := case when desired_count = 10 then 10 else 5 end;
  members uuid[]; actor_name text;
begin
  if actor is null then raise exception 'Sign in required' using errcode='42501'; end if;
  if char_length(btrim(coalesce(chain_title,''))) = 0 then raise exception 'Name your group'; end if;
  select coalesce(array_agg(distinct m),'{}') into members from unnest(coalesce(member_ids,'{}')) m where m is not null and m <> actor;
  if cardinality(members) > slots - 1 then raise exception 'Too many people for this Thread'; end if;
  perform public.chain_rate_check(actor, 'thread', 30);
  if exists(select 1 from unnest(members) m where not public.are_friends(actor,m) or public.users_blocked(actor,m)) then
    raise exception 'You can only add your friends';
  end if;
  insert into chains(creator_id,prompt_key,title,instruction,target_count,start_mode,current_participant_id,turn_status,turn_expires_at)
  values(actor,'custom',left(btrim(chain_title),80),'Add 3 seconds of your life.',slots,'group',null,'ready_to_pass',null)
  returning id into result;
  insert into chain_participants(chain_id,user_id,invited_by,state,joined_at) values(result,actor,actor,'accepted',now());
  insert into chain_participants(chain_id,user_id,invited_by,state,joined_at) select result,m,actor,'accepted',now() from unnest(members) m;
  select display_name into actor_name from profiles where id=actor;
  insert into notification_outbox(recipient_id,actor_id,event_type,entity_id,title,body,data,idempotency_key)
  select m,actor,'chain_invite',result,left(btrim(chain_title),80),coalesce(actor_name,'A friend')||' added you. Add your 3 seconds.',
    jsonb_build_object('url','/chains/'||result::text),'chain-added:'||result::text||':'||m::text
  from unnest(members) m on conflict(idempotency_key) do nothing;
  return result;
end $$;

-- Link invites: join to watch; adding follows the same spots.
create or replace function public.accept_chain_invite(raw_token text)
returns uuid language plpgsql security definer set search_path = public as $$
declare invite chain_invites%rowtype; chain chains%rowtype; actor uuid:=auth.uid(); actor_name text;
begin
  if actor is null then raise exception 'Sign in required' using errcode='42501'; end if;
  select * into invite from chain_invites where token_hash=encode(extensions.digest(raw_token,'sha256'),'hex') for update;
  if not found or invite.status<>'pending' or invite.expires_at<=now() then raise exception 'Chain invite unavailable'; end if;
  select * into chain from chains where id=invite.chain_id for update;
  if chain.status<>'active' then raise exception 'This Thread is full'; end if;
  if public.users_blocked(invite.inviter_id,actor) then raise exception 'Chain invite unavailable'; end if;
  if exists(select 1 from chain_contributions where chain_id=chain.id and owner_id=actor) then raise exception 'You already contributed'; end if;
  if public.chain_spots_left(chain.id) <= 0 then raise exception 'This Thread is full'; end if;
  update chain_invites set status='accepted',accepted_by=actor where id=invite.id;
  insert into chain_participants(chain_id,user_id,invited_by,state,joined_at) values(chain.id,actor,invite.inviter_id,'accepted',now())
    on conflict(chain_id,user_id) do update set state=case when chain_participants.state='contributed' then 'contributed' else 'accepted' end,
      joined_at=coalesce(chain_participants.joined_at,now());
  select display_name into actor_name from profiles where id=actor;
  insert into notification_outbox(recipient_id,actor_id,event_type,entity_id,title,body,data,idempotency_key)
  values(invite.inviter_id,actor,'chain_accepted',chain.id,'Jello Thread',coalesce(actor_name,'Someone')||' joined your Thread.',jsonb_build_object('url','/chains/'||chain.id::text),'chain-accepted:'||invite.id::text)
  on conflict(idempotency_key) do nothing;
  return chain.id;
end $$;

-- Camera send: your clip starts a Thread with the friends you picked.
--   1 friend -> self start (5 spots), they're invited. 2-9 -> group start (5 up to 4 friends, else 10), members.
create or replace function public.start_thread_with_clip(video_path text, poster_path text, friend_ids uuid[], chain_title text,
  allow_export boolean default true, capture_mode text default 'video')
returns uuid language plpgsql security definer set search_path = public as $$
declare actor uuid := auth.uid(); members uuid[]; total integer; slots integer; mode text; result uuid; clip clip_verifications%rowtype;
  actor_name text; title text;
begin
  if actor is null then raise exception 'Sign in required' using errcode='42501'; end if;
  -- A retry after a dropped response: this clip already started a Thread, return that one.
  select chain_id into result from chain_contributions where storage_path=video_path and owner_id=actor;
  if found then return result; end if;
  select coalesce(array_agg(distinct m),'{}') into members from unnest(coalesce(friend_ids,'{}')) m where m is not null and m <> actor;
  total := cardinality(members);
  if total = 0 then raise exception 'Choose who to send it to'; end if;
  if total > 9 then raise exception 'Too many people for this Thread'; end if;
  if exists(select 1 from unnest(members) m where not public.are_friends(actor,m) or public.users_blocked(actor,m)) then
    raise exception 'You can only add your friends';
  end if;
  perform public.chain_rate_check(actor, 'thread', 30);
  mode := case when total = 1 then 'self' else 'group' end;
  slots := case when total <= 4 then 5 else 10 end;
  title := left(coalesce(nullif(btrim(chain_title),''),'Our Thread'),80);
  clip := public.consume_clip_reservation(actor,video_path,poster_path);
  if clip.duration_ms > 3200 then raise exception 'Clip has not been verified'; end if;
  if clip.moderation_status = 'rejected' then raise exception 'This clip can’t be shared'; end if;
  if clip.moderation_status <> 'approved' and not public.clip_sharing_allowed(actor) then
    raise exception 'Video sharing isn’t available yet' using errcode = 'P0001';
  end if;
  insert into chains(creator_id,prompt_key,title,instruction,target_count,start_mode,current_participant_id,turn_status,turn_expires_at)
  values(actor,'custom',title,'Add 3 seconds of your life.',slots,mode,null,'ready_to_pass',null) returning id into result;
  insert into chain_participants(chain_id,user_id,invited_by,state,joined_at) values(result,actor,actor,'contributed',now());
  insert into chain_contributions(chain_id,owner_id,position,storage_path,poster_path,duration_ms,width,height,export_allowed,capture_mode)
  values(result,actor,1,video_path,poster_path,clip.duration_ms,clip.width,clip.height,coalesce(allow_export,true),
    case when capture_mode = 'loop' then 'loop' else 'video' end);
  if mode = 'self' then
    perform public.invite_to_chain(result, actor, members);
  else
    select display_name into actor_name from profiles where id=actor;
    insert into chain_participants(chain_id,user_id,invited_by,state,joined_at) select result,m,actor,'accepted',now() from unnest(members) m;
    insert into notification_outbox(recipient_id,actor_id,event_type,entity_id,title,body,data,idempotency_key)
    select m,actor,'chain_invite',result,title,coalesce(actor_name,'A friend')||' started a Thread with you. Add your 3 seconds.',
      jsonb_build_object('url','/chains/'||result::text),'chain-added:'||result::text||':'||m::text
    from unnest(members) m on conflict(idempotency_key) do nothing;
  end if;
  return result;
end $$;

-- The album, plus what the app needs to show spots: spots_left, open_invites, my_claim_expires_at,
-- my_state, invite_open (your invitation can still be accepted).
create or replace function public.get_chain(target_chain uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when public.is_chain_member(target_chain,auth.uid()) then jsonb_build_object(
    'id',c.id,'creator_id',c.creator_id,'creator_name',creator.display_name,'prompt_key',c.prompt_key,'title',c.title,
    'instruction',c.instruction,'target_count',c.target_count,'status',c.status,'start_mode',c.start_mode,
    'can_view',v.allowed,'turn_status',c.turn_status,'current_participant_id',null,'current_participant_name',null,'turn_expires_at',null,
    'spots_left',public.chain_spots_left(c.id),
    'open_invites',public.chain_open_invites(c.id),
    'my_claim_expires_at',(select k.expires_at from public.chain_slot_claims k where k.chain_id=c.id and k.user_id=auth.uid() and k.expires_at>now()),
    'my_state',(select p.state from public.chain_participants p where p.chain_id=c.id and p.user_id=auth.uid()),
    'invite_open',exists(select 1 from public.chain_invites i where i.chain_id=c.id and i.recipient_id=auth.uid() and i.status='pending' and i.expires_at>now()),
    'passed_by_name',(select pb.display_name from public.chain_participants me join public.profiles pb on pb.id=me.invited_by
      where me.chain_id=c.id and me.user_id=auth.uid() and me.invited_by<>auth.uid()),
    'contribution_count',(select count(*) from public.chain_contributions x where x.chain_id=c.id),
    'my_position',(select x.position from public.chain_contributions x where x.chain_id=c.id and x.owner_id=auth.uid()),
    'is_last_contributor',exists(select 1 from public.chain_contributions x where x.chain_id=c.id and x.owner_id=auth.uid()
      and x.position=(select max(position) from public.chain_contributions y where y.chain_id=c.id)),
    'created_at',c.created_at,'completed_at',c.completed_at,
    'participants',coalesce((select jsonb_agg(jsonb_build_object('user_id',p.user_id,'display_name',pr.display_name,'avatar_path',pr.avatar_path,'state',p.state,'invited_by',p.invited_by) order by p.created_at)
      from public.chain_participants p join public.profiles pr on pr.id=p.user_id
      where p.chain_id=c.id and not public.users_blocked(auth.uid(),p.user_id)
        and (p.user_id=auth.uid() or (v.allowed and (p.state in ('accepted','contributed') or p.invited_by=auth.uid())))),'[]'::jsonb),
    'contributions',case when v.allowed then coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'owner_id',x.owner_id,'display_name',pr.display_name,
        'avatar_path',pr.avatar_path,'position',x.position,'storage_path',x.storage_path,'poster_path',x.poster_path,'duration_ms',x.duration_ms,
        'width',x.width,'height',x.height,'capture_mode',x.capture_mode,'export_allowed',x.export_allowed,
        'exportable',x.owner_id=auth.uid() or x.export_allowed,'created_at',x.created_at,
        'reactions',(select jsonb_build_object(
          'heart',count(*) filter (where r.kind='heart'),'laugh',count(*) filter (where r.kind='laugh'),'fire',count(*) filter (where r.kind='fire'),
          'mine',max(r.kind) filter (where r.user_id=auth.uid()))
          from public.chain_reactions r where r.contribution_id=x.id and not public.users_blocked(auth.uid(),r.user_id))) order by x.position)
      from public.chain_contributions x join public.profiles pr on pr.id=x.owner_id
      where x.chain_id=c.id and not public.users_blocked(auth.uid(),x.owner_id)),'[]'::jsonb) else '[]'::jsonb end
  ) end
  from public.chains c join public.profiles creator on creator.id=c.creator_id
  cross join lateral (select public.can_view_chain(c.id, auth.uid()) as allowed) v
  where c.id=target_chain;
$$;

-- The feed, with whether you can add right now (the camera only offers those).
drop function if exists public.list_my_chains();
create function public.list_my_chains()
returns table(id uuid,title text,status text,turn_status text,current_participant_id uuid,contribution_count bigint,target_count smallint,
  cover_path text,cover_mode text,created_at timestamptz,updated_at timestamptz,i_added boolean,spots_left integer,can_add boolean,invited boolean)
language sql stable security definer set search_path = '' as $$
  select c.id,c.title,c.status,c.turn_status,null::uuid,
    (select count(*) from public.chain_contributions x where x.chain_id=c.id),c.target_count,
    cover.poster_path,cover.capture_mode,c.created_at,c.updated_at,
    mine.added, s.spots,
    c.status='active' and public.can_view_chain(c.id,auth.uid()) and not mine.added
      and (s.spots > 0 or exists(select 1 from public.chain_slot_claims k where k.chain_id=c.id and k.user_id=auth.uid() and k.expires_at>now())),
    exists(select 1 from public.chain_participants p where p.chain_id=c.id and p.user_id=auth.uid() and p.state='invited')
  from (
    select p.chain_id as id from public.chain_participants p where p.user_id = auth.uid()
    union
    select c0.id from public.chains c0 where c0.creator_id = auth.uid()
  ) member
  join public.chains c on c.id = member.id
  cross join lateral (select exists(select 1 from public.chain_contributions x where x.chain_id=c.id and x.owner_id=auth.uid()) as added) mine
  cross join lateral (select public.chain_spots_left(c.id, auth.uid()) as spots) s
  left join lateral (select x.poster_path,x.capture_mode from public.chain_contributions x
    where x.chain_id=c.id and public.can_view_chain(c.id,auth.uid()) and not public.users_blocked(auth.uid(),x.owner_id)
    order by x.position desc limit 1) cover on true
  order by c.updated_at desc limit 50;
$$;

revoke all on function public.get_chain(uuid), public.list_my_chains(), public.claim_chain_slot(uuid), public.contribute_chain(uuid,text,text,boolean,text),
  public.delete_chain_contribution(uuid), public.pass_chain_many(uuid,uuid[]), public.pass_chain(uuid,uuid), public.accept_chain_turn(uuid),
  public.decline_chain(uuid), public.create_chain(text,text,text,integer), public.create_group_chain(text,integer,uuid[]),
  public.accept_chain_invite(text), public.start_thread_with_clip(text,text,uuid[],text,boolean,text) from public, anon;
grant execute on function public.get_chain(uuid), public.list_my_chains(), public.claim_chain_slot(uuid), public.contribute_chain(uuid,text,text,boolean,text),
  public.delete_chain_contribution(uuid), public.pass_chain_many(uuid,uuid[]), public.pass_chain(uuid,uuid), public.accept_chain_turn(uuid),
  public.decline_chain(uuid), public.create_chain(text,text,text,integer), public.create_group_chain(text,integer,uuid[]),
  public.accept_chain_invite(text), public.start_thread_with_clip(text,text,uuid[],text,boolean,text) to authenticated;
