-- ============================================================
-- Deleting a game is an admin's job again
-- ============================================================
--
-- The moderator sweep (20261025130000) let a moderator delete games in their
-- own mode. docs/moderator-role.md marked that as worth revisiting: they could
-- delete a game but not reset one, and delete is the less reversible of the
-- two. It was lost by accident on 2026-10-26 and put back by 20261221120000.
--
-- Decided 2026-12-24 (Boris): admins only, this time on purpose. A delete
-- takes every entry, screenshot, team and feed line with it and cannot be
-- undone; since 20261221130000 it takes a challenge's Wise Old Man competition
-- too; and for a board game nothing records who did it.
--
-- Patched in the live definition, not written out again: one fragment changes
-- and must match exactly once, so the Wise Old Man delete that 20261221130000
-- added to this function stays. Everything else a moderator may do is as it
-- was, the Wise Old Man deletes card included.
--
-- scripts/challenge-smoke-test.sql checks that a challenge moderator is
-- refused and an admin is not.

do $patch$
declare
  v_def text;
  v_n   int;
  v_fn  constant text := 'admin_delete_game(uuid)';
  v_pat constant text :=
    'if not may_manage_game\(p_game_id\) then raise exception ''Not your game''; end if;';
  v_rep constant text :=
    'if not is_admin() then raise exception ''Admins only''; end if;';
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

  v_def := pg_get_functiondef(v_fn::regprocedure);
  if v_def ~ 'may_manage_game' or v_def !~ 'if not is_admin\(\)' then
    raise exception 'nothing patched -- % is not admin only', v_fn;
  end if;
  if v_def !~ 'perform challenge_wom_destroy\(p_game_id\);' then
    raise exception 'nothing patched -- % no longer asks Wise Old Man', v_fn;
  end if;
end
$patch$;
