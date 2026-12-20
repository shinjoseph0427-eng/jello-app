-- Jello Chain: private, sequential 3-second video relays.
-- Additive only. Reuses verified clips, private storage, friendships and notification outbox.
-- Mystery: until a Thread is revealed (completed), members only see their own clip, the count,
-- and who passed it to them. Clips follow the same tester gate as every other video.

create table public.chains (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  prompt_key text not null check (prompt_key in ('right_now','pass_the_phone','fit_check','gym_check','college_life','no_context','my_pov','custom')),
  title text not null check (char_length(title) between 1 and 80),
  instruction text not null check (char_length(instruction) between 1 and 240),
  target_count smallint not null default 5 check (target_count in (5,10)),
  status text not null default 'active' check (status in ('active','completed','ended')),
  current_participant_id uuid references public.profiles(id) on delete set null,
  turn_status text not null default 'waiting' check (turn_status in ('waiting','ready_to_pass','declined','expired','completed')),
  turn_expires_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index chains_creator_created on public.chains(creator_id, created_at desc);
create index chains_current_turn on public.chains(current_participant_id, turn_expires_at) where status = 'active';

create table public.chain_participants (
  chain_id uuid not null references public.chains(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  invited_by uuid references public.profiles(id) on delete set null,
  state text not null default 'invited' check (state in ('invited','accepted','contributed','declined','expired')),
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  primary key(chain_id, user_id)
);

create table public.chain_contributions (
  id uuid primary key default gen_random_uuid(),
  chain_id uuid not null references public.chains(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  position smallint not null check (position between 1 and 20),
  storage_path text not null unique,
  poster_path text not null,
  duration_ms integer not null check (duration_ms between 1 and 3200),
  width integer not null check (width between 1 and 10000),
  height integer not null check (height between 1 and 10000),
  export_allowed boolean not null default true,
  created_at timestamptz not null default now(),
  unique(chain_id, position),
  unique(chain_id, owner_id)
);
create index chain_contributions_chain_position on public.chain_contributions(chain_id, position);

create table public.chain_invites (
  id uuid primary key default gen_random_uuid(),
  chain_id uuid not null references public.chains(id) on delete cascade,
  inviter_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid references public.profiles(id) on delete cascade,
  token_hash text unique,
  status text not null default 'pending' check (status in ('pending','accepted','declined','expired','revoked')),
  expires_at timestamptz not null default now() + interval '24 hours',
  accepted_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index chain_invites_chain_status on public.chain_invites(chain_id, status);

alter table public.chains enable row level security;
alter table public.chain_participants enable row level security;
alter table public.chain_contributions enable row level security;
alter table public.chain_invites enable row level security;
revoke all on public.chains, public.chain_participants, public.chain_contributions, public.chain_invites from anon, authenticated;

alter table public.notification_outbox drop constraint if exists notification_outbox_event_type_check;
alter table public.notification_outbox add constraint notification_outbox_event_type_check check (
  event_type in ('friend_request','friend_accepted','moment_received','moment_completed','reaction',
    'public_approval_requested','moment_published','nudge','group_added','together_invite',
    'together_contribution','same_moment','clip_reply','rewind_ready','chain_invite','chain_turn','chain_accepted','chain_completed')
);

create or replace function public.notification_category(event text)
returns text language sql immutable set search_path = '' as $$
  select case
    when event in ('friend_request','friend_accepted') then 'friends'
    when event = 'group_added' then 'groups'
    when event in ('moment_received','moment_completed','together_invite','together_contribution','chain_invite','chain_turn','chain_accepted','chain_completed') then 'together'
    when event = 'same_moment' then 'same_moment'
    when event = 'clip_reply' then 'replies'
    when event = 'reaction' then 'reactions'
    when event = 'rewind_ready' then 'rewind'
    when event = 'nudge' then 'nudges'
    else null end;
$$;

create or replace function public.is_chain_member(target_chain uuid, target_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.chains c where c.id = target_chain and c.creator_id = target_user)
    or exists(select 1 from public.chain_participants p where p.chain_id = target_chain and p.user_id = target_user);
$$;
revoke all on function public.is_chain_member(uuid,uuid) from public, anon, authenticated;

create or replace function public.create_chain(prompt text, chain_title text, recording_instruction text, desired_count integer default 5)
returns uuid language plpgsql security definer set search_path = public as $$
declare actor uuid := auth.uid(); result uuid;
begin
  if actor is null then raise exception 'Sign in required' using errcode='42501'; end if;
  if prompt not in ('right_now','pass_the_phone','fit_check','gym_check','college_life','no_context','my_pov','custom') then raise exception 'Invalid Chain prompt'; end if;
  insert into chains(creator_id,prompt_key,title,instruction,target_count,current_participant_id,turn_expires_at)
  values(actor,prompt,left(btrim(chain_title),80),left(btrim(recording_instruction),240),case when desired_count=10 then 10 else 5 end,actor,now()+interval '12 hours')
  returning id into result;
  insert into chain_participants(chain_id,user_id,invited_by,state,joined_at) values(result,actor,actor,'accepted',now());
  return result;
end $$;

create or replace function public.contribute_chain(target_chain uuid, video_path text, poster_path text, allow_export boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare actor uuid := auth.uid(); chain chains%rowtype; clip clip_verifications%rowtype; next_position integer; result uuid;
begin
  select * into chain from chains where id=target_chain for update;
  if not found or chain.status <> 'active' then raise exception 'Chain unavailable'; end if;
  if chain.current_participant_id <> actor or chain.turn_status <> 'waiting' then raise exception 'It is not your turn' using errcode='42501'; end if;
  if chain.turn_expires_at <= now() then
    update chains set current_participant_id=null,turn_status='expired',updated_at=now() where id=target_chain;
    update chain_participants set state='expired' where chain_id=target_chain and user_id=actor and state='invited';
    raise exception 'This Chain turn expired';
  end if;
  if exists(select 1 from chain_contributions where chain_id=target_chain and owner_id=actor) then raise exception 'You already added to this Chain'; end if;
  clip := public.consume_clip_reservation(actor,video_path,poster_path);
  if clip.duration_ms > 3200 then raise exception 'Clip has not been verified'; end if;
  if clip.moderation_status = 'rejected' then raise exception 'This clip can’t be shared'; end if;
  if clip.moderation_status <> 'approved' and not public.clip_sharing_allowed(actor) then
    raise exception 'Video sharing isn’t available yet' using errcode = 'P0001';
  end if;
  select coalesce(max(position),0)+1 into next_position from chain_contributions where chain_id=target_chain;
  if next_position > 20 then raise exception 'This Chain is full'; end if;
  insert into chain_contributions(chain_id,owner_id,position,storage_path,poster_path,duration_ms,width,height,export_allowed)
  values(target_chain,actor,next_position,video_path,poster_path,clip.duration_ms,clip.width,clip.height,coalesce(allow_export,true)) returning id into result;
  update chain_participants set state='contributed',joined_at=coalesce(joined_at,now()) where chain_id=target_chain and user_id=actor;
  if next_position >= chain.target_count then
    -- Last slot filled: the Thread reveals itself to everyone who took part.
    update chains set status='completed',turn_status='completed',current_participant_id=null,turn_expires_at=null,completed_at=now(),updated_at=now() where id=target_chain;
    insert into notification_outbox(recipient_id,actor_id,event_type,entity_id,title,body,data,idempotency_key)
    select distinct x.owner_id,actor,'chain_completed',target_chain,'Jello Thread','Your Thread is revealed. See where your 3 seconds went.',jsonb_build_object('url','/chains/'||target_chain::text),'chain-complete:'||target_chain::text||':'||x.owner_id::text
    from chain_contributions x where x.chain_id=target_chain and x.owner_id<>actor
    on conflict(idempotency_key) do nothing;
  else
    update chains set current_participant_id=null,turn_status='ready_to_pass',turn_expires_at=null,updated_at=now() where id=target_chain;
  end if;
  return result;
end $$;

create or replace function public.pass_chain(target_chain uuid, next_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare actor uuid:=auth.uid(); chain chains%rowtype; actor_name text;
begin
  select * into chain from chains where id=target_chain for update;
  if not found or chain.status <> 'active' then raise exception 'Chain unavailable'; end if;
  if chain.current_participant_id is not null and chain.turn_expires_at > now() then raise exception 'This Chain already has an active turn'; end if;
  if actor <> chain.creator_id and not exists(select 1 from chain_contributions where chain_id=target_chain and owner_id=actor and position=(select max(position) from chain_contributions where chain_id=target_chain)) then raise exception 'Only the last contributor can pass this Chain' using errcode='42501'; end if;
  if not public.are_friends(actor,next_user) or public.users_blocked(actor,next_user) then raise exception 'You can only pass to a friend'; end if;
  if exists(select 1 from chain_contributions where chain_id=target_chain and owner_id=next_user) then raise exception 'That friend already contributed'; end if;
  update chain_participants set state='expired' where chain_id=target_chain and user_id=chain.current_participant_id and state='invited';
  insert into chain_participants(chain_id,user_id,invited_by,state) values(target_chain,next_user,actor,'invited')
    on conflict(chain_id,user_id) do update set invited_by=excluded.invited_by,state='invited';
  insert into chain_invites(chain_id,inviter_id,recipient_id) values(target_chain,actor,next_user);
  update chains set current_participant_id=next_user,turn_status='waiting',turn_expires_at=now()+interval '12 hours',updated_at=now() where id=target_chain;
  select display_name into actor_name from profiles where id=actor;
  insert into notification_outbox(recipient_id,actor_id,event_type,entity_id,title,body,data,idempotency_key)
  values(next_user,actor,'chain_turn',target_chain,'Jello Thread','You’re next. '||coalesce(actor_name,'A friend')||' passed you a Thread.',jsonb_build_object('url','/chains/'||target_chain::text),'chain-turn:'||target_chain::text||':'||next_user::text)
  on conflict(idempotency_key) do nothing;
end $$;

create or replace function public.decline_chain(target_chain uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update chains set current_participant_id=null,turn_status='declined',turn_expires_at=null,updated_at=now()
  where id=target_chain and status='active' and current_participant_id=auth.uid();
  if not found then raise exception 'Chain unavailable' using errcode='42501'; end if;
  update chain_participants set state='declined' where chain_id=target_chain and user_id=auth.uid();
  update chain_invites set status='declined' where chain_id=target_chain and recipient_id=auth.uid() and status='pending';
end $$;

create or replace function public.finish_chain(target_chain uuid)
returns void language plpgsql security definer set search_path = public as $$
declare chain chains%rowtype; contributor uuid;
begin
  select * into chain from chains where id=target_chain for update;
  if not found or chain.creator_id<>auth.uid() then raise exception 'Chain unavailable' using errcode='42501'; end if;
  if (select count(*) from chain_contributions where chain_id=target_chain)<2 then raise exception 'A Chain needs at least 2 clips'; end if;
  update chains set status='completed',turn_status='completed',current_participant_id=null,turn_expires_at=null,completed_at=now(),updated_at=now() where id=target_chain;
  for contributor in select distinct owner_id from chain_contributions where chain_id=target_chain and owner_id<>auth.uid() loop
    insert into notification_outbox(recipient_id,actor_id,event_type,entity_id,title,body,data,idempotency_key)
    values(contributor,auth.uid(),'chain_completed',target_chain,'Jello Thread','Your Thread is revealed. See where your 3 seconds went.',jsonb_build_object('url','/chains/'||target_chain::text),'chain-complete:'||target_chain::text||':'||contributor::text)
    on conflict(idempotency_key) do nothing;
  end loop;
end $$;

create or replace function public.get_chain(target_chain uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when public.is_chain_member(target_chain,auth.uid()) then jsonb_build_object(
    'id',c.id,'creator_id',c.creator_id,'creator_name',creator.display_name,'prompt_key',c.prompt_key,'title',c.title,
    'instruction',c.instruction,'target_count',c.target_count,'status',c.status,'revealed',c.status='completed','turn_status',
    case when c.status='active' and c.turn_status='waiting' and c.turn_expires_at<=now() then 'expired' else c.turn_status end,
    'current_participant_id',c.current_participant_id,
    -- Only the person holding the turn and the person who passed it know who has it.
    'current_participant_name',case when c.status='completed' or c.current_participant_id=auth.uid()
      or exists(select 1 from public.chain_participants hp where hp.chain_id=c.id and hp.user_id=c.current_participant_id and hp.invited_by=auth.uid())
      then current.display_name end,
    'passed_by_name',(select pb.display_name from public.chain_participants me join public.profiles pb on pb.id=me.invited_by
      where me.chain_id=c.id and me.user_id=auth.uid() and me.invited_by<>auth.uid()),
    'contribution_count',(select count(*) from public.chain_contributions x where x.chain_id=c.id),
    'my_position',(select x.position from public.chain_contributions x where x.chain_id=c.id and x.owner_id=auth.uid()),
    'is_last_contributor',exists(select 1 from public.chain_contributions x where x.chain_id=c.id and x.owner_id=auth.uid()
      and x.position=(select max(position) from public.chain_contributions y where y.chain_id=c.id)),
    'turn_expires_at',c.turn_expires_at,'created_at',c.created_at,'completed_at',c.completed_at,
    'participants',coalesce((select jsonb_agg(jsonb_build_object('user_id',p.user_id,'display_name',pr.display_name,'avatar_path',pr.avatar_path,'state',p.state,'invited_by',p.invited_by) order by p.created_at)
      from public.chain_participants p join public.profiles pr on pr.id=p.user_id
      where p.chain_id=c.id and (c.status='completed' or p.user_id=auth.uid())
        and not public.users_blocked(auth.uid(),p.user_id)),'[]'::jsonb),
    'contributions',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'owner_id',x.owner_id,'display_name',pr.display_name,'position',x.position,'storage_path',x.storage_path,'poster_path',x.poster_path,'duration_ms',x.duration_ms,'width',x.width,'height',x.height,'exportable',x.owner_id=auth.uid() or x.export_allowed,'created_at',x.created_at) order by x.position)
      from public.chain_contributions x join public.profiles pr on pr.id=x.owner_id
      where x.chain_id=c.id and (c.status='completed' or x.owner_id=auth.uid())
        and not public.users_blocked(auth.uid(),x.owner_id)),'[]'::jsonb)
  ) end from public.chains c join public.profiles creator on creator.id=c.creator_id left join public.profiles current on current.id=c.current_participant_id where c.id=target_chain;
$$;

create or replace function public.list_my_chains()
returns table(id uuid,title text,status text,turn_status text,current_participant_id uuid,contribution_count bigint,cover_path text,updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id,c.title,c.status,case when c.status='active' and c.turn_status='waiting' and c.turn_expires_at<=now() then 'expired' else c.turn_status end,c.current_participant_id,
    (select count(*) from public.chain_contributions x where x.chain_id=c.id),
    (select x.poster_path from public.chain_contributions x where x.chain_id=c.id
      and (c.status='completed' or x.owner_id=auth.uid()) and not public.users_blocked(auth.uid(),x.owner_id)
      order by x.position desc limit 1),c.updated_at
  from public.chains c where public.is_chain_member(c.id,auth.uid()) order by c.updated_at desc limit 50;
$$;

create or replace function public.create_chain_invite(target_chain uuid)
returns text language plpgsql security definer set search_path = public as $$
declare raw_token text; actor uuid:=auth.uid(); chain chains%rowtype;
begin
  select * into chain from chains where id=target_chain for update;
  if not found or chain.status<>'active' or not public.is_chain_member(target_chain,actor) then raise exception 'Chain unavailable' using errcode='42501'; end if;
  raw_token:=encode(gen_random_bytes(24),'hex');
  insert into chain_invites(chain_id,inviter_id,token_hash,expires_at) values(target_chain,actor,encode(extensions.digest(raw_token,'sha256'),'hex'),now()+interval '7 days');
  return raw_token;
end $$;

create or replace function public.get_chain_invite(raw_token text)
returns table(chain_id uuid,chain_title text,prompt_key text,instruction text,inviter_name text,expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id,c.title,c.prompt_key,c.instruction,p.display_name,i.expires_at
  from public.chain_invites i join public.chains c on c.id=i.chain_id join public.profiles p on p.id=i.inviter_id
  where i.token_hash=encode(extensions.digest(raw_token,'sha256'),'hex') and i.status='pending' and i.expires_at>now() and c.status='active' limit 1;
$$;

create or replace function public.accept_chain_invite(raw_token text)
returns uuid language plpgsql security definer set search_path = public as $$
declare invite chain_invites%rowtype; chain chains%rowtype; actor uuid:=auth.uid(); actor_name text;
begin
  if actor is null then raise exception 'Sign in required' using errcode='42501'; end if;
  select * into invite from chain_invites where token_hash=encode(extensions.digest(raw_token,'sha256'),'hex') for update;
  if not found or invite.status<>'pending' or invite.expires_at<=now() then raise exception 'Chain invite unavailable'; end if;
  select * into chain from chains where id=invite.chain_id for update;
  if chain.status<>'active' or public.users_blocked(invite.inviter_id,actor) then raise exception 'Chain invite unavailable'; end if;
  if exists(select 1 from chain_contributions where chain_id=chain.id and owner_id=actor) then raise exception 'You already contributed'; end if;
  update chain_invites set status='accepted',accepted_by=actor where id=invite.id;
  insert into chain_participants(chain_id,user_id,invited_by,state,joined_at) values(chain.id,actor,invite.inviter_id,'accepted',now())
    on conflict(chain_id,user_id) do update set state='accepted',joined_at=coalesce(chain_participants.joined_at,now());
  if chain.current_participant_id is null or chain.turn_expires_at<=now() then
    update chains set current_participant_id=actor,turn_status='waiting',turn_expires_at=now()+interval '12 hours',updated_at=now() where id=chain.id;
  end if;
  select display_name into actor_name from profiles where id=actor;
  insert into notification_outbox(recipient_id,actor_id,event_type,entity_id,title,body,data,idempotency_key)
  values(invite.inviter_id,actor,'chain_accepted',chain.id,'Jello Thread','Their 3 seconds are in. Pass the Thread to keep it going.',jsonb_build_object('url','/chains/'||chain.id::text),'chain-accepted:'||invite.id::text)
  on conflict(idempotency_key) do nothing;
  return chain.id;
end $$;

-- Storage: Thread clips are readable by members only after the reveal (owners always).
create or replace function public.can_read_clip(object_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.group_posts p
    join public.group_members m on m.group_id = p.group_id and m.user_id = (select auth.uid())
    where (p.storage_path = object_name or p.poster_path = object_name)
      and not public.users_blocked((select auth.uid()), p.owner_id)
  ) or exists (
    select 1 from public.together_contributions c
    join public.together_participants tp on tp.session_id = c.session_id and tp.user_id = (select auth.uid())
    where (c.storage_path = object_name or c.poster_path = object_name)
      and not public.users_blocked((select auth.uid()), c.owner_id)
  ) or exists (
    select 1 from public.chain_contributions x join public.chains ch on ch.id = x.chain_id
    where (x.storage_path = object_name or x.poster_path = object_name)
      and ch.status = 'completed' and public.is_chain_member(ch.id, (select auth.uid()))
      and not public.users_blocked((select auth.uid()), x.owner_id)
  ) or (
    split_part(object_name, '/', 1) = (select auth.uid())::text
  );
$$;
revoke all on function public.can_read_clip(text) from public, anon;
grant execute on function public.can_read_clip(text) to authenticated;

-- Reports: revealed Thread clips can be reported like other shared media.
alter table public.reports add column if not exists chain_contribution_id uuid references public.chain_contributions(id) on delete set null;
create or replace function public.report_shared_media(target_kind text, target_id uuid, report_reason text, report_details text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare target_user uuid; report_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if report_reason not in ('nudity','harassment','violence','impersonation','spam','other') then raise exception 'Invalid report reason'; end if;
  if target_kind = 'group_post' then
    select p.owner_id into target_user from public.group_posts p where p.id = target_id and public.is_group_member(p.group_id, auth.uid());
  elsif target_kind = 'together' then
    select c.owner_id into target_user from public.together_contributions c
    where c.id = target_id and public.is_together_participant(c.session_id, auth.uid());
  elsif target_kind = 'chain' then
    select x.owner_id into target_user from public.chain_contributions x join public.chains ch on ch.id = x.chain_id
    where x.id = target_id and ch.status = 'completed' and public.is_chain_member(ch.id, auth.uid());
  else
    raise exception 'Invalid report target';
  end if;
  if target_user is null or target_user = auth.uid() then raise exception 'Not found'; end if;
  insert into public.reports(reporter_id, reported_user_id, reason, details, group_post_id, together_contribution_id, chain_contribution_id)
  values (auth.uid(), target_user, report_reason, nullif(trim(report_details), ''),
    case when target_kind = 'group_post' then target_id end, case when target_kind = 'together' then target_id end,
    case when target_kind = 'chain' then target_id end)
  returning id into report_id;
  return report_id;
end $$;

revoke all on function public.create_chain(text,text,text,integer), public.contribute_chain(uuid,text,text,boolean),
  public.pass_chain(uuid,uuid), public.decline_chain(uuid), public.finish_chain(uuid), public.get_chain(uuid), public.list_my_chains(),
  public.create_chain_invite(uuid), public.get_chain_invite(text), public.accept_chain_invite(text) from public;
grant execute on function public.create_chain(text,text,text,integer), public.contribute_chain(uuid,text,text,boolean),
  public.pass_chain(uuid,uuid), public.decline_chain(uuid), public.finish_chain(uuid), public.get_chain(uuid), public.list_my_chains(),
  public.create_chain_invite(uuid), public.accept_chain_invite(text) to authenticated;
grant execute on function public.get_chain_invite(text) to anon, authenticated;
