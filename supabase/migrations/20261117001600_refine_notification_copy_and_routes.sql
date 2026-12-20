-- Keep push and inbox copy human, short, and routed to the Friends inbox.
create or replace function public.queue_friend_request_notification()
returns trigger language plpgsql security definer set search_path=public as $$
declare actor_name text;
begin
  select coalesce(nullif(display_name,''),username,'Someone') into actor_name from profiles where id=new.sender_id;
  if tg_op='INSERT' and new.status='pending' then
    insert into notification_outbox(recipient_id,actor_id,event_type,entity_id,title,body,data,idempotency_key)
    values(new.recipient_id,new.sender_id,'friend_request',new.id,'Jello',actor_name||' wants to add you.',jsonb_build_object('url','/notifications','requestId',new.id),'friend-request:'||new.id::text)
    on conflict(idempotency_key) do nothing;
  elsif tg_op='UPDATE' and old.status='pending' and new.status='accepted' then
    select coalesce(nullif(display_name,''),username,'Your friend') into actor_name from profiles where id=new.recipient_id;
    insert into notification_outbox(recipient_id,actor_id,event_type,entity_id,title,body,data,idempotency_key)
    values(new.sender_id,new.recipient_id,'friend_accepted',new.id,'Jello','You and '||actor_name||' are now friends.',jsonb_build_object('url','/friends'),'friend-accepted:'||new.id::text)
    on conflict(idempotency_key) do nothing;
  end if;
  return new;
end;
$$;

create or replace function public.queue_moment_notification()
returns trigger language plpgsql security definer set search_path=public as $$
declare actor_name text;
begin
  if new.status=old.status then return new; end if;
  if new.status='waiting_for_friend' then
    select display_name into actor_name from profiles where id=new.initiator_id;
    insert into notification_outbox(recipient_id,actor_id,event_type,entity_id,title,body,data,idempotency_key)
    values(new.responder_id,new.initiator_id,'moment_received',new.id,'Jello',actor_name||' sent you a snap.',jsonb_build_object('url','/reply/'||new.id::text),'moment-received:'||new.id::text)
    on conflict(idempotency_key) do nothing;
  elsif new.status='completed' then
    select display_name into actor_name from profiles where id=new.responder_id;
    insert into notification_outbox(recipient_id,actor_id,event_type,entity_id,title,body,data,idempotency_key)
    values(new.initiator_id,new.responder_id,'moment_completed',new.id,'Jello',actor_name||' sent their side.',jsonb_build_object('url','/moments','momentId',new.id),'moment-completed:'||new.id::text)
    on conflict(idempotency_key) do nothing;
  end if;
  return new;
end;
$$;

create or replace function public.queue_public_consent_notification()
returns trigger language plpgsql security definer set search_path=public as $$
declare target moments%rowtype; recipient uuid; actor_name text; approvals integer;
begin
  select * into target from moments where id=new.moment_id;
  recipient:=case when target.initiator_id=new.user_id then target.responder_id else target.initiator_id end;
  select display_name into actor_name from profiles where id=new.user_id;
  select count(*)::integer into approvals from moment_public_consents where moment_id=new.moment_id;
  if approvals=1 then
    insert into notification_outbox(recipient_id,actor_id,event_type,entity_id,title,body,data,idempotency_key)
    values(recipient,new.user_id,'public_approval_requested',new.moment_id,'Jello',actor_name||' wants to share your moment.',jsonb_build_object('url','/moments','momentId',new.moment_id),'public-approval:'||new.moment_id::text||':'||new.user_id::text)
    on conflict(idempotency_key) do nothing;
  elsif approvals=2 then
    insert into notification_outbox(recipient_id,actor_id,event_type,entity_id,title,body,data,idempotency_key)
    values(recipient,new.user_id,'moment_published',new.moment_id,'Jello','Your moment with '||actor_name||' is now public.',jsonb_build_object('url','/moments','momentId',new.moment_id),'moment-published:'||new.moment_id::text||':'||new.user_id::text)
    on conflict(idempotency_key) do nothing;
  end if;
  return new;
end;
$$;
