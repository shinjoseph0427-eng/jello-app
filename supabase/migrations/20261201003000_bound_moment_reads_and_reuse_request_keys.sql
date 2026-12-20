-- Replaying the same successful creation should not consume another send allowance.
create or replace function public.create_moment(target_id uuid, request_key uuid, selected_layout text default 'full')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  previous public.moments%rowtype;
  moment_id uuid;
begin
  if actor is null or target_id is null or actor = target_id or request_key is null then
    raise exception 'Recipient is unavailable';
  end if;
  if selected_layout is null or selected_layout not in ('full','left','right','top','bottom') then
    raise exception 'Invalid moment layout';
  end if;

  -- Serialize only duplicate requests for this account and key.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text || ':' || request_key::text, 0));
  select * into previous from public.moments
  where initiator_id = actor and idempotency_key = request_key;
  if found then
    if previous.responder_id <> target_id or previous.layout <> selected_layout then
      raise exception 'Moment request does not match the original send';
    end if;
    return previous.id;
  end if;

  if not exists (
    select 1 from public.friendships
    where user_low = least(actor,target_id) and user_high = greatest(actor,target_id)
  ) or exists (
    select 1 from public.blocks
    where (blocker_id = actor and blocked_id = target_id)
       or (blocker_id = target_id and blocked_id = actor)
  ) then
    raise exception 'You can only send moments to available friends';
  end if;
  perform public.consume_user_budget('moment-create-hour',interval '1 hour',20,0,0);
  perform public.consume_user_budget('moment-create-day',interval '1 day',100,0,0);
  insert into public.moments(initiator_id,responder_id,idempotency_key,layout)
  values(actor,target_id,request_key,selected_layout) returning id into moment_id;
  return moment_id;
end $$;

-- Bound the expensive photo/profile joins to the latest visible 100 rows.
-- Keep the RPC response shape for installed builds.
create or replace function public.list_moments()
returns table(
  id uuid, status public.moment_status, initiator_id uuid, responder_id uuid,
  other_display_name text, other_avatar_path text, side_one_path text, side_two_path text,
  created_at timestamptz, completed_at timestamptz, expires_at timestamptz,
  layout text, visibility text, public_caption text, published_at timestamptz,
  approved_by_me boolean, approved_by_other boolean
)
language sql stable security definer set search_path = '' as $$
  with current_user_id as (select auth.uid() as id),
  recent as (
    select m.*, u.id as viewer_id
    from public.moments m cross join current_user_id u
    where u.id in (m.initiator_id,m.responder_id) and m.status not in ('cancelled','failed')
    order by m.created_at desc,m.id desc limit 100
  )
  select m.id,m.status,m.initiator_id,m.responder_id,p.display_name,p.avatar_path,
    first_photo.storage_path,second_photo.storage_path,
    m.created_at,m.completed_at,m.expires_at,m.layout,m.visibility,m.public_caption,m.published_at,
    exists(select 1 from public.moment_public_consents c where c.moment_id=m.id and c.user_id=m.viewer_id),
    exists(select 1 from public.moment_public_consents c where c.moment_id=m.id and c.user_id<>m.viewer_id)
  from recent m
  join public.profiles p on p.id=case when m.initiator_id=m.viewer_id then m.responder_id else m.initiator_id end
  left join public.photos first_photo on first_photo.moment_id=m.id and first_photo.side=1
  left join public.photos second_photo on second_photo.moment_id=m.id and second_photo.side=2
  order by m.created_at desc,m.id desc;
$$;

revoke execute on function public.create_moment(uuid,uuid,text), public.list_moments() from public, anon;
grant execute on function public.create_moment(uuid,uuid,text), public.list_moments() to authenticated;
