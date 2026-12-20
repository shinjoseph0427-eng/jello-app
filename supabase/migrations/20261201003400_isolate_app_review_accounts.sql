-- Keep the App Review fixtures inside their own social graph.
create function public.is_app_review_account(account_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
    where u.id = account_id and u.raw_app_meta_data->'review_demo' = 'true'::jsonb
  );
$$;
revoke execute on function public.is_app_review_account(uuid) from public, anon, authenticated;

create function public.guard_app_review_cohort()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  left_id uuid;
  right_id uuid;
begin
  if tg_table_name = 'friendships' then
    left_id := new.user_low;
    right_id := new.user_high;
  elsif tg_table_name = 'moments' then
    left_id := new.initiator_id;
    right_id := new.responder_id;
  else
    left_id := new.sender_id;
    right_id := new.recipient_id;
  end if;
  if public.is_app_review_account(left_id) <> public.is_app_review_account(right_id) then
    raise exception 'Profile unavailable';
  end if;
  return new;
end $$;
revoke execute on function public.guard_app_review_cohort() from public, anon, authenticated;

create trigger guard_review_friend_request before insert or update of sender_id,recipient_id on public.friend_requests
  for each row execute function public.guard_app_review_cohort();
create trigger guard_review_friendship before insert or update of user_low,user_high on public.friendships
  for each row execute function public.guard_app_review_cohort();
create trigger guard_review_moment before insert or update of initiator_id,responder_id on public.moments
  for each row execute function public.guard_app_review_cohort();
create trigger guard_review_direct_message before insert or update of sender_id,recipient_id on public.direct_messages
  for each row execute function public.guard_app_review_cohort();

create or replace function public.search_profiles(query text, result_limit integer default 20)
returns table(id uuid, username text, display_name text, avatar_path text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username, p.display_name, p.avatar_path
  from public.profiles p
  where auth.uid() is not null
    and p.id <> auth.uid()
    and lower(p.username) = lower(trim(leading '@' from trim(query)))
    and public.is_app_review_account(p.id) = public.is_app_review_account(auth.uid())
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = auth.uid() and b.blocked_id = p.id)
         or (b.blocker_id = p.id and b.blocked_id = auth.uid())
    )
  limit 1;
$$;
revoke execute on function public.search_profiles(text,integer) from public, anon;
grant execute on function public.search_profiles(text,integer) to authenticated;

create or replace function public.get_friend_invite(raw_token text)
returns table(sender_id uuid, username text, display_name text, avatar_path text, expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username, p.display_name, p.avatar_path, i.expires_at
  from public.friend_invites i join public.profiles p on p.id = i.sender_id
  where i.token_hash = encode(extensions.digest(raw_token, 'sha256'), 'hex')
    and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
    and public.is_app_review_account(i.sender_id) = public.is_app_review_account(auth.uid())
  limit 1;
$$;
