-- Thread notifications speak the open-spots model: the Thread's name is the title,
-- the body says what changed and how many spots are left. Non-destructive (function only).
create or replace function public.notify_chain_viewers(target_chain uuid, actor uuid, event text, note_title text, note_body text, key_prefix text)
returns void language plpgsql security definer set search_path = '' as $$
declare thread_title text; spots integer; total integer; body text := note_body;
begin
  select coalesce(nullif(btrim(c.title),''),'Your Thread') into thread_title from public.chains c where c.id = target_chain;
  select count(*) into total from public.chain_contributions where chain_id = target_chain;
  if event = 'chain_completed' then
    body := 'Complete. Watch all '||total::text||' moments together.';
  elsif event = 'chain_grew' then
    spots := public.chain_spots_left(target_chain);
    body := note_body||case when spots = 1 then ' 1 spot left.' when spots > 1 then ' '||spots::text||' spots left.' else '' end;
  end if;
  insert into public.notification_outbox(recipient_id,actor_id,event_type,entity_id,title,body,data,idempotency_key)
  select v.user_id, actor, event, target_chain, coalesce(thread_title, note_title), body,
    jsonb_build_object('url','/chains/'||target_chain::text), key_prefix||':'||v.user_id::text
  from (select c.creator_id as user_id from public.chains c where c.id = target_chain
        union select p.user_id from public.chain_participants p where p.chain_id = target_chain and p.state in ('accepted','contributed')) v
  where v.user_id <> actor and not public.users_blocked(actor, v.user_id)
  on conflict(idempotency_key) do nothing;
end $$;
revoke all on function public.notify_chain_viewers(uuid,uuid,text,text,text,text) from public, anon, authenticated;

-- Opening a Thread clears its notifications, so the inbox and app badge stay honest.
create or replace function public.mark_entity_notifications_read(target_entity uuid)
returns integer language sql security definer set search_path = public as $$
  with done as (
    update notification_inbox set read_at = now()
    where recipient_id = auth.uid() and entity_id = target_entity and read_at is null and dismissed_at is null
    returning 1)
  select count(*)::integer from done;
$$;
revoke all on function public.mark_entity_notifications_read(uuid) from public, anon;
grant execute on function public.mark_entity_notifications_read(uuid) to authenticated;
