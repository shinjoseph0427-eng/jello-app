-- Client writes must take the relationship, rate-limit and upload-validation RPC paths.
revoke insert, update, delete on public.moments, public.photos, public.friend_requests
from public, anon, authenticated;

drop policy if exists "moments initiator create" on public.moments;
drop policy if exists "photos owner create" on public.photos;
drop policy if exists "friend request sender create" on public.friend_requests;

revoke execute on function public.create_moment(uuid,uuid,text),
  public.attach_moment_photo(uuid,smallint,text,integer,integer),
  public.reserve_moment_photo_upload(uuid,smallint,bigint,text),
  public.send_friend_request(uuid)
from public, anon;

revoke execute on function public.consume_user_budget(text,interval,integer,bigint,bigint)
from public, anon, authenticated;

-- An upsert retry also needs SELECT, including before the final photo row exists.
-- The temporary rule applies only to the account that reserved this object.
create policy "reserved moment photo owner read" on storage.objects for select to authenticated
using (bucket_id = 'jello-photos' and public.has_active_upload_reservation(name, 'jello-photos'));
