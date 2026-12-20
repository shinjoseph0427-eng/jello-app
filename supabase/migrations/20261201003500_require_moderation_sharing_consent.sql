alter table public.content_moderation_settings
  add constraint moderation_modes_are_exclusive check (not (enabled and review_only));

create table public.content_moderation_consents (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  policy_version integer not null check (policy_version > 0),
  consented_at timestamptz not null default now()
);

alter table public.content_moderation_consents enable row level security;
revoke all on public.content_moderation_consents from public, anon, authenticated;
grant select on public.content_moderation_consents to authenticated, service_role;
create policy read_own_content_moderation_consent on public.content_moderation_consents
  for select to authenticated using (owner_id = (select auth.uid()));

create function public.set_content_moderation_consent(expected_owner uuid, accepted_version integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null or expected_owner is distinct from owner_id then
    raise exception 'Sign in to manage your safety preferences';
  end if;

  if accepted_version is null then
    delete from public.content_moderation_consents c where c.owner_id = expected_owner;
    delete from public.content_moderation_approvals a where a.owner_id = expected_owner;
  elsif accepted_version = 1 then
    insert into public.content_moderation_consents(owner_id, policy_version)
    values (expected_owner, accepted_version)
    on conflict on constraint content_moderation_consents_pkey do update
      set policy_version = excluded.policy_version, consented_at = now()
      where content_moderation_consents.policy_version is distinct from excluded.policy_version;
  else
    raise exception 'Update Jello to review the current safety notice';
  end if;
end $$;

revoke execute on function public.set_content_moderation_consent(uuid,integer) from public, anon;
grant execute on function public.set_content_moderation_consent(uuid,integer) to authenticated;
