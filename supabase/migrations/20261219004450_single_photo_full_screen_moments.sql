-- Preserve older completed pairs. Prevent newly attaching a reply to a full-screen photo.
create or replace function public.guard_full_screen_moment_reply()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.side = 2 and exists (
    select 1 from public.moments m where m.id = new.moment_id and m.layout = 'full'
  ) then
    raise exception 'Full-screen photos do not accept a second side';
  end if;
  return new;
end;
$$;

create trigger guard_full_screen_moment_reply
before insert on public.photos
for each row execute function public.guard_full_screen_moment_reply();
