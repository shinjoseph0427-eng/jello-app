-- Apply the baseline before delivery, including for clients with no moderation API.
create function public.filter_objectionable_chat_text()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  message_text text;
begin
  if new.kind is distinct from 'text' then
    return new;
  end if;

  message_text := pg_catalog.lower(normalize(new.body, NFKC));

  -- Limit the baseline to explicit abuse. Short or ambiguous words are not blocked.
  if message_text ~ '\m(kill yourself|go kill yourself|go hang yourself)\M'
    or message_text ~ '(자살해라|죽어버려|목매달아라)'
  then
    raise exception using
      errcode = '23514',
      message = 'This message could not be sent under Jello''s safety rules.';
  end if;
  return new;
end;
$$;

create trigger filter_chat_text_before_delivery
before insert or update of body, kind on public.direct_messages
for each row execute function public.filter_objectionable_chat_text();
