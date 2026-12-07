-- ============================================================
-- Game history: the final map of a Territory and a Region Bingo
-- ============================================================
--
-- Asked for by Boris on 2026-12-07, after the bingo cards and the snakes
-- board went on the history card (20261207210000): Territory and Region
-- Bingo still showed only their standings. Their board is the world map, so
-- the card now draws that map as it stood when the game ended.
--
-- game_history() now also returns:
--
--   territory  per game, Territory only:
--                { "owners":  [{"place": key, "team_id": uuid, "home": bool}, ...],
--                  "bonuses": {"region key": points, ...} }
--              who held every place at the end, homes included, and what a
--              whole region was worth -- territory_state() without the
--              captures and attacks, which the map does not draw.
--
-- and on each standings row:
--
--   territory  slot, places, bonus      the team's colour, and its score in
--                                       parts ("12 places + 6 bonus")
--   regions    slot, regions_open,      the team's colour, the regions it
--              regions                  opened (the dots under a region's
--                                       name), and every region as that
--                                       team's map shows it:
--                [{"key", "opened", "complete", "funds", "funded_by",
--                  "points", "total", "need"}, ...]
--
-- null (or absent) for every other mode.
--
-- NOTHING NEW IS SHOWN. A Territory map is public from the first minute
-- (territory_state, 20261013120100). A Region Bingo team's regions are its
-- own while the game runs, but regions_state opens every region's totals once
-- the game is 'finished', and the dots for who opened what are public all
-- along (regions_standings). game_history lists finished games only.
--
-- Patched in place, the way 20261207210000 patches game_history(), so the
-- rest of it stays as it is. The helper has a name of its own: migrations
-- pushed together share one session, and pg_temp.history_patch from
-- 20261207210000 is still there when this one runs.

create function pg_temp.maps_patch(p_fn text, p_old text, p_new text)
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
    raise exception 'maps patch: % matched % times, expected exactly once: %',
      p_fn, v_n, left(p_old, 120);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- One more per game, cleared for each.
select pg_temp.maps_patch('game_history(int)',
$o$  v_jumps  jsonb;
$o$,
$n$  v_jumps  jsonb;
  v_map    jsonb;
$n$);

select pg_temp.maps_patch('game_history(int)',
$o$    v_jumps  := null;
$o$,
$n$    v_jumps  := null;
    v_map    := null;
$n$);

-- Territory: each team's colour and score in parts, and who held what.
select pg_temp.maps_patch('game_history(int)',
$o$                   'id', s.team_id, 'name', s.team_name, 'score', s.score,
$o$,
$n$                   'id', s.team_id, 'name', s.team_name, 'score', s.score,
                   'slot', s.slot, 'places', s.places, 'bonus', s.bonus,
$n$);

select pg_temp.maps_patch('game_history(int)',
$o$            from territory_standings(v_game.id) s;
$o$,
$n$            from territory_standings(v_game.id) s;

          v_map := territory_state(v_game.id) - 'captures' - 'attacks';
$n$);

-- Region Bingo: each team's colour, the regions it opened, and every region
-- as its own map shows it once the game is over.
select pg_temp.maps_patch('game_history(int)',
$o$                   'id', s.team_id, 'name', s.team_name, 'score', s.points,
$o$,
$n$                   'id', s.team_id, 'name', s.team_name, 'score', s.points,
                   'slot', s.slot,
                   'regions_open', to_jsonb(s.regions_open),
                   'regions', coalesce((
                     select jsonb_agg(jsonb_build_object(
                              'key', tr.region, 'opened', tr.opened,
                              'complete', tr.complete, 'funds', tr.funds,
                              'funded_by', tr.funded_by, 'points', tr.points,
                              'total', tt.total, 'need', tt.need)
                            order by tr.sort)
                       from regions_team_regions(v_game.id) tr
                       join regions_totals(v_game.id) tt on tt.region = tr.region
                      where tr.team_id = s.team_id), '[]'::jsonb),
$n$);

select pg_temp.maps_patch('game_history(int)',
$o$      'jumps',          v_jumps,
$o$,
$n$      'jumps',          v_jumps,
      'territory',      v_map,
$n$);
