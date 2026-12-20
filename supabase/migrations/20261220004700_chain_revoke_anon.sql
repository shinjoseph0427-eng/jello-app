-- Supabase's default privileges grant anon EXECUTE on new public functions. Thread RPCs are
-- for signed-in people only (get_chain_invite stays public so invite links can show a preview).
revoke execute on function
  public.create_chain(text,text,text,integer), public.contribute_chain(uuid,text,text,boolean,text),
  public.pass_chain(uuid,uuid), public.decline_chain(uuid), public.finish_chain(uuid), public.get_chain(uuid),
  public.list_my_chains(), public.create_chain_invite(uuid), public.accept_chain_invite(text),
  public.accept_chain_turn(uuid), public.set_chain_export_consent(uuid,boolean), public.react_chain_contribution(uuid,text),
  public.is_chain_member(uuid,uuid), public.can_view_chain(uuid,uuid), public.notify_chain_viewers(uuid,uuid,text,text,text,text)
from anon;
