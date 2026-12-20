-- The Threads feed draws each card's collage from the list itself: up to 6 moments per Thread
-- (reading order), with the same visibility rules as get_chain (must be able to view the
-- Thread, blocked people hidden). Replaces one get_chain call per card. Non-destructive:
-- only the function is redefined; the added column is ignored by older app builds.
drop function if exists public.list_my_chains();
create function public.list_my_chains()
returns table(id uuid,title text,status text,turn_status text,current_participant_id uuid,contribution_count bigint,target_count smallint,
  cover_path text,cover_mode text,created_at timestamptz,updated_at timestamptz,i_added boolean,spots_left integer,can_add boolean,invited boolean,
  previews jsonb)
language sql stable security definer set search_path = '' as $$
  select c.id,c.title,c.status,c.turn_status,null::uuid,
    (select count(*) from public.chain_contributions x where x.chain_id=c.id),c.target_count,
    cover.poster_path,cover.capture_mode,c.created_at,c.updated_at,
    mine.added, s.spots,
    c.status='active' and viewer.can and not mine.added
      and (s.spots > 0 or exists(select 1 from public.chain_slot_claims k where k.chain_id=c.id and k.user_id=auth.uid() and k.expires_at>now())),
    exists(select 1 from public.chain_participants p where p.chain_id=c.id and p.user_id=auth.uid() and p.state='invited'),
    coalesce(pv.items, '[]'::jsonb)
  from (
    select p.chain_id as id from public.chain_participants p where p.user_id = auth.uid()
    union
    select c0.id from public.chains c0 where c0.creator_id = auth.uid()
  ) member
  join public.chains c on c.id = member.id
  cross join lateral (select public.can_view_chain(c.id,auth.uid()) as can) viewer
  cross join lateral (select exists(select 1 from public.chain_contributions x where x.chain_id=c.id and x.owner_id=auth.uid()) as added) mine
  cross join lateral (select public.chain_spots_left(c.id, auth.uid()) as spots) s
  left join lateral (select x.poster_path,x.capture_mode from public.chain_contributions x
    where x.chain_id=c.id and viewer.can and not public.users_blocked(auth.uid(),x.owner_id)
    order by x.position desc limit 1) cover on true
  left join lateral (
    select jsonb_agg(jsonb_build_object('id',x.id,'owner_id',x.owner_id,'display_name',pr.display_name,'avatar_path',pr.avatar_path,
      'position',x.position,'storage_path',x.storage_path,'poster_path',x.poster_path,'capture_mode',x.capture_mode) order by x.position) as items
    from (select * from public.chain_contributions x0
          where x0.chain_id=c.id and viewer.can and not public.users_blocked(auth.uid(),x0.owner_id)
          order by x0.position limit 6) x
    join public.profiles pr on pr.id = x.owner_id
  ) pv on true
  order by c.updated_at desc limit 50;
$$;
revoke all on function public.list_my_chains() from public, anon;
grant execute on function public.list_my_chains() to authenticated;
