-- Private friend groups.
-- Members share everyday photos with the group; nothing is public, ranked, or recommended.
-- Photos reuse the existing pipeline: reserve upload → private Storage → safety check → attach.
-- Group photos live under the owner's own folder (<user>/groups/<uuid>.jpg), so account deletion
-- already queues them through delete_account_and_queue_media's prefix rule.

-- ---------------------------------------------------------------------------------------------
-- Tables

create table if not exists public.friend_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.group_members (
  group_id uuid not null references public.friend_groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index if not exists group_members_user on public.group_members(user_id);

create table if not exists public.group_invites (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.friend_groups(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null default now() + interval '14 days',
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists group_invites_group on public.group_invites(group_id);

-- One row per (group, photo). The same Storage object may be shared with several groups.
create table if not exists public.group_posts (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.friend_groups(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  storage_path text not null,
  width integer not null check (width between 1 and 10000),
  height integer not null check (height between 1 and 10000),
  -- Photo reply: the group photo this one answers (same group). Null for ordinary posts.
  reply_to_post_id uuid references public.group_posts(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (group_id, storage_path)
);
create index if not exists group_posts_group_created on public.group_posts(group_id, created_at desc);
create index if not exists group_posts_path on public.group_posts(storage_path);
create index if not exists group_posts_owner on public.group_posts(owner_id, created_at desc);

create table if not exists public.group_post_reactions (
  post_id uuid not null references public.group_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (emoji in ('❤️','😂','😮','🔥','👏')),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

alter table public.friend_groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_invites enable row level security;
alter table public.group_posts enable row level security;
alter table public.group_post_reactions enable row level security;
-- All access goes through the security-definer functions below.
revoke all on public.friend_groups, public.group_members, public.group_invites,
  public.group_posts, public.group_post_reactions from anon, authenticated;

alter table public.notification_outbox drop constraint if exists notification_outbox_event_type_check;
alter table public.notification_outbox add constraint notification_outbox_event_type_check check (
  event_type in ('friend_request','friend_accepted','moment_received','moment_completed','reaction',
    'public_approval_requested','moment_published','nudge','group_added')
);

-- ---------------------------------------------------------------------------------------------
-- Helpers

create or replace function public.is_group_member(target_group uuid, target_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.group_members m where m.group_id = target_group and m.user_id = target_user);
$$;

create or replace function public.users_blocked(first_user uuid, second_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.blocks b
    where (b.blocker_id = first_user and b.blocked_id = second_user)
       or (b.blocker_id = second_user and b.blocked_id = first_user)
  );
$$;

create or replace function public.are_friends(first_user uuid, second_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.friendships f
    where f.user_low = least(first_user, second_user) and f.user_high = greatest(first_user, second_user)
  );
$$;

revoke all on function public.is_group_member(uuid, uuid), public.users_blocked(uuid, uuid),
  public.are_friends(uuid, uuid) from public, anon, authenticated;

-- Adds friends of the caller to a group and lets them know. Raises on anyone who isn't a friend.
create or replace function public.add_friends_to_group(target_group uuid, member_ids uuid[], group_name text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  candidate uuid;
  added integer := 0;
  my_name text;
begin
  select p.display_name into my_name from public.profiles p where p.id = me;
  foreach candidate in array coalesce(member_ids, '{}'::uuid[]) loop
    continue when candidate is null or candidate = me;
    if not public.are_friends(me, candidate) or public.users_blocked(me, candidate) then
      raise exception 'You can only add your friends' using errcode = '42501';
    end if;
    if (select count(*) from public.group_members m where m.group_id = target_group) >= 20 then
      raise exception 'This group is full' using errcode = 'P0001';
    end if;
    if (select count(*) from public.group_members m where m.user_id = candidate) >= 20 then
      continue; -- their group limit is reached; skip silently rather than fail the whole request
    end if;
    insert into public.group_members(group_id, user_id) values (target_group, candidate)
    on conflict do nothing;
    if found then
      added := added + 1;
      insert into public.notification_outbox(recipient_id, actor_id, event_type, entity_id, title, body, data, idempotency_key)
      values (candidate, me, 'group_added', target_group, 'Jello',
        coalesce(my_name, 'A friend') || ' added you to ' || group_name,
        jsonb_build_object('url', '/moments?group=' || target_group::text),
        'group-added:' || target_group::text || ':' || candidate::text);
    end if;
  end loop;
  return added;
end $$;
revoke all on function public.add_friends_to_group(uuid, uuid[], text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Group management

create or replace function public.create_group(group_name text, member_ids uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  clean_name text := btrim(coalesce(group_name, ''));
  new_group uuid;
begin
  if me is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if char_length(clean_name) not between 1 and 40 then raise exception 'Group names are 1–40 characters' using errcode = '22023'; end if;
  if (select count(*) from public.group_members m where m.user_id = me) >= 20 then
    raise exception 'You can be in up to 20 groups' using errcode = 'P0001';
  end if;
  if coalesce(array_length(member_ids, 1), 0) > 19 then raise exception 'Groups can have up to 20 people' using errcode = 'P0001'; end if;
  insert into public.friend_groups(name, created_by) values (clean_name, me) returning id into new_group;
  insert into public.group_members(group_id, user_id) values (new_group, me);
  perform public.add_friends_to_group(new_group, member_ids, clean_name);
  return new_group;
end $$;

create or replace function public.rename_group(target_group uuid, group_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare clean_name text := btrim(coalesce(group_name, ''));
begin
  if not public.is_group_member(target_group, auth.uid()) then raise exception 'Group unavailable' using errcode = '42501'; end if;
  if char_length(clean_name) not between 1 and 40 then raise exception 'Group names are 1–40 characters' using errcode = '22023'; end if;
  update public.friend_groups set name = clean_name where id = target_group;
end $$;

create or replace function public.add_group_members(target_group uuid, member_ids uuid[])
returns integer language plpgsql security definer set search_path = '' as $$
declare group_name text;
begin
  if not public.is_group_member(target_group, auth.uid()) then raise exception 'Group unavailable' using errcode = '42501'; end if;
  select g.name into group_name from public.friend_groups g where g.id = target_group for update;
  return public.add_friends_to_group(target_group, member_ids, group_name);
end $$;

-- Leaving removes access to the group. Photos you already shared stay in the group's memories.
create or replace function public.leave_group(target_group uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.group_members where group_id = target_group and user_id = auth.uid();
  if not exists (select 1 from public.group_members m where m.group_id = target_group) then
    delete from public.friend_groups where id = target_group;
  end if;
end $$;

create or replace function public.list_my_groups()
returns table(id uuid, name text, member_count integer, joined_at timestamptz, last_post_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select g.id, g.name,
    (select count(*)::integer from public.group_members x where x.group_id = g.id),
    m.joined_at,
    (select max(p.created_at) from public.group_posts p where p.group_id = g.id)
  from public.group_members m join public.friend_groups g on g.id = m.group_id
  where m.user_id = auth.uid()
  order by m.joined_at, g.id;
$$;

-- Members in a stable order (join time), so each person keeps the same grid position.
create or replace function public.list_group_members(target_group uuid)
returns table(user_id uuid, display_name text, username text, avatar_path text, joined_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.username, p.avatar_path, m.joined_at
  from public.group_members m join public.profiles p on p.id = m.user_id
  where m.group_id = target_group
    and public.is_group_member(target_group, auth.uid())
    and not public.users_blocked(auth.uid(), m.user_id)
  order by m.joined_at, p.id;
$$;

-- ---------------------------------------------------------------------------------------------
-- Invite links (https://jellotwosides.com/invite?group=<token>)

create or replace function public.create_group_invite(target_group uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare raw_token text;
begin
  if not public.is_group_member(target_group, auth.uid()) then raise exception 'Group unavailable' using errcode = '42501'; end if;
  raw_token := encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.group_invites(group_id, created_by, token_hash)
  values (target_group, auth.uid(), encode(extensions.digest(raw_token, 'sha256'), 'hex'));
  return raw_token;
end $$;

create or replace function public.get_group_invite(raw_token text)
returns table(group_id uuid, group_name text, member_count integer, inviter_name text, already_member boolean)
language sql stable security definer set search_path = '' as $$
  select g.id, g.name,
    (select count(*)::integer from public.group_members x where x.group_id = g.id),
    p.display_name,
    public.is_group_member(g.id, auth.uid())
  from public.group_invites i
  join public.friend_groups g on g.id = i.group_id
  join public.profiles p on p.id = i.created_by
  where auth.uid() is not null
    and i.token_hash = encode(extensions.digest(raw_token, 'sha256'), 'hex')
    and i.revoked_at is null and i.expires_at > now()
    and not public.users_blocked(auth.uid(), i.created_by);
$$;

create or replace function public.accept_group_invite(raw_token text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  invite public.group_invites%rowtype;
begin
  if me is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select * into invite from public.group_invites i
  where i.token_hash = encode(extensions.digest(raw_token, 'sha256'), 'hex') for update;
  if not found or invite.revoked_at is not null or invite.expires_at <= now()
     or public.users_blocked(me, invite.created_by) then
    raise exception 'Invite unavailable' using errcode = 'P0001';
  end if;
  if public.is_group_member(invite.group_id, me) then return invite.group_id; end if;
  perform 1 from public.friend_groups g where g.id = invite.group_id for update;
  if (select count(*) from public.group_members m where m.group_id = invite.group_id) >= 20 then
    raise exception 'This group is full' using errcode = 'P0001';
  end if;
  if (select count(*) from public.group_members m where m.user_id = me) >= 20 then
    raise exception 'You can be in up to 20 groups' using errcode = 'P0001';
  end if;
  insert into public.group_members(group_id, user_id) values (invite.group_id, me);
  return invite.group_id;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Group photos

create or replace function public.reserve_group_photo_upload(byte_size bigint, mime_type text)
returns text language plpgsql security definer set search_path = public as $$
declare
  actor uuid := auth.uid();
  object_path text;
  usage_bytes bigint;
  pending_bytes bigint;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if mime_type <> 'image/jpeg' or byte_size not between 1 and 8388608 then raise exception 'File type or size is not allowed'; end if;
  if not exists (select 1 from public.group_members m where m.user_id = actor) then raise exception 'Join a group first'; end if;
  perform public.consume_user_budget('group-photo-hour', interval '1 hour', 30, byte_size, 125829120);
  perform public.consume_user_budget('group-photo-day', interval '1 day', 100, byte_size, 524288000);
  object_path := actor::text || '/groups/' || gen_random_uuid()::text || '.jpg';
  select coalesce(u.byte_count, 0) into usage_bytes from public.user_storage_usage u where u.user_id = actor;
  select coalesce(sum(r.expected_bytes), 0) into pending_bytes from public.media_upload_reservations r
    where r.owner_id = actor and r.status = 'reserved' and r.expires_at > now();
  if coalesce(usage_bytes, 0) + pending_bytes + byte_size > 2147483648 then raise exception 'Storage limit reached'; end if;
  insert into public.media_upload_reservations(path, owner_id, target_id, bucket_id, media_kind, expected_bytes, content_type, status, expires_at, created_at, completed_at)
  values (object_path, actor, null, 'jello-photos', 'moment', byte_size, mime_type, 'reserved', now() + interval '10 minutes', now(), null);
  return object_path;
end $$;

-- Shares one uploaded photo with each listed group the caller belongs to. Safe to retry.
create or replace function public.attach_group_photo(object_path text, photo_width integer, photo_height integer, group_ids uuid[])
returns integer language plpgsql security definer set search_path = public, storage as $$
declare
  actor uuid := auth.uid();
  reservation public.media_upload_reservations%rowtype;
  actual_size bigint;
  target uuid;
  shared integer := 0;
  already_attached boolean;
begin
  if actor is null then raise exception 'Sign in required'; end if;
  if photo_width not between 1 and 10000 or photo_height not between 1 and 10000 then raise exception 'Invalid photo metadata'; end if;
  if object_path not like actor::text || '/groups/%.jpg' then raise exception 'Invalid photo path'; end if;
  if coalesce(array_length(group_ids, 1), 0) = 0 then raise exception 'Choose a group'; end if;
  already_attached := exists (select 1 from public.group_posts p where p.storage_path = object_path and p.owner_id = actor);
  if not already_attached then
    select * into reservation from public.media_upload_reservations r where r.path = object_path and r.owner_id = actor
      and r.bucket_id = 'jello-photos' and r.status = 'reserved' and r.expires_at > now() for update;
    if not found then raise exception 'Upload reservation is invalid or expired'; end if;
    select coalesce((o.metadata->>'size')::bigint, 0) into actual_size from storage.objects o
      where o.bucket_id = 'jello-photos' and o.name = object_path;
    if actual_size < 1 or actual_size > reservation.expected_bytes then raise exception 'Uploaded photo failed validation'; end if;
  end if;
  foreach target in array group_ids loop
    continue when target is null;
    if not public.is_group_member(target, actor) then raise exception 'Group unavailable' using errcode = '42501'; end if;
    insert into public.group_posts(group_id, owner_id, storage_path, width, height)
    values (target, actor, object_path, photo_width, photo_height)
    on conflict (group_id, storage_path) do nothing;
    shared := shared + 1;
  end loop;
  if not already_attached then
    update public.media_upload_reservations set status = 'completed', completed_at = now() where path = object_path;
    insert into public.user_storage_usage(user_id, byte_count) values (actor, actual_size)
      on conflict (user_id) do update set byte_count = user_storage_usage.byte_count + excluded.byte_count, updated_at = now();
  end if;
  return shared;
end $$;

-- Photos for one group in [since, until), newest first, with reactions.
create or replace function public.list_group_posts(target_group uuid, since timestamptz, until timestamptz)
returns table(id uuid, owner_id uuid, storage_path text, width integer, height integer, created_at timestamptz, reactions jsonb, reply_to_post_id uuid)
language sql stable security definer set search_path = '' as $$
  select p.id, p.owner_id, p.storage_path, p.width, p.height, p.created_at,
    coalesce((select jsonb_agg(jsonb_build_object('user_id', r.user_id, 'emoji', r.emoji) order by r.created_at)
      from public.group_post_reactions r where r.post_id = p.id), '[]'::jsonb),
    p.reply_to_post_id
  from public.group_posts p
  where p.group_id = target_group
    and public.is_group_member(target_group, auth.uid())
    and p.created_at >= since and p.created_at < until
    and not public.users_blocked(auth.uid(), p.owner_id)
  order by p.created_at desc
  limit 400;
$$;

-- Days that have photos, in the viewer's time zone, for browsing shared memories.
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
    (array_agg(storage_path order by created_at desc))[1]
  from posts
  where before_day is null or local_day < before_day
  group by local_day
  order by local_day desc
  limit least(greatest(coalesce(result_limit, 30), 1), 90);
$$;

create or replace function public.set_group_reaction(target_post uuid, reaction text)
returns void language plpgsql security definer set search_path = '' as $$
declare post_group uuid; post_owner uuid;
begin
  select p.group_id, p.owner_id into post_group, post_owner from public.group_posts p where p.id = target_post;
  if post_group is null or not public.is_group_member(post_group, auth.uid()) or public.users_blocked(auth.uid(), post_owner) then
    raise exception 'Photo unavailable' using errcode = '42501';
  end if;
  if reaction is null then
    delete from public.group_post_reactions where post_id = target_post and user_id = auth.uid();
  else
    insert into public.group_post_reactions(post_id, user_id, emoji) values (target_post, auth.uid(), reaction)
    on conflict (post_id, user_id) do update set emoji = excluded.emoji, created_at = now();
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Storage read access and the safety gate

create or replace function public.can_read_group_photo(object_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.group_posts p
    join public.group_members m on m.group_id = p.group_id and m.user_id = (select auth.uid())
    where p.storage_path = object_name
      and not public.users_blocked((select auth.uid()), p.owner_id)
  );
$$;
revoke all on function public.can_read_group_photo(text) from public, anon;
grant execute on function public.can_read_group_photo(text) to authenticated;

drop policy if exists "group member photo read" on storage.objects;
create policy "group member photo read" on storage.objects for select to authenticated
using (bucket_id = 'jello-photos' and public.can_read_group_photo(name));

-- Same safety gate as moment photos: a group photo row needs a fresh moderation approval.
create or replace function public.require_content_moderation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  owner uuid;
  approved_key text;
  bucket text;
  path text;
  object_version text;
begin
  if tg_table_name = 'photos' or tg_table_name = 'group_posts' then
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

drop trigger if exists moderate_new_group_photo on public.group_posts;
create trigger moderate_new_group_photo before insert on public.group_posts
  for each row execute function public.require_content_moderation();

-- ---------------------------------------------------------------------------------------------
-- Grants

revoke all on function public.create_group(text, uuid[]), public.rename_group(uuid, text),
  public.add_group_members(uuid, uuid[]), public.leave_group(uuid), public.list_my_groups(),
  public.list_group_members(uuid), public.create_group_invite(uuid), public.get_group_invite(text),
  public.accept_group_invite(text), public.reserve_group_photo_upload(bigint, text),
  public.attach_group_photo(text, integer, integer, uuid[]), public.list_group_posts(uuid, timestamptz, timestamptz),
  public.list_group_days(uuid, text, date, integer), public.set_group_reaction(uuid, text)
from public, anon;

grant execute on function public.create_group(text, uuid[]), public.rename_group(uuid, text),
  public.add_group_members(uuid, uuid[]), public.leave_group(uuid), public.list_my_groups(),
  public.list_group_members(uuid), public.create_group_invite(uuid), public.get_group_invite(text),
  public.accept_group_invite(text), public.reserve_group_photo_upload(bigint, text),
  public.attach_group_photo(text, integer, integer, uuid[]), public.list_group_posts(uuid, timestamptz, timestamptz),
  public.list_group_days(uuid, text, date, integer), public.set_group_reaction(uuid, text)
to authenticated;
