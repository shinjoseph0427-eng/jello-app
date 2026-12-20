-- This gate starts disabled. Enable it only after the provider and compatible clients are verified.
create table public.content_moderation_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  review_only boolean not null default false
);
insert into public.content_moderation_settings default values;

create table public.content_moderation_approvals (
  owner_id uuid not null references auth.users(id) on delete cascade,
  content_key text not null,
  expires_at timestamptz not null default (now() + interval '10 minutes'),
  primary key (owner_id, content_key)
);
create index content_moderation_approvals_expiry_idx
  on public.content_moderation_approvals(expires_at);

alter table public.content_moderation_settings enable row level security;
alter table public.content_moderation_approvals enable row level security;
revoke all on public.content_moderation_settings, public.content_moderation_approvals
  from public, anon, authenticated;
grant select on public.content_moderation_settings to service_role;
grant select, insert, update, delete on public.content_moderation_approvals to service_role;

create function public.reserve_moderation_budget(actor_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare events integer;
begin
  insert into public.user_rate_windows(user_id, action, window_start, event_count, byte_count)
  values (actor_id, 'content-moderation-minute', date_trunc('minute', now()), 1, 0)
  on conflict (user_id, action, window_start) do update
    set event_count = public.user_rate_windows.event_count + 1
    where public.user_rate_windows.event_count < 30
  returning event_count into events;
  return events is not null;
end $$;
revoke execute on function public.reserve_moderation_budget(uuid) from public, anon, authenticated;
grant execute on function public.reserve_moderation_budget(uuid) to service_role;

create function public.require_content_moderation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  owner uuid;
  approved_key text;
  bucket text;
  path text;
  object_version text;
begin
  if tg_table_name = 'photos' then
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

create trigger moderate_new_moment_photo before insert on public.photos
  for each row execute function public.require_content_moderation();
create trigger moderate_new_message before insert on public.direct_messages
  for each row execute function public.require_content_moderation();
create trigger moderate_changed_avatar before insert or update of avatar_path on public.profiles
  for each row execute function public.require_content_moderation();
