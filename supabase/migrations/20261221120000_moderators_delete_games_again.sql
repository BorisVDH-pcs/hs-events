-- ============================================================
-- Moderators may delete their own mode's games again
-- ============================================================
--
-- The moderator sweep (20261025130000) gave a moderator the organiser's tools
-- for the modes they run, deleting a game among them: admin_delete_game's
-- guard became `may_manage_game(p_game_id)` / 'Not your game', and the sweep
-- checked afterwards that "Admins only" was gone from it.
--
-- A day later it was back. 20261026170000 (delete a challenge's Wise Old Man
-- competition with it) and 20261026180000 (take that out again) each rewrote
-- admin_delete_game from the copy in 0006, which predates the sweep and says
-- `if not is_admin() then raise exception 'Admins only'`. The sweep had made
-- its change in the database, not in that file, so both migrations put the old
-- guard back without either saying so. Since 2026-10-26 a moderator deleting
-- a game in their own mode -- the Discord mod's own test challenge -- has been
-- told "Admins only". This is the trap docs/challenge-mode.md describes under
-- "The shared functions are patched, not rewritten".
--
-- Of the 43 functions the sweep changed, this is the only one that lost its
-- guard; the other 42 still read what the sweep wrote.
--
-- So this patches the live definition the way the sweep did, rather than
-- writing the function out again: one fragment changes, and it must match
-- exactly once or nothing is applied. scripts/challenge-smoke-test.sql now
-- checks that a challenge moderator can delete a challenge, and that a player
-- and a bingo moderator cannot.
--
-- What deleting does is unchanged: the game and everything under it go by
-- cascade, a challenge's Wise Old Man competition is left on wiseoldman.net,
-- and the console warns about that before it deletes (Admin.jsx).

do $patch$
declare
  v_def text;
  v_n   int;
  v_fn  constant text := 'admin_delete_game(uuid)';
  v_pat constant text :=
    'if not is_admin\(\) then raise exception ''Admins only''; end if;';
  v_rep constant text :=
    'if not may_manage_game(p_game_id) then raise exception ''Not your game''; end if;';
begin
  if to_regprocedure(v_fn) is null then
    raise exception 'nothing patched -- % does not exist', v_fn;
  end if;

  v_def := pg_get_functiondef(v_fn::regprocedure);
  select count(*) into v_n from regexp_matches(v_def, v_pat, 'g');
  if v_n <> 1 then
    raise exception 'nothing patched -- %: its anchor matched % times, expected 1', v_fn, v_n;
  end if;

  execute regexp_replace(v_def, v_pat, v_rep);

  if pg_get_functiondef(v_fn::regprocedure) ~ 'is_admin\(\)' then
    raise exception 'nothing patched -- % still asks is_admin()', v_fn;
  end if;
end
$patch$;
