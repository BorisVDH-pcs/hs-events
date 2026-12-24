-- Switch every moderator off, at once. Admins and players are not affected.
-- scripts/moderators-on.sql puts them all back as they were.
--
-- Everything a moderator may do comes from their rows in moderator_modes:
-- is_moderator(), may_run_mode(), may_manage_game() and my_moderator_modes()
-- read that table, and every other check goes through those. So this moves the
-- rows aside and changes no function, which means a function added later needs
-- nothing here. scripts/moderators-off-smoke-test.sql checks both halves, and
-- fails if anything new starts reading the table directly.
--
-- It works from the next thing a moderator presses. A console they already
-- have open keeps its buttons until they reload, and every one is refused.
--
-- An admin can still give somebody modes on the Accounts screen while this is
-- off, and those work. Running it twice is safe.
--
-- To switch off ONE moderator, use the Accounts screen instead.
--
-- Run in the Supabase SQL editor.

do $off$
declare
  v_n int;
begin
  if to_regclass('public.moderator_modes_off') is null then
    create table moderator_modes_off (
      like moderator_modes including defaults,
      primary key (profile_id, mode)
    );
    -- Locked like moderator_modes: no policy, and nothing granted.
    alter table moderator_modes_off enable row level security;
    revoke all on moderator_modes_off from public, anon, authenticated;
  end if;

  insert into moderator_modes_off (profile_id, mode, granted_by, granted_at)
  select profile_id, mode, granted_by, granted_at from moderator_modes
  on conflict (profile_id, mode) do nothing;

  delete from moderator_modes where true;
  get diagnostics v_n = row_count;
  raise notice 'Moderators are off: % grant(s) set aside.', v_n;
end
$off$;
