alter table public.reports add column direct_message_id uuid
  references public.direct_messages(id) on delete set null;

create unique index reports_one_per_recipient_message
  on public.reports (reporter_id, direct_message_id)
  where direct_message_id is not null;

create or replace function public.report_direct_message(target_message_id uuid, report_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  reporter uuid := auth.uid();
  sender uuid;
begin
  if reporter is null then
    raise exception 'Sign in to report a message.' using errcode = '42501';
  end if;
  if report_reason is null or report_reason not in ('nudity','harassment','violence','impersonation','spam','other') then
    raise exception 'Choose a report reason.' using errcode = '22023';
  end if;
  select m.sender_id into sender
    from public.direct_messages m
   where m.id = target_message_id
     and m.recipient_id = reporter
     and m.deleted_at is null
   for key share;
  if not found then
    raise exception 'This message is no longer available to report.' using errcode = '42501';
  end if;
  insert into public.reports (reporter_id, reported_user_id, direct_message_id, reason)
    values (reporter, sender, target_message_id, report_reason)
    on conflict (reporter_id, direct_message_id) where direct_message_id is not null do nothing;
end;
$$;

revoke all on function public.report_direct_message(uuid, text) from public, anon;
grant execute on function public.report_direct_message(uuid, text) to authenticated;
