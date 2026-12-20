-- Minimum video safety layer. Additive only.
-- 1. A reported clip is hidden at once for the person who reported it.
-- 2. At REPORT_THRESHOLD distinct reporters it is hidden for everyone (except its owner) until
--    someone reviews it (see docs: review with the SQL snippets, then remove or restore).
-- Clips are identified by their storage path, which is shared by every place the clip appears
-- (group post, Together, Thread), so one takedown covers all of them, including direct file reads.

create table public.media_reports (
  storage_path text not null,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (storage_path, reporter_id)
);

create table public.media_takedowns (
  storage_path text primary key,
  status text not null default 'hidden' check (status in ('hidden','removed','restored')),
  report_count integer not null default 0,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  review_note text
);

alter table public.media_reports enable row level security;
alter table public.media_takedowns enable row level security;
revoke all on public.media_reports, public.media_takedowns from anon, authenticated;

-- Hidden for this viewer? Owners always keep seeing their own clip.
create or replace function public.media_hidden_for(object_name text, viewer uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select split_part(object_name, '/', 1) <> coalesce(viewer::text, '') and (
    exists(select 1 from public.media_takedowns t
      where t.storage_path in (object_name, regexp_replace(object_name, '\.jpg$', '.mp4')) and t.status in ('hidden','removed'))
    or exists(select 1 from public.media_reports r
      where r.storage_path in (object_name, regexp_replace(object_name, '\.jpg$', '.mp4')) and r.reporter_id = viewer));
$$;
revoke all on function public.media_hidden_for(text, uuid) from public, anon, authenticated;

-- Storage: same rules as before, minus anything taken down or reported by this viewer.
create or replace function public.can_read_clip(object_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select not public.media_hidden_for(object_name, (select auth.uid())) and (
    exists (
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
        and public.can_view_chain(ch.id, (select auth.uid()))
        and not public.users_blocked((select auth.uid()), x.owner_id)
    ) or (
      split_part(object_name, '/', 1) = (select auth.uid())::text
    ));
$$;
revoke all on function public.can_read_clip(text) from public, anon;
grant execute on function public.can_read_clip(text) to authenticated;

create or replace function public.report_shared_media(target_kind text, target_id uuid, report_reason text, report_details text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare target_user uuid; target_path text; report_id uuid; reporters integer;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if report_reason not in ('nudity','harassment','violence','impersonation','spam','other') then raise exception 'Invalid report reason'; end if;
  if target_kind = 'group_post' then
    select p.owner_id, p.storage_path into target_user, target_path from public.group_posts p where p.id = target_id and public.is_group_member(p.group_id, auth.uid());
  elsif target_kind = 'together' then
    select c.owner_id, c.storage_path into target_user, target_path from public.together_contributions c
    where c.id = target_id and public.is_together_participant(c.session_id, auth.uid());
  elsif target_kind = 'chain' then
    select x.owner_id, x.storage_path into target_user, target_path from public.chain_contributions x join public.chains ch on ch.id = x.chain_id
    where x.id = target_id and public.can_view_chain(ch.id, auth.uid());
  else
    raise exception 'Invalid report target';
  end if;
  if target_user is null or target_user = auth.uid() then raise exception 'Not found'; end if;
  insert into public.reports(reporter_id, reported_user_id, reason, details, group_post_id, together_contribution_id, chain_contribution_id)
  values (auth.uid(), target_user, report_reason, nullif(trim(report_details), ''),
    case when target_kind = 'group_post' then target_id end, case when target_kind = 'together' then target_id end,
    case when target_kind = 'chain' then target_id end)
  returning id into report_id;
  if target_path is not null then
    insert into public.media_reports(storage_path, reporter_id) values (target_path, auth.uid()) on conflict do nothing;
    select count(*) into reporters from public.media_reports where storage_path = target_path;
    if reporters >= 2 then
      insert into public.media_takedowns(storage_path, status, report_count) values (target_path, 'hidden', reporters)
      on conflict (storage_path) do update set report_count = excluded.report_count,
        -- A clip a moderator restored stays up; new reports are still counted for review.
        status = case when media_takedowns.status = 'restored' then 'restored' else media_takedowns.status end;
    end if;
  end if;
  return report_id;
end $$;
