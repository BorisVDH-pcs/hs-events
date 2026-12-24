-- Put back every moderator that scripts/moderators-off.sql switched off, with
-- who granted it and when. Modes given out in the meantime are kept.
--
-- Left out: an account that has since been deleted, and one that has since
-- become an admin, which covers every mode already.
--
-- Run in the Supabase SQL editor.

do $on$
declare
  v_n int;
begin
  if to_regclass('public.moderator_modes_off') is null then
    raise exception 'Nothing to put back: moderators-off.sql has not been run';
  end if;

  insert into moderator_modes (profile_id, mode, granted_by, granted_at)
  select o.profile_id, o.mode, g.id, o.granted_at
    from moderator_modes_off o
    join profiles p on p.id = o.profile_id and not p.is_admin
    left join profiles g on g.id = o.granted_by
  on conflict (profile_id, mode) do nothing;
  get diagnostics v_n = row_count;

  drop table moderator_modes_off;
  raise notice 'Moderators are back on: % grant(s) restored.', v_n;
end
$on$;
