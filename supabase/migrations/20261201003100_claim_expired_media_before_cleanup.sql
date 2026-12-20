alter table public.media_upload_reservations
  add column cleanup_claimed_at timestamptz;

alter table public.media_upload_reservations
  drop constraint media_upload_reservations_status_check,
  add constraint media_upload_reservations_status_check
    check (status in ('reserved','completed','expired','purging'));

create index media_reservations_cleanup_due_idx
  on public.media_upload_reservations (expires_at, path)
  where status in ('reserved','purging') or (status = 'expired' and cleanup_claimed_at is null);

-- Moment uploads reuse a deterministic path. While a worker holds the cleanup
-- claim, a retry must wait rather than write an object that is about to be removed.
create function public.guard_media_reservation_cleanup()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status = 'purging' and new.status = 'reserved' then
    raise exception 'Upload cleanup in progress';
  end if;
  return new;
end $$;

revoke execute on function public.guard_media_reservation_cleanup() from public, anon, authenticated;
create trigger guard_media_reservation_cleanup
  before update of status on public.media_upload_reservations
  for each row execute function public.guard_media_reservation_cleanup();

create function public.claim_expired_media_uploads(batch_size integer default 500)
returns table(path text, bucket_id text, cleanup_claimed_at timestamptz)
language sql set search_path = '' as $$
  with candidates as (
    select r.path from public.media_upload_reservations r
    where r.expires_at < now() and (
      r.status = 'reserved'
      or (r.status = 'expired' and r.cleanup_claimed_at is null)
      or (r.status = 'purging' and r.cleanup_claimed_at < now() - interval '30 minutes')
    )
    order by r.expires_at, r.path
    limit least(greatest(coalesce(batch_size, 500), 1), 500)
    for update skip locked
  )
  update public.media_upload_reservations r
  set status = 'purging', cleanup_claimed_at = now()
  from candidates c where c.path = r.path
  returning r.path, r.bucket_id, r.cleanup_claimed_at;
$$;

revoke execute on function public.claim_expired_media_uploads(integer) from public, anon, authenticated;
grant execute on function public.claim_expired_media_uploads(integer) to service_role;
