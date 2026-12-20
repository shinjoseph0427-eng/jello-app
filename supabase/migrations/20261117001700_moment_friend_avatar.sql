-- Return the other participant's avatar with private moments so pending sides can
-- use a familiar identity instead of an anonymous question mark.
drop function if exists public.list_moments();
create function public.list_moments()
returns table(
  id uuid, status moment_status, initiator_id uuid, responder_id uuid,
  other_display_name text, other_avatar_path text,
  side_one_path text, side_two_path text,
  created_at timestamptz, completed_at timestamptz, expires_at timestamptz,
  layout text, visibility text, public_caption text, published_at timestamptz,
  approved_by_me boolean, approved_by_other boolean
)
language sql stable security definer set search_path=public as $$
  select m.id,m.status,m.initiator_id,m.responder_id,p.display_name,p.avatar_path,
    max(ph.storage_path) filter(where ph.side=1),max(ph.storage_path) filter(where ph.side=2),
    m.created_at,m.completed_at,m.expires_at,m.layout,m.visibility,m.public_caption,m.published_at,
    exists(select 1 from moment_public_consents c where c.moment_id=m.id and c.user_id=auth.uid()),
    exists(select 1 from moment_public_consents c where c.moment_id=m.id and c.user_id<>auth.uid())
  from moments m
  join profiles p on p.id=case when m.initiator_id=auth.uid() then m.responder_id else m.initiator_id end
  left join photos ph on ph.moment_id=m.id
  where auth.uid() in (m.initiator_id,m.responder_id) and m.status not in ('cancelled','failed')
  group by m.id,p.display_name,p.avatar_path order by m.created_at desc limit 100;
$$;
revoke all on function public.list_moments() from public;
grant execute on function public.list_moments() to authenticated;
