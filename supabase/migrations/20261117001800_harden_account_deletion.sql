-- Remove every private image belonging to a shared moment before cascading the account.
-- This includes the other participant's side, which would otherwise become an orphaned object.
create or replace function public.delete_my_account(confirmation text)
returns void
language plpgsql
security definer
set search_path = public, auth, storage
as $$
declare account_id uuid := auth.uid();
begin
  if account_id is null or confirmation <> 'DELETE' then
    raise exception 'Invalid confirmation';
  end if;

  delete from storage.objects object
   where object.bucket_id = 'jello-photos'
     and object.name in (
       select photo.storage_path
         from public.photos photo
         join public.moments moment on moment.id = photo.moment_id
        where account_id in (moment.initiator_id, moment.responder_id)
     );

  -- Also remove any abandoned upload that never reached the photos table.
  delete from storage.objects object
   where object.bucket_id = 'jello-photos'
     and (storage.foldername(object.name))[1] = account_id::text;

  delete from auth.users where id = account_id;
  if not found then raise exception 'Account not found'; end if;
end;
$$;

revoke all on function public.delete_my_account(text) from public;
grant execute on function public.delete_my_account(text) to authenticated;
