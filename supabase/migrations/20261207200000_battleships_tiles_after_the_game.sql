-- ============================================================
-- Battleships: the whole board, tiles and all, once the game is over
-- ============================================================
--
-- Asked for by Boris on 2026-12-07, after the boards went on the history card
-- (20261207170000): the boards were plain coloured squares, and he wants the
-- real tiles on them -- the board as it was played, with the hits and misses
-- over the pictures -- and then every tile, not only the ones a team went for.
--
-- A BATTLESHIPS TILE IS SECRET UNTIL THE GAME IS OVER, NOT FOR GOOD. While it
-- runs, a square shows nothing until a team locks it in or spends a pet-jar
-- preview on it: that is what keeps a team from planning its shots around the
-- easy tasks. tiles_for_team (20261003140000) opened the whole board for every
-- other mode once it started, and never for battleships -- not even after the
-- game. Once it is over there is nothing left to plan, and the board is dealt
-- afresh from the catalogue for every game (20260906210000 shuffles; nothing
-- copies a board from one game to the next), so a finished board says nothing
-- about where anything will be next time. So:
--
--   1. tiles_for_team opens a battleships board too, once the game is
--      'finished': its own team's board, the spectator's (20261207190000) and
--      the organiser's "View as team" all show every tile, name, picture and
--      task. Every other mode keeps exactly its old rule.
--
--   2. game_history() returns, for each battleships team, `art`: every tile
--      of the board the other side fired at, and whether that side had
--      uncovered it during the game,
--
--        art  [{"i": square, "icon": slug or null, "name": text,
--               "seen": true when locked in (fired or not) or previewed}, ...]
--
--      squares numbered in reading order like fleet, hit and miss. The site
--      dims the tiles nobody went for, so the shots still stand out.
--
-- A game re-opened by an organiser (admin_revoke_evidence taking back the shot
-- that ended it) is 'active' again and closes the board again at once. Anybody
-- who looked in between has seen the tasks behind the squares not yet taken --
-- not where the ships are, and both fleets are on show in that case anyway
-- (20261207170000). Accepted, for the same reason: a re-opened battleships is
-- an organiser correcting the last shot, not the middle of a game.
--
-- An icon may be null -- a tile nobody has drawn yet. The site borrows a
-- stand-in for those, as the game does (TileIcon.jsx).
--
-- Both functions are patched in place, the way 20261207190000 patches
-- admin_board_for_team, so what the modes have added to them since stays.

create function pg_temp.board_patch(p_fn text, p_old text, p_new text)
returns void
language plpgsql as $$
declare
  v_def text;
  v_n   int;
begin
  -- Line endings normalised, so a body once pasted from Windows still matches.
  v_def := replace(pg_get_functiondef(p_fn::regprocedure), E'\r', '');
  v_n   := (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old);
  if v_n <> 1 then
    raise exception 'board patch: % matched % times, expected exactly once: %',
      p_fn, v_n, left(p_old, 120);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- 1. The board opens when the game is over, battleships included.
select pg_temp.board_patch('tiles_for_team(uuid,uuid)',
$o$    select coalesce((select g.mode <> 'battleships' and g.status in ('active', 'finished')$o$,
$n$    select coalesce((select g.status = 'finished'
                            or (g.mode <> 'battleships' and g.status = 'active')$n$);

-- 2. Every tile on the history card's boards, and which ones the shooter saw.
select pg_temp.board_patch('game_history(int)',
$o$                        and c.status = 'fired' and c.result = 'miss'), '[]'::jsonb))
                 order by s.pl), '[]'::jsonb)$o$,
$n$                        and c.status = 'fired' and c.result = 'miss'), '[]'::jsonb),
                   -- Every tile of this board, and whether the other side
                   -- uncovered it: locked in (fired or not) or previewed.
                   'art', coalesce((
                     select jsonb_agg(jsonb_build_object(
                              'i', (t.row - 1) * v_game.grid_size + (t.col - 1),
                              'icon', t.icon, 'name', t.name,
                              'seen', exists (select 1 from tile_claims c
                                               where c.tile_id = t.id and c.team_id <> s.team_id)
                                   or exists (select 1 from pet_jar_previews pv
                                               where pv.tile_id = t.id and pv.team_id <> s.team_id))
                            order by t.row, t.col)
                       from tiles t
                      where t.game_id = v_game.id), '[]'::jsonb))
                 order by s.pl), '[]'::jsonb)$n$);
