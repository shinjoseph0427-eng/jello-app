-- Add the clean full-screen camera state while keeping the four split layouts.
alter table public.moments drop constraint if exists moments_layout_check;
alter table public.moments alter column layout set default 'full';
alter table public.moments add constraint moments_layout_check
  check (layout in ('full','left','right','top','bottom'));

create or replace function public.create_moment(target_id uuid, request_key uuid, selected_layout text default 'full')
returns uuid language plpgsql security definer set search_path=public as $$
declare actor uuid:=auth.uid(); moment_id uuid;
begin
  if actor is null or target_id is null or actor=target_id then raise exception 'Recipient is unavailable'; end if;
  if selected_layout not in ('full','left','right','top','bottom') then raise exception 'Invalid moment layout'; end if;
  if not exists(select 1 from friendships where user_low=least(actor,target_id) and user_high=greatest(actor,target_id))
     or exists(select 1 from blocks where (blocker_id=actor and blocked_id=target_id) or (blocker_id=target_id and blocked_id=actor)) then
    raise exception 'You can only send moments to available friends';
  end if;
  perform public.consume_user_budget('moment-create-hour',interval '1 hour',20,0,0);
  perform public.consume_user_budget('moment-create-day',interval '1 day',100,0,0);
  insert into moments(initiator_id,responder_id,idempotency_key,layout)
  values(actor,target_id,request_key,selected_layout)
  on conflict(initiator_id,idempotency_key) do update set idempotency_key=excluded.idempotency_key
  returning id into moment_id;
  return moment_id;
end $$;
revoke all on function public.create_moment(uuid,uuid,text) from public;
grant execute on function public.create_moment(uuid,uuid,text) to authenticated;
