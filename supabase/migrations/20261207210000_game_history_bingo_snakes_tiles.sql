-- ============================================================
-- Game history: a bingo's cards and a snakes' board, with their tiles
-- ============================================================
--
-- Asked for by Boris on 2026-12-07, after the battleships boards went on the
-- history card with their real tiles (20261207200000): "do the same for bingo
-- cards in game history -- for any game that has tiles it should be like
-- that". A bingo card was a grid of blank squares, filled where a team
-- finished one; a snakes and ladders showed no board at all.
--
-- game_history() now also returns, per game:
--
--   tiles  bingo:  [{"i": square, "icon": slug or null, "name": text}, ...]
--                  every tile of the card, squares in reading order like
--                  each team's `done`
--          snakes: [{"position": 1..100, "icon": ..., "name": ...}, ...]
--                  every square with a task, numbered as the board numbers
--                  them
--   jumps  snakes: [{"from": square, "to": square}, ...] -- the snakes and
--                  ladders, as admin_board_for_team sends them
--
-- and a snakes team's `slot`, which picks its marker's colour on the board.
-- null for every other mode.
--
-- NOTHING NEW IS SHOWN. A bingo card and a snakes board are open to every
-- team from the moment the game starts (tiles_for_team, 20261003140000), and
-- game_history lists finished games only, under the same hidden-game rule as
-- before.
--
-- Territory and Region Bingo are not here: their board is the world map, with
-- a tile only inside a place or a region once zoomed in. "View the game"
-- (20261207190000) opens those as they are.
--
-- Patched in place, the way 20261207200000 patches game_history(), so the
-- rest of it stays as it is.

create function pg_temp.history_patch(p_fn text, p_old text, p_new text)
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
    raise exception 'history patch: % matched % times, expected exactly once: %',
      p_fn, v_n, left(p_old, 120);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- Two more per game, cleared for each.
select pg_temp.history_patch('game_history(int)',
$o$  v_broken boolean;
$o$,
$n$  v_broken boolean;
  v_tiles  jsonb;
  v_jumps  jsonb;
$n$);

select pg_temp.history_patch('game_history(int)',
$o$    v_broken := false;
$o$,
$n$    v_broken := false;
    v_tiles  := null;
    v_jumps  := null;
$n$);

-- A bingo's card: every tile, in the reading order `done` uses.
select pg_temp.history_patch('game_history(int)',
$o$            from bingo_standings(v_game.id) b;
$o$,
$n$            from bingo_standings(v_game.id) b;

          select jsonb_agg(jsonb_build_object(
                   'i', (t.row - 1) * v_game.grid_size + (t.col - 1),
                   'icon', t.icon, 'name', t.name)
                 order by t.row, t.col)
            into v_tiles
            from tiles t
           where t.game_id = v_game.id;
$n$);

-- A snakes' board: its tasks by square, its snakes and ladders, and each
-- team's colour.
select pg_temp.history_patch('game_history(int)',
$o$                   'id', s.team_id, 'name', s.team_name, 'score', s.board_tile,
$o$,
$n$                   'id', s.team_id, 'name', s.team_name, 'score', s.board_tile,
                   'slot', s.slot,
$n$);

select pg_temp.history_patch('game_history(int)',
$o$            from snakes_standings(v_game.id) s;
$o$,
$n$            from snakes_standings(v_game.id) s;

          select jsonb_agg(jsonb_build_object(
                   'position', t.position, 'icon', t.icon, 'name', t.name)
                 order by t.position)
            into v_tiles
            from tiles t
           where t.game_id = v_game.id;

          select jsonb_agg(jsonb_build_object('from', j.from_tile, 'to', j.to_tile)
                 order by j.from_tile)
            into v_jumps
            from board_jumps j
           where j.game_id = v_game.id;
$n$);

select pg_temp.history_patch('game_history(int)',
$o$      'board_size',     case when v_game.mode in ('bingo', 'battleships') then v_game.grid_size end,
$o$,
$n$      'board_size',     case when v_game.mode in ('bingo', 'battleships') then v_game.grid_size end,
      'tiles',          v_tiles,
      'jumps',          v_jumps,
$n$);
