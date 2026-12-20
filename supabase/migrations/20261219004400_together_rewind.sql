-- Jello Rewind 2.0 — 3-second clips
--   * Private clip storage (bucket jello-clips): reserved uploads, server-verified duration (≤ 3 s)
--   * Video sharing gate: automated video moderation is NOT built yet. Until it is, clips can be
--     shared only when video_sharing_settings allows unmoderated sharing (development / internal
--     testers). Production video moderation is a release blocker.
--   * Together: multi-friend moments, one clip per participant in a fixed slot
--   * Same Moment: a Together session with a 5-minute, server-enforced window
--   * Clip replies to group posts
--   * Notification preferences (push only; the in-app inbox still records everything)
--   * Reports for shared clips/photos, export consent, Daily and Weekly Rewind manifests
--
-- Additive and backward compatible. Legacy Two Sides data (moments, photos) and legacy photo
-- moderation are untouched. New files live under <owner>/clips/..., so account deletion's
-- per-user prefix rule covers them (see note on the jello-clips bucket in the release docs).

-- =============================================================================================
-- 1. Clip storage

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('jello-clips', 'jello-clips', false, 10485760, array['video/mp4', 'image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 10485760, allowed_mime_types = array['video/mp4', 'image/jpeg'];

alter table public.media_upload_reservations drop constraint if exists media_upload_reservations_bucket_id_check;
alter table public.media_upload_reservations add constraint media_upload_reservations_bucket_id_check
  check (bucket_id in ('chat-media','avatars','jello-photos','jello-clips'));
alter table public.media_upload_reservations drop constraint if exists media_upload_reservations_media_kind_check;
alter table public.media_upload_reservations add constraint media_upload_reservations_media_kind_check
  check (media_kind in ('image','audio','avatar','moment','video'));

drop policy if exists "reserved clip insert" on storage.objects;
create policy "reserved clip insert" on storage.objects for insert to authenticated
with check (bucket_id = 'jello-clips' and public.has_active_upload_reservation(name, 'jello-clips'));
drop policy if exists "reserved clip update" on storage.objects;
create policy "reserved clip update" on storage.objects for update to authenticated
using (bucket_id = 'jello-clips' and public.has_active_upload_reservation(name, 'jello-clips'))
with check (bucket_id = 'jello-clips' and public.has_active_upload_reservation(name, 'jello-clips'));

-- Written only by the verify-clip Edge Function (service role) after it parses the MP4 header.
-- moderation_status is the hook for future automated video moderation.
create table if not exists public.clip_verifications (
  video_path text primary key,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  poster_path text,
  duration_ms integer not null check (duration_ms between 1 and 3200),
  width integer not null check (width between 1 and 10000),
  height integer not null check (height between 1 and 10000),
  byte_size bigint not null,
  moderation_status text not null default 'unreviewed' check (moderation_status in ('unreviewed','approved','rejected')),
  verified_at timestamptz not null default now()
);
alter table public.clip_verifications enable row level security;
revoke all on public.clip_verifications from anon, authenticated;

create table if not exists public.video_sharing_settings (
  singleton boolean primary key default true check (singleton),
  -- false (default): no clip can be shared until moderation exists or this is switched on.
  allow_unmoderated boolean not null default false,
  -- true: only accounts with app_metadata.internal_tester = true may share unmoderated clips.
  testers_only boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into public.video_sharing_settings(singleton) values (true) on conflict do nothing;
alter table public.video_sharing_settings enable row level security;
revoke all on public.video_sharing_settings from anon, authenticated;

create or replace function public.clip_sharing_allowed(target_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.video_sharing_settings s
    where s.singleton and s.allow_unmoderated and (
      not s.testers_only or exists (
        select 1 from auth.users u where u.id = target_user and u.raw_app_meta_data->>'internal_tester' = 'true'
      )
    )
  );
$$;
revoke all on function public.clip_sharing_allowed(uuid) from public, anon, authenticated;

create or replace function public.video_sharing_available()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and public.clip_sharing_allowed(auth.uid());
$$;

create or replace function public.reserve_clip_upload(video_bytes bigint, poster_bytes bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  actor uuid := auth.uid();
  base text;
  usage_bytes bigint;
  pending_bytes bigint;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if video_bytes not between 1 and 10485760 then raise exception 'Clip is too large'; end if;
  if poster_bytes not between 1 and 1048576 then raise exception 'Preview image is too large'; end if;
  perform public.consume_user_budget('clip-hour', interval '1 hour', 40, video_bytes + poster_bytes, 314572800);
  perform public.consume_user_budget('clip-day', interval '1 day', 150, video_bytes + poster_bytes, 1073741824);
  select coalesce(u.byte_count, 0) into usage_bytes from public.user_storage_usage u where u.user_id = actor;
  select coalesce(sum(r.expected_bytes), 0) into pending_bytes from public.media_upload_reservations r
    where r.owner_id = actor and r.status = 'reserved' and r.expires_at > now();
  if coalesce(usage_bytes, 0) + pending_bytes + video_bytes + poster_bytes > 2147483648 then raise exception 'Storage limit reached'; end if;
  base := actor::text || '/clips/' || gen_random_uuid()::text;
  insert into public.media_upload_reservations(path, owner_id, target_id, bucket_id, media_kind, expected_bytes, content_type, status, expires_at, created_at, completed_at)
  values (base || '.mp4', actor, null, 'jello-clips', 'video', video_bytes, 'video/mp4', 'reserved', now() + interval '15 minutes', now(), null),
         (base || '.jpg', actor, null, 'jello-clips', 'image', poster_bytes, 'image/jpeg', 'reserved', now() + interval '15 minutes', now(), null);
  return jsonb_build_object('video_path', base || '.mp4', 'poster_path', base || '.jpg');
end $$;

-- Completes both reservations of a verified clip. Idempotent for an already-completed clip.
create or replace function public.consume_clip_reservation(actor uuid, video_path text, poster_path text)
returns public.clip_verifications language plpgsql security definer set search_path = public, storage as $$
declare
  verification public.clip_verifications%rowtype;
  item text;
  reservation public.media_upload_reservations%rowtype;
  actual_size bigint;
begin
  if video_path not like actor::text || '/clips/%.mp4' or poster_path <> replace(video_path, '.mp4', '.jpg') then
    raise exception 'Invalid clip path';
  end if;
  select * into verification from public.clip_verifications v where v.video_path = consume_clip_reservation.video_path and v.owner_id = actor;
  if not found then raise exception 'Clip has not been verified'; end if;
  foreach item in array array[video_path, poster_path] loop
    select * into reservation from public.media_upload_reservations r where r.path = item and r.owner_id = actor
      and r.bucket_id = 'jello-clips' for update;
    if not found then raise exception 'Upload reservation is invalid'; end if;
    continue when reservation.status = 'completed';
    if reservation.status <> 'reserved' or reservation.expires_at <= now() then raise exception 'Upload reservation expired'; end if;
    select coalesce((o.metadata->>'size')::bigint, 0) into actual_size from storage.objects o
      where o.bucket_id = 'jello-clips' and o.name = item;
    if actual_size < 1 or actual_size > reservation.expected_bytes then raise exception 'Uploaded clip failed validation'; end if;
    update public.media_upload_reservations set status = 'completed', completed_at = now() where path = item;
    insert into public.user_storage_usage(user_id, byte_count) values (actor, actual_size)
      on conflict (user_id) do update set byte_count = user_storage_usage.byte_count + excluded.byte_count, updated_at = now();
  end loop;
  return verification;
end $$;
revoke all on function public.consume_clip_reservation(uuid, text, text) from public, anon, authenticated;

-- Group posts can now be clips. Existing rows stay photos.
alter table public.group_posts add column if not exists media_type text not null default 'photo' check (media_type in ('photo','video'));
alter table public.group_posts add column if not exists poster_path text;
alter table public.group_posts add column if not exists duration_ms integer check (duration_ms is null or duration_ms between 1 and 3200);

-- =============================================================================================
-- 2. Notification events and preferences

alter table public.notification_outbox drop constraint if exists notification_outbox_event_type_check;
alter table public.notification_outbox add constraint notification_outbox_event_type_check check (
  event_type in ('friend_request','friend_accepted','moment_received','moment_completed','reaction',
    'public_approval_requested','moment_published','nudge','group_added',
    'together_invite','together_contribution','same_moment','clip_reply','rewind_ready')
);

create table if not exists public.notification_preferences (
  user_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check (category in ('friends','groups','together','same_moment','replies','reactions','rewind','nudges')),
  enabled boolean not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, category)
);
alter table public.notification_preferences enable row level security;
revoke all on public.notification_preferences from anon, authenticated;

create or replace function public.notification_category(event text)
returns text language sql immutable set search_path = '' as $$
  select case
    when event in ('friend_request','friend_accepted') then 'friends'
    when event = 'group_added' then 'groups'
    when event in ('moment_received','moment_completed','together_invite','together_contribution') then 'together'
    when event = 'same_moment' then 'same_moment'
    when event = 'clip_reply' then 'replies'
    when event = 'reaction' then 'reactions'
    when event = 'rewind_ready' then 'rewind'
    when event = 'nudge' then 'nudges'
    else null end;
$$;

-- Runs before the inbox mirror. A disabled category cancels the push (the push worker only
-- claims pending/failed/processing rows); the inbox row is still written.
create or replace function public.apply_notification_preferences()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.event_type = 'moment_completed' and new.title = 'Two Sides complete' then
    new.title := 'Moment complete';
  end if;
  if exists (
    select 1 from public.notification_preferences p
    where p.user_id = new.recipient_id and p.category = public.notification_category(new.event_type) and not p.enabled
  ) then
    new.status := 'cancelled';
    new.processed_at := now();
  end if;
  return new;
end $$;
revoke execute on function public.apply_notification_preferences() from public, anon, authenticated;
drop trigger if exists notification_outbox_preferences on public.notification_outbox;
create trigger notification_outbox_preferences before insert on public.notification_outbox
  for each row execute function public.apply_notification_preferences();

create or replace function public.get_notification_preferences()
returns table(category text, enabled boolean)
language sql stable security definer set search_path = '' as $$
  select c.category, coalesce(p.enabled, true)
  from unnest(array['friends','groups','together','same_moment','replies','reactions','rewind','nudges']) with ordinality as c(category, position)
  left join public.notification_preferences p on p.user_id = auth.uid() and p.category = c.category
  where auth.uid() is not null
  order by c.position;
$$;

create or replace function public.set_notification_preference(pref_category text, pref_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  insert into public.notification_preferences(user_id, category, enabled)
  values (auth.uid(), pref_category, coalesce(pref_enabled, true))
  on conflict (user_id, category) do update set enabled = excluded.enabled, updated_at = now();
end $$;

-- =============================================================================================
-- 3. Together and Same Moment

create table if not exists public.together_sessions (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references public.profiles(id) on delete set null,
  kind text not null default 'together' check (kind in ('together','same_moment')),
  -- Same Moment only: contributions close at expires_at (+30 s grace for slow uploads).
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  check ((kind = 'same_moment') = (expires_at is not null))
);

create table if not exists public.together_participants (
  session_id uuid not null references public.together_sessions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  -- Fixed position in the shared layout; never reassigned when clips arrive.
  slot smallint not null check (slot between 0 and 19),
  declined_at timestamptz,
  joined_at timestamptz not null default now(),
  primary key (session_id, user_id),
  unique (session_id, slot)
);
create index if not exists together_participants_user on public.together_participants(user_id, joined_at desc);

create table if not exists public.together_contributions (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.together_sessions(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  media_type text not null default 'video' check (media_type in ('photo','video')),
  storage_path text not null unique,
  poster_path text,
  duration_ms integer check (duration_ms is null or duration_ms between 1 and 3200),
  width integer not null check (width between 1 and 10000),
  height integer not null check (height between 1 and 10000),
  created_at timestamptz not null default now(),
  unique (session_id, owner_id)
);
create index if not exists together_contributions_session on public.together_contributions(session_id);

create table if not exists public.together_reactions (
  contribution_id uuid not null references public.together_contributions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (emoji in ('❤️','😂','😮','🔥','👏')),
  created_at timestamptz not null default now(),
  primary key (contribution_id, user_id)
);

alter table public.together_sessions enable row level security;
alter table public.together_participants enable row level security;
alter table public.together_contributions enable row level security;
alter table public.together_reactions enable row level security;
revoke all on public.together_sessions, public.together_participants, public.together_contributions,
  public.together_reactions from anon, authenticated;

create or replace function public.is_together_participant(target_session uuid, target_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.together_participants p where p.session_id = target_session and p.user_id = target_user);
$$;
revoke all on function public.is_together_participant(uuid, uuid) from public, anon, authenticated;

-- Starts a Together (or Same Moment) session with the caller's clip in slot 0. Safe to retry.
create or replace function public.start_together(participant_ids uuid[], session_kind text, video_path text, poster_path text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  actor uuid := auth.uid();
  actor_name text;
  others uuid[];
  other uuid;
  clip public.clip_verifications%rowtype;
  new_session uuid;
begin
  if actor is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if session_kind not in ('together','same_moment') then raise exception 'Invalid moment type'; end if;

  select c.session_id into new_session from public.together_contributions c where c.storage_path = video_path and c.owner_id = actor;
  if new_session is not null then return new_session; end if;

  select array_agg(distinct x) into others from unnest(participant_ids) as x where x is not null and x <> actor;
  if coalesce(array_length(others, 1), 0) not between 1 and 19 then raise exception 'Choose 1 to 19 friends'; end if;
  foreach other in array others loop
    if not public.are_friends(actor, other) or public.users_blocked(actor, other) then
      raise exception 'You can only add your friends' using errcode = '42501';
    end if;
  end loop;

  perform public.consume_user_budget('together-start-hour', interval '1 hour', 20, 0, 0);
  if session_kind = 'same_moment' then
    -- Keeps Same Moment invitations rare enough that they never feel like spam.
    perform public.consume_user_budget('same-moment-hour', interval '1 hour', 3, 0, 0);
    perform public.consume_user_budget('same-moment-day', interval '1 day', 6, 0, 0);
  end if;
  clip := public.consume_clip_reservation(actor, video_path, poster_path);

  insert into public.together_sessions(created_by, kind, expires_at)
  values (actor, session_kind, case when session_kind = 'same_moment' then now() + interval '5 minutes' end)
  returning id into new_session;
  insert into public.together_participants(session_id, user_id, slot) values (new_session, actor, 0);
  insert into public.together_participants(session_id, user_id, slot)
  select new_session, o.id, o.position::smallint from unnest(others) with ordinality as o(id, position);
  insert into public.together_contributions(session_id, owner_id, media_type, storage_path, poster_path, duration_ms, width, height)
  values (new_session, actor, 'video', video_path, poster_path, clip.duration_ms, clip.width, clip.height);

  select p.display_name into actor_name from public.profiles p where p.id = actor;
  insert into public.notification_outbox(recipient_id, actor_id, event_type, entity_id, title, body, data, idempotency_key)
  select o.id, actor,
    case when session_kind = 'same_moment' then 'same_moment' else 'together_invite' end,
    new_session, coalesce(actor_name, 'A friend'),
    case when session_kind = 'same_moment'
      then 'Different places. Same moment. Share what you’re doing in the next 5 minutes.'
      else 'started a Together moment with you. Add your 3 seconds.' end,
    jsonb_build_object('url', '/together/' || new_session::text),
    'together_invite:' || new_session::text || ':' || o.id::text
  from unnest(others) as o(id)
  on conflict (idempotency_key) do nothing;
  return new_session;
end $$;

create or replace function public.contribute_together(target_session uuid, video_path text, poster_path text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  actor uuid := auth.uid();
  actor_name text;
  session public.together_sessions%rowtype;
  existing public.together_contributions%rowtype;
  clip public.clip_verifications%rowtype;
  new_id uuid;
begin
  if actor is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select * into session from public.together_sessions s where s.id = target_session;
  if not found or not public.is_together_participant(target_session, actor) then
    raise exception 'Moment unavailable' using errcode = '42501';
  end if;
  select * into existing from public.together_contributions c where c.session_id = target_session and c.owner_id = actor;
  if found then
    if existing.storage_path = video_path then return existing.id; end if;
    raise exception 'You already added your clip';
  end if;
  if session.kind = 'same_moment' and now() > session.expires_at + interval '30 seconds' then
    raise exception 'This Same Moment has ended';
  end if;
  clip := public.consume_clip_reservation(actor, video_path, poster_path);
  insert into public.together_contributions(session_id, owner_id, media_type, storage_path, poster_path, duration_ms, width, height)
  values (target_session, actor, 'video', video_path, poster_path, clip.duration_ms, clip.width, clip.height)
  returning id into new_id;
  update public.together_participants set declined_at = null where session_id = target_session and user_id = actor;

  -- At most one "added their clip" push per session, recipient, and hour.
  select p.display_name into actor_name from public.profiles p where p.id = actor;
  insert into public.notification_outbox(recipient_id, actor_id, event_type, entity_id, title, body, data, idempotency_key)
  select tp.user_id, actor, 'together_contribution', target_session, coalesce(actor_name, 'A friend'),
    'added their 3 seconds to your Together moment.',
    jsonb_build_object('url', '/together/' || target_session::text),
    'together_contribution:' || target_session::text || ':' || tp.user_id::text || ':' || to_char(date_trunc('hour', now()), 'YYYYMMDDHH24')
  from public.together_participants tp
  where tp.session_id = target_session and tp.user_id <> actor and tp.declined_at is null
    and not public.users_blocked(actor, tp.user_id)
  on conflict (idempotency_key) do nothing;
  return new_id;
end $$;

-- Declining is quiet: nobody is notified and nothing is held against the person.
create or replace function public.decline_together(target_session uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.together_participants p set declined_at = now()
  where p.session_id = target_session and p.user_id = auth.uid()
    and not exists (select 1 from public.together_contributions c where c.session_id = target_session and c.owner_id = auth.uid());
end $$;

-- Sessions the caller takes part in, newest first (or one session when target_session is set).
-- People the caller has blocked (or who blocked them) are left out entirely.
create or replace function public.list_together_sessions(target_session uuid, before_time timestamptz, result_limit integer)
returns table(id uuid, kind text, created_by uuid, created_at timestamptz, expires_at timestamptz, participants jsonb, contributions jsonb)
language sql stable security definer set search_path = '' as $$
  select s.id, s.kind, s.created_by, s.created_at, s.expires_at,
    coalesce((
      select jsonb_agg(jsonb_build_object('user_id', tp.user_id, 'slot', tp.slot, 'display_name', pr.display_name,
        'avatar_path', pr.avatar_path, 'declined', tp.declined_at is not null) order by tp.slot)
      from public.together_participants tp join public.profiles pr on pr.id = tp.user_id
      where tp.session_id = s.id and not public.users_blocked(auth.uid(), tp.user_id)
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'owner_id', c.owner_id, 'media_type', c.media_type,
        'storage_path', c.storage_path, 'poster_path', c.poster_path, 'duration_ms', c.duration_ms,
        'width', c.width, 'height', c.height, 'created_at', c.created_at,
        'reactions', coalesce((select jsonb_agg(jsonb_build_object('user_id', r.user_id, 'emoji', r.emoji) order by r.created_at)
          from public.together_reactions r where r.contribution_id = c.id), '[]'::jsonb)) order by c.created_at)
      from public.together_contributions c
      where c.session_id = s.id and not public.users_blocked(auth.uid(), c.owner_id)
    ), '[]'::jsonb)
  from public.together_sessions s
  join public.together_participants me on me.session_id = s.id and me.user_id = auth.uid()
  where (target_session is null or s.id = target_session)
    and (before_time is null or s.created_at < before_time)
  order by s.created_at desc
  limit least(greatest(coalesce(result_limit, 20), 1), 50);
$$;

create or replace function public.set_together_reaction(target_contribution uuid, reaction text)
returns void language plpgsql security definer set search_path = '' as $$
declare contribution_session uuid; contribution_owner uuid;
begin
  select c.session_id, c.owner_id into contribution_session, contribution_owner
  from public.together_contributions c where c.id = target_contribution;
  if contribution_session is null or not public.is_together_participant(contribution_session, auth.uid())
     or public.users_blocked(auth.uid(), contribution_owner) then
    raise exception 'Clip unavailable' using errcode = '42501';
  end if;
  if reaction is null then
    delete from public.together_reactions where contribution_id = target_contribution and user_id = auth.uid();
  else
    insert into public.together_reactions(contribution_id, user_id, emoji) values (target_contribution, auth.uid(), reaction)
    on conflict (contribution_id, user_id) do update set emoji = excluded.emoji, created_at = now();
  end if;
end $$;

-- =============================================================================================
-- 4. Clips in groups (posts and replies)

-- Shares one verified clip with each listed group the caller belongs to. Safe to retry.
create or replace function public.share_clip_to_groups(video_path text, poster_path text, group_ids uuid[])
returns integer language plpgsql security definer set search_path = public as $$
declare
  actor uuid := auth.uid();
  clip public.clip_verifications%rowtype;
  target uuid;
  shared integer := 0;
begin
  if actor is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if coalesce(array_length(group_ids, 1), 0) = 0 then raise exception 'Choose a group'; end if;
  foreach target in array group_ids loop
    continue when target is null;
    if not public.is_group_member(target, actor) then raise exception 'Group unavailable' using errcode = '42501'; end if;
  end loop;
  clip := public.consume_clip_reservation(actor, video_path, poster_path);
  foreach target in array group_ids loop
    continue when target is null;
    insert into public.group_posts(group_id, owner_id, media_type, storage_path, poster_path, duration_ms, width, height)
    values (target, actor, 'video', video_path, poster_path, clip.duration_ms, clip.width, clip.height)
    on conflict (group_id, storage_path) do nothing;
    shared := shared + 1;
  end loop;
  return shared;
end $$;

create or replace function public.attach_group_clip_reply(video_path text, poster_path text, reply_to uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  actor uuid := auth.uid();
  actor_name text;
  original public.group_posts%rowtype;
  clip public.clip_verifications%rowtype;
  new_id uuid;
begin
  if actor is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select * into original from public.group_posts p where p.id = reply_to;
  if not found or not public.is_group_member(original.group_id, actor) or public.users_blocked(actor, original.owner_id) then
    raise exception 'Clip unavailable' using errcode = '42501';
  end if;
  select p.id into new_id from public.group_posts p where p.group_id = original.group_id and p.storage_path = video_path and p.owner_id = actor;
  if new_id is not null then return new_id; end if;
  clip := public.consume_clip_reservation(actor, video_path, poster_path);
  insert into public.group_posts(group_id, owner_id, media_type, storage_path, poster_path, duration_ms, width, height, reply_to_post_id)
  values (original.group_id, actor, 'video', video_path, poster_path, clip.duration_ms, clip.width, clip.height, original.id)
  returning id into new_id;
  if original.owner_id <> actor then
    select p.display_name into actor_name from public.profiles p where p.id = actor;
    insert into public.notification_outbox(recipient_id, actor_id, event_type, entity_id, title, body, data, idempotency_key)
    values (original.owner_id, actor, 'clip_reply', new_id, coalesce(actor_name, 'A friend'), 'replied to your clip.',
      jsonb_build_object('url', '/moments?group=' || original.group_id::text), 'clip_reply:' || new_id::text)
    on conflict (idempotency_key) do nothing;
  end if;
  return new_id;
end $$;

-- Group posts now include media fields. (Return type changes, so drop first.)
drop function if exists public.list_group_posts(uuid, timestamptz, timestamptz);
create function public.list_group_posts(target_group uuid, since timestamptz, until timestamptz)
returns table(id uuid, owner_id uuid, storage_path text, width integer, height integer, created_at timestamptz,
  reactions jsonb, reply_to_post_id uuid, media_type text, poster_path text, duration_ms integer)
language sql stable security definer set search_path = '' as $$
  select p.id, p.owner_id, p.storage_path, p.width, p.height, p.created_at,
    coalesce((select jsonb_agg(jsonb_build_object('user_id', r.user_id, 'emoji', r.emoji) order by r.created_at)
      from public.group_post_reactions r where r.post_id = p.id), '[]'::jsonb),
    p.reply_to_post_id, p.media_type, p.poster_path, p.duration_ms
  from public.group_posts p
  where p.group_id = target_group
    and public.is_group_member(target_group, auth.uid())
    and p.created_at >= since and p.created_at < until
    and not public.users_blocked(auth.uid(), p.owner_id)
  order by p.created_at desc
  limit 400;
$$;

-- Day covers use a clip's poster (never the MP4 itself).
create or replace function public.list_group_days(target_group uuid, time_zone text, before_day date, result_limit integer)
returns table(day date, post_count integer, participant_count integer, cover_path text)
language sql stable security definer set search_path = '' as $$
  with posts as (
    select p.*, (p.created_at at time zone time_zone)::date as local_day
    from public.group_posts p
    where p.group_id = target_group
      and public.is_group_member(target_group, auth.uid())
      and not public.users_blocked(auth.uid(), p.owner_id)
  )
  select local_day, count(*)::integer, count(distinct owner_id)::integer,
    (array_agg(coalesce(poster_path, storage_path) order by created_at desc))[1]
  from posts
  where before_day is null or local_day < before_day
  group by local_day
  order by local_day desc
  limit least(greatest(coalesce(result_limit, 30), 1), 90);
$$;

-- Read access to clip files (video and poster) for group members and Together participants.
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
  ) or (
    -- Owners can always read their own uploads (needed to preview before attaching).
    split_part(object_name, '/', 1) = (select auth.uid())::text
  );
$$;
revoke all on function public.can_read_clip(text) from public, anon;
grant execute on function public.can_read_clip(text) to authenticated;

drop policy if exists "clip read" on storage.objects;
create policy "clip read" on storage.objects for select to authenticated
using (bucket_id = 'jello-clips' and public.can_read_clip(name));

-- =============================================================================================
-- 5. Safety gates

-- Photos keep the existing image moderation. Clips skip it here and go through require_clip_checks.
create or replace function public.require_content_moderation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  owner uuid;
  approved_key text;
  bucket text;
  path text;
  object_version text;
begin
  if tg_table_name in ('group_posts', 'together_contributions') then
    if new.media_type = 'video' then
      return new;
    end if;
  end if;
  if tg_table_name in ('photos', 'group_posts', 'together_contributions') then
    owner := new.owner_id;
    bucket := 'jello-photos';
    path := new.storage_path;
  elsif tg_table_name = 'direct_messages' then
    owner := new.sender_id;
    if new.kind = 'text' then
      approved_key := 'text:' || encode(extensions.digest(new.body, 'sha256'), 'hex');
    else
      bucket := 'chat-media';
      path := new.media_path;
    end if;
  elsif tg_table_name = 'profiles' then
    if new.avatar_path is null then
      return new;
    end if;
    if tg_op = 'UPDATE' then
      if new.avatar_path is not distinct from old.avatar_path then
        return new;
      end if;
    end if;
    owner := new.id;
    bucket := 'avatars';
    path := new.avatar_path;
  end if;

  if exists (
    select 1 from public.content_moderation_settings s
    where s.singleton and not s.enabled and (
      not s.review_only or not exists (
        select 1 from auth.users u
        where u.id = owner and u.raw_app_meta_data->'review_demo' = 'true'::jsonb
      )
    )
  ) then
    return new;
  end if;

  if bucket is not null then
    select o.version into object_version
    from storage.objects o where o.bucket_id = bucket and o.name = path;
    approved_key := 'media:' || bucket || ':' || path || ':' || object_version;
  end if;

  if not exists (
    select 1 from public.content_moderation_approvals a
    where a.owner_id = owner and a.content_key = approved_key
      and a.expires_at > now()
  ) then
    raise exception 'Content needs a safety check before sending';
  end if;
  return new;
end $$;
revoke execute on function public.require_content_moderation() from public, anon, authenticated;

drop trigger if exists moderate_new_together_photo on public.together_contributions;
create trigger moderate_new_together_photo before insert on public.together_contributions
  for each row execute function public.require_content_moderation();

-- Every clip row needs a server verification (≤ 3.2 s, valid MP4) and must pass the video gate:
-- approved by moderation (future) or explicitly allowed for unmoderated testing.
create or replace function public.require_clip_checks()
returns trigger language plpgsql security definer set search_path = '' as $$
declare verification public.clip_verifications%rowtype;
begin
  if new.media_type <> 'video' then return new; end if;
  select * into verification from public.clip_verifications v where v.video_path = new.storage_path and v.owner_id = new.owner_id;
  if not found or verification.duration_ms > 3200 then raise exception 'Clip has not been verified'; end if;
  if verification.moderation_status = 'rejected' then raise exception 'This clip can’t be shared'; end if;
  if verification.moderation_status <> 'approved' and not public.clip_sharing_allowed(new.owner_id) then
    raise exception 'Video sharing isn’t available yet' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function public.require_clip_checks() from public, anon, authenticated;
drop trigger if exists require_clip_checks on public.group_posts;
create trigger require_clip_checks before insert on public.group_posts
  for each row execute function public.require_clip_checks();
drop trigger if exists require_clip_checks on public.together_contributions;
create trigger require_clip_checks before insert on public.together_contributions
  for each row execute function public.require_clip_checks();

-- =============================================================================================
-- 6. Reports and export consent

alter table public.reports add column if not exists group_post_id uuid references public.group_posts(id) on delete set null;
alter table public.reports add column if not exists together_contribution_id uuid references public.together_contributions(id) on delete set null;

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
  else
    raise exception 'Invalid report target';
  end if;
  if target_user is null or target_user = auth.uid() then raise exception 'Not found'; end if;
  insert into public.reports(reporter_id, reported_user_id, reason, details, group_post_id, together_contribution_id)
  values (auth.uid(), target_user, report_reason, nullif(trim(report_details), ''),
    case when target_kind = 'group_post' then target_id end, case when target_kind = 'together' then target_id end)
  returning id into report_id;
  return report_id;
end $$;

-- Owners can remove their own group clips (the file is cleaned up with the post).
create or replace function public.delete_group_post(target_post uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.group_posts p where p.id = target_post and p.owner_id = auth.uid();
end $$;

-- Whether friends may include my clips when they save or share a Rewind outside jello.
create table if not exists public.media_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  allow_rewind_export boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.media_preferences enable row level security;
revoke all on public.media_preferences from anon, authenticated;

create or replace function public.get_media_preferences()
returns table(allow_rewind_export boolean)
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.allow_rewind_export from public.media_preferences m where m.user_id = auth.uid()), true)
  where auth.uid() is not null;
$$;

create or replace function public.set_rewind_export_consent(allowed boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  insert into public.media_preferences(user_id, allow_rewind_export) values (auth.uid(), coalesce(allowed, true))
  on conflict (user_id) do update set allow_rewind_export = excluded.allow_rewind_export, updated_at = now();
end $$;

-- =============================================================================================
-- 7. Daily and Weekly Rewind (manifests of group clips; video is composed on the device)

create table if not exists public.rewinds (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.friend_groups(id) on delete cascade,
  period text not null check (period in ('day','week')),
  period_start date not null,
  period_end date not null,
  time_zone text not null,
  -- Chosen at creation; read-time filtering still drops deleted posts and blocked people.
  post_ids uuid[] not null,
  created_at timestamptz not null default now(),
  unique (group_id, period, period_start, time_zone)
);
alter table public.rewinds enable row level security;
revoke all on public.rewinds from anon, authenticated;

-- Builds (once) yesterday's Daily Rewind or last Monday–Sunday's Weekly Rewind in the caller's
-- time zone. Returns null when there isn't enough: daily ≥ 3 clips, weekly ≥ 4, from ≥ 2 people.
-- Daily ≤ 8 clips (~24 s), weekly ≤ 10 clips (~30 s), evenly spread, chronological.
create or replace function public.ensure_rewind(target_group uuid, rewind_period text, time_zone text)
returns uuid language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  actor uuid := auth.uid();
  zone text := time_zone;
  local_today date;
  range_start date;
  range_end date;
  clip_count integer;
  people integer;
  max_clips integer;
  step integer;
  picked uuid[];
  rewind_id uuid;
  group_name text;
begin
  if actor is null or not public.is_group_member(target_group, actor) then
    raise exception 'Group unavailable' using errcode = '42501';
  end if;
  if rewind_period not in ('day','week') then raise exception 'Invalid period'; end if;
  if zone is null or not exists (select 1 from pg_catalog.pg_timezone_names t where t.name = zone) then zone := 'UTC'; end if;
  local_today := (now() at time zone zone)::date;
  if rewind_period = 'day' then
    range_start := local_today - 1; range_end := range_start; max_clips := 8;
  else
    range_start := date_trunc('week', local_today)::date - 7; range_end := range_start + 6; max_clips := 10;
  end if;

  select r.id into rewind_id from public.rewinds r
  where r.group_id = target_group and r.period = rewind_period and r.period_start = range_start and r.time_zone = zone;
  if rewind_id is not null then return rewind_id; end if;

  select count(*), count(distinct p.owner_id) into clip_count, people
  from public.group_posts p
  where p.group_id = target_group and p.media_type = 'video'
    and (p.created_at at time zone zone)::date between range_start and range_end;
  if clip_count < (case when rewind_period = 'day' then 3 else 4 end) or people < 2 then return null; end if;

  step := ceil(clip_count::numeric / max_clips)::integer;
  select array_agg(x.id order by x.created_at) into picked
  from (
    select p.id, p.created_at, row_number() over (order by p.created_at) as position
    from public.group_posts p
    where p.group_id = target_group and p.media_type = 'video'
      and (p.created_at at time zone zone)::date between range_start and range_end
  ) x
  where (x.position - 1) % step = 0;

  insert into public.rewinds(group_id, period, period_start, period_end, time_zone, post_ids)
  values (target_group, rewind_period, range_start, range_end, zone, picked[1:max_clips])
  on conflict (group_id, period, period_start, time_zone) do nothing
  returning id into rewind_id;
  if rewind_id is null then
    select r.id into rewind_id from public.rewinds r
    where r.group_id = target_group and r.period = rewind_period and r.period_start = range_start and r.time_zone = zone;
    return rewind_id;
  end if;

  -- Only the weekly recap notifies, once per member.
  if rewind_period = 'week' then
    select g.name into group_name from public.friend_groups g where g.id = target_group;
    insert into public.notification_outbox(recipient_id, actor_id, event_type, entity_id, title, body, data, idempotency_key)
    select m.user_id, actor, 'rewind_ready', rewind_id, coalesce(group_name, 'Your group'),
      'Your weekly Rewind is ready. Another week, together.',
      jsonb_build_object('url', '/rewind/' || rewind_id::text), 'rewind_ready:' || rewind_id::text || ':' || m.user_id::text
    from public.group_members m
    where m.group_id = target_group and m.user_id <> actor
    on conflict (idempotency_key) do nothing;
  end if;
  return rewind_id;
end $$;

create or replace function public.list_rewinds(target_group uuid)
returns table(id uuid, period text, period_start date, period_end date, clip_count integer, cover_path text)
language sql stable security definer set search_path = '' as $$
  select r.id, r.period, r.period_start, r.period_end,
    (select count(*)::integer from public.group_posts p where p.id = any(r.post_ids) and not public.users_blocked(auth.uid(), p.owner_id)),
    (select p.poster_path from public.group_posts p where p.id = any(r.post_ids) and not public.users_blocked(auth.uid(), p.owner_id)
      order by p.created_at limit 1)
  from public.rewinds r
  where r.group_id = target_group and public.is_group_member(target_group, auth.uid())
  order by r.period_start desc, r.period desc
  limit 60;
$$;

create or replace function public.get_rewind(target_rewind uuid)
returns table(id uuid, group_id uuid, group_name text, period text, period_start date, period_end date, clips jsonb)
language sql stable security definer set search_path = '' as $$
  select r.id, r.group_id, g.name, r.period, r.period_start, r.period_end,
    coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'owner_id', p.owner_id, 'display_name', pr.display_name,
        'storage_path', p.storage_path, 'poster_path', p.poster_path, 'duration_ms', p.duration_ms,
        'width', p.width, 'height', p.height, 'created_at', p.created_at,
        'exportable', p.owner_id = auth.uid() or coalesce(mp.allow_rewind_export, true)) order by p.created_at)
      from public.group_posts p
      join public.profiles pr on pr.id = p.owner_id
      left join public.media_preferences mp on mp.user_id = p.owner_id
      where p.id = any(r.post_ids) and not public.users_blocked(auth.uid(), p.owner_id)
    ), '[]'::jsonb)
  from public.rewinds r join public.friend_groups g on g.id = r.group_id
  where r.id = target_rewind and public.is_group_member(r.group_id, auth.uid());
$$;

-- =============================================================================================
-- 8. Grants

revoke all on function public.video_sharing_available(), public.reserve_clip_upload(bigint, bigint),
  public.get_notification_preferences(), public.set_notification_preference(text, boolean),
  public.start_together(uuid[], text, text, text), public.contribute_together(uuid, text, text),
  public.decline_together(uuid), public.list_together_sessions(uuid, timestamptz, integer),
  public.set_together_reaction(uuid, text), public.share_clip_to_groups(text, text, uuid[]),
  public.attach_group_clip_reply(text, text, uuid), public.list_group_posts(uuid, timestamptz, timestamptz),
  public.report_shared_media(text, uuid, text, text), public.delete_group_post(uuid),
  public.get_media_preferences(), public.set_rewind_export_consent(boolean),
  public.ensure_rewind(uuid, text, text), public.list_rewinds(uuid), public.get_rewind(uuid)
from public, anon;

grant execute on function public.video_sharing_available(), public.reserve_clip_upload(bigint, bigint),
  public.get_notification_preferences(), public.set_notification_preference(text, boolean),
  public.start_together(uuid[], text, text, text), public.contribute_together(uuid, text, text),
  public.decline_together(uuid), public.list_together_sessions(uuid, timestamptz, integer),
  public.set_together_reaction(uuid, text), public.share_clip_to_groups(text, text, uuid[]),
  public.attach_group_clip_reply(text, text, uuid), public.list_group_posts(uuid, timestamptz, timestamptz),
  public.report_shared_media(text, uuid, text, text), public.delete_group_post(uuid),
  public.get_media_preferences(), public.set_rewind_export_consent(boolean),
  public.ensure_rewind(uuid, text, text), public.list_rewinds(uuid), public.get_rewind(uuid)
to authenticated;

-- =============================================================================================
-- 9. Account deletion covers clips (every clip lives under <owner>/clips/...)

alter table public.media_deletion_queue drop constraint if exists media_deletion_queue_bucket_id_check;
alter table public.media_deletion_queue add constraint media_deletion_queue_bucket_id_check
  check (bucket_id in ('chat-media','avatars','jello-photos','jello-clips'));

create or replace function public.delete_account_and_queue_media(account_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from auth.users where id = account_id for update;
  if not found then raise exception 'Account unavailable'; end if;

  with candidates as (
    select 'jello-photos'::text as bucket_id, p.storage_path as path, p.owner_id
    from public.photos p join public.moments m on m.id = p.moment_id
    where account_id in (m.initiator_id, m.responder_id)
    union
    select 'chat-media', d.media_path, d.sender_id
    from public.direct_messages d
    where account_id in (d.sender_id, d.recipient_id) and d.media_path is not null
    union
    select o.bucket_id, o.name, account_id
    from storage.objects o
    where o.bucket_id in ('chat-media','avatars','jello-photos','jello-clips')
      and o.name like account_id::text || '/%'
    union
    select 'avatars', p.avatar_path, p.id
    from public.profiles p where p.id = account_id
      and p.avatar_path like account_id::text || '/%'
  )
  insert into public.media_deletion_queue(path,bucket_id,owner_id,byte_count,deletion_account_id)
  select distinct on (c.path) c.path,c.bucket_id,c.owner_id,coalesce((o.metadata->>'size')::bigint,0),account_id
  from candidates c join storage.objects o on o.bucket_id=c.bucket_id and o.name=c.path
  order by c.path,c.bucket_id
  on conflict(path) do update set deletion_account_id=excluded.deletion_account_id
  where public.media_deletion_queue.status='pending';

  delete from auth.users where id = account_id;
end $$;
revoke execute on function public.delete_account_and_queue_media(uuid) from public, anon, authenticated;
grant execute on function public.delete_account_and_queue_media(uuid) to service_role;
