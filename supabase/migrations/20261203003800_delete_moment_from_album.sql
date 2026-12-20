create table public.moment_album_deletions (
  user_id uuid not null references auth.users(id) on delete cascade,
  moment_id uuid not null references public.moments(id) on delete cascade,
  primary key (user_id, moment_id)
);

alter table public.moment_album_deletions enable row level security;
revoke all on public.moment_album_deletions from public, anon, authenticated;
create index moment_album_deletions_moment_id_idx on public.moment_album_deletions (moment_id);

create or replace function public.delete_moment_from_album(target_moment_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null or not exists (
    select 1 from public.moments m
    where m.id = target_moment_id and actor in (m.initiator_id, m.responder_id)
  ) then
    raise exception 'Moment unavailable' using errcode = '42501';
  end if;

  insert into public.moment_album_deletions (user_id, moment_id)
  values (actor, target_moment_id)
  on conflict do nothing;
end;
$$;

revoke all on function public.delete_moment_from_album(uuid) from public, anon;
grant execute on function public.delete_moment_from_album(uuid) to authenticated;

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
      and not exists (
        select 1 from public.moment_album_deletions d
        where d.user_id = u.id and d.moment_id = m.id
      )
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
