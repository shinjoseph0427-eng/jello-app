create table if not exists public.launch_notifications (
  email text primary key,
  created_at timestamptz not null default now()
);

alter table public.launch_notifications enable row level security;
revoke all on table public.launch_notifications from public, anon, authenticated;

create or replace function public.request_launch_notification(email_address text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_email text := lower(trim(email_address));
begin
  if normalized_email is null or length(normalized_email) > 254
     or normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Invalid email address' using errcode = '22023';
  end if;

  insert into public.launch_notifications (email)
  values (normalized_email)
  on conflict (email) do nothing;
end;
$$;

revoke all on function public.request_launch_notification(text) from public;
grant execute on function public.request_launch_notification(text) to anon, authenticated;
