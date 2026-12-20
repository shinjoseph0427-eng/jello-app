-- Match the participant lookups and stable sort in each bounded feed branch.
create index if not exists moments_initiator_recent_visible_idx
  on public.moments (initiator_id, created_at desc, id desc)
  where status not in ('cancelled','failed');
create index if not exists moments_responder_recent_visible_idx
  on public.moments (responder_id, created_at desc, id desc)
  where status not in ('cancelled','failed');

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
    select candidates.*
    from current_user_id u
    cross join lateral (
      (
        select m.*, u.id as viewer_id
        from public.moments m
        where m.initiator_id = u.id and m.status not in ('cancelled','failed')
          and not exists (select 1 from public.moment_album_deletions d where d.user_id = u.id and d.moment_id = m.id)
        order by m.created_at desc, m.id desc
        limit 100
      )
      union all
      (
        select m.*, u.id as viewer_id
        from public.moments m
        where m.responder_id = u.id and m.initiator_id is distinct from u.id
          and m.status not in ('cancelled','failed')
          and not exists (select 1 from public.moment_album_deletions d where d.user_id = u.id and d.moment_id = m.id)
        order by m.created_at desc, m.id desc
        limit 100
      )
    ) candidates
    order by candidates.created_at desc, candidates.id desc
    limit 100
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
