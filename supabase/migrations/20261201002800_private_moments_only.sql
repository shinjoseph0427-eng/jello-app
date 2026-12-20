-- Retire public distribution while preserving photos, captions, and consent history.
revoke all on function public.set_moment_public_consent(uuid, boolean, text),
  public.list_public_moments(integer, timestamptz),
  public.list_public_moments_v2(integer, integer),
  public.toggle_public_moment_like(uuid),
  public.record_public_moment_impressions(uuid[])
from public, anon, authenticated;

revoke all on public.public_moment_likes, public.public_moment_impressions
from public, anon, authenticated;

update public.moments set visibility = 'private' where visibility <> 'private';
alter table public.moments add constraint moments_private_only check (visibility = 'private');
update storage.buckets set public = false where id = 'jello-photos';

create function public.can_read_private_moment_photo(object_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.photos p join public.moments m on m.id = p.moment_id
    where p.storage_path = object_name
      and (select auth.uid()) in (m.initiator_id, m.responder_id)
      and m.status not in ('cancelled', 'failed')
      and not exists (
        select 1 from public.blocks b
        where (b.blocker_id = m.initiator_id and b.blocked_id = m.responder_id)
           or (b.blocker_id = m.responder_id and b.blocked_id = m.initiator_id)
      )
  );
$$;
revoke all on function public.can_read_private_moment_photo(text) from public, anon;
grant execute on function public.can_read_private_moment_photo(text) to authenticated;

drop policy if exists "photo object participant or public read" on storage.objects;
drop policy if exists "photo object participant read" on storage.objects;
create policy "private moment participant photo read" on storage.objects for select to authenticated
using (bucket_id = 'jello-photos' and public.can_read_private_moment_photo(name));

-- Suppress historical public activity without deleting it.
update public.notification_inbox
set dismissed_at = coalesce(dismissed_at, now())
where event_type in ('public_approval_requested', 'moment_published')
   or data->>'url' = '/discover';

update public.notification_outbox
set status = 'cancelled', processed_at = now()
where status in ('pending', 'failed')
  and (event_type in ('public_approval_requested', 'moment_published') or data->>'url' = '/discover');
