-- ============================================================
-- Game history: the boards of a finished battleships game
-- ============================================================
--
-- Asked for by Boris on 2026-12-07, after Game history went live: a
-- battleships card showed "5 - 3, ships sunk" and nothing else, and the boards
-- are the story of how it went. game_history() (20261207150000) now also
-- returns, for each battleships team, its fleet and the shots the other side
-- fired at it, and the card draws both boards when opened.
--
-- THE FLEETS STOP BEING SECRET WHEN THE GAME IS OVER. ships and ship_cells are
-- readable only by their own team (0001, ships_own_team), and that rule stays:
-- this function is security definer and returns them only for a game whose
-- status is 'finished', which is the only kind it lists. A game that is
-- re-opened (admin_revoke_evidence taking back the shot that ended it) drops
-- out of the list again at once, but anybody who looked in between has seen
-- both fleets. That is accepted: the boards are the point of the card, and a
-- re-opened battleships is an organiser correcting the last shot, not the
-- middle of a game.
--
-- Squares are numbered in reading order, (row - 1) * grid_size + (col - 1),
-- the same as a bingo's `done`, so one rule draws both. Per team:
--
--   fleet  [[square, ...], ...]  one array per ship, in board order
--   hit    [square, ...]         the other side's shots that found a ship
--   miss   [square, ...]         and the ones that found water
--
-- and board_size is now sent for battleships as well as bingo.
--
-- Everything else is 20261207150000 unchanged.

create or replace function game_history(p_limit int default 100)
returns jsonb
language plpgsql stable
security definer set search_path = public as $fn$
declare
  v_uid    uuid := auth.uid();
  v_game   games%rowtype;
  v_setup  jsonb;
  v_rows   jsonb;
  v_mine   uuid;
  v_win    uuid;
  v_out    int;
  v_broken boolean;
  v_list   jsonb := '[]'::jsonb;
begin
  if v_uid is null then return '[]'::jsonb; end if;

  for v_game in
    select g.*
      from games g
     where g.status = 'finished'
       -- The same rule as game_signup_list (20261121140000).
       and (not g.hidden
            or may_manage_game(g.id)
            or exists (select 1 from game_signups s
                        where s.game_id = g.id and s.profile_id = v_uid)
            or exists (select 1 from team_members tm
                         join teams t on t.id = tm.team_id
                        where t.game_id = g.id and tm.profile_id = v_uid))
     order by coalesce(g.ended_at, g.starts_at, g.created_at) desc
     limit greatest(1, least(coalesce(p_limit, 100), 500))
  loop
    v_rows   := '[]'::jsonb;
    v_setup  := null;
    v_out    := null;
    v_broken := false;
    v_win    := v_game.winner_team_id;

    -- The caller's team. If they sit on both (0024 keeps that legal, for
    -- testing), the name-first one, as my_team_in_game() and listMyGames do.
    select t.id into v_mine
      from team_members tm
      join teams t on t.id = tm.team_id
     where t.game_id = v_game.id and tm.profile_id = v_uid
     order by t.name
     limit 1;

    begin
      case v_game.mode

        when 'battleships' then
          -- team_scores has no place and sorts by name. The winner sank the
          -- whole fleet, so it is first; the rest by ships sunk, then hits.
          v_out := coalesce(array_length(v_game.fleet, 1), 0);
          select coalesce(jsonb_agg(jsonb_build_object(
                   'id', s.team_id, 'name', s.team_name, 'score', s.ships_sunk,
                   'place', s.pl,
                   'players', (select count(*) from team_members tm where tm.team_id = s.team_id),
                   -- This team's own ships, one array of squares each.
                   'fleet', coalesce((
                     select jsonb_agg(h.cells order by h.first)
                       from (select jsonb_agg((sc.row - 1) * v_game.grid_size + (sc.col - 1)
                                              order by sc.row, sc.col) as cells,
                                    min((sc.row - 1) * v_game.grid_size + (sc.col - 1)) as first
                               from ship_cells sc
                              where sc.team_id = s.team_id
                              group by sc.ship_id) h), '[]'::jsonb),
                   -- The other side's shots at it. Fired only: a square that
                   -- was claimed and never fired is not a shot.
                   'hit', coalesce((
                     select jsonb_agg((t.row - 1) * v_game.grid_size + (t.col - 1)
                                      order by t.row, t.col)
                       from tile_claims c
                       join tiles t on t.id = c.tile_id
                      where t.game_id = v_game.id and c.team_id <> s.team_id
                        and c.status = 'fired' and c.result = 'hit'), '[]'::jsonb),
                   'miss', coalesce((
                     select jsonb_agg((t.row - 1) * v_game.grid_size + (t.col - 1)
                                      order by t.row, t.col)
                       from tile_claims c
                       join tiles t on t.id = c.tile_id
                      where t.game_id = v_game.id and c.team_id <> s.team_id
                        and c.status = 'fired' and c.result = 'miss'), '[]'::jsonb))
                 order by s.pl), '[]'::jsonb)
            into v_rows
            from (select ts.*,
                         (row_number() over (
                            order by coalesce(ts.team_id = v_game.winner_team_id, false) desc,
                                     ts.ships_sunk desc, ts.hits desc, ts.team_name))::int as pl
                    from team_scores(v_game.id) ts) s;

        when 'bingo' then
          -- `done` is the card in reading order, 0 .. n*n-1. tiles.position is
          -- on battleships' 10-wide numbering whatever the card size, which is
          -- no use to a 5x5 thumbnail.
          v_out := v_game.grid_size * v_game.grid_size;
          select coalesce(jsonb_agg(jsonb_build_object(
                   'id', b.team_id, 'name', b.team_name, 'score', b.tiles_completed,
                   'place', b.place,
                   'players', (select count(*) from team_members tm where tm.team_id = b.team_id),
                   'done', coalesce((
                     select jsonb_agg((t.row - 1) * v_game.grid_size + (t.col - 1)
                                      order by t.row, t.col)
                       from tiles t
                      where t.id = any(b.completed_tile_ids)), '[]'::jsonb))
                 order by b.place), '[]'::jsonb)
            into v_rows
            from bingo_standings(v_game.id) b;

        when 'snakes' then
          v_out := 100;
          select coalesce(jsonb_agg(jsonb_build_object(
                   'id', s.team_id, 'name', s.team_name, 'score', s.board_tile,
                   'place', s.place,
                   'players', (select count(*) from team_members tm where tm.team_id = s.team_id))
                 order by s.place), '[]'::jsonb)
            into v_rows
            from snakes_standings(v_game.id) s;

        when 'territory' then
          select coalesce(jsonb_agg(jsonb_build_object(
                   'id', s.team_id, 'name', s.team_name, 'score', s.score,
                   'place', s.place,
                   'players', (select count(*) from team_members tm where tm.team_id = s.team_id))
                 order by s.place), '[]'::jsonb)
            into v_rows
            from territory_standings(v_game.id) s;

        when 'regions' then
          select coalesce(jsonb_agg(jsonb_build_object(
                   'id', s.team_id, 'name', s.team_name, 'score', s.points,
                   'place', s.place,
                   'players', (select count(*) from team_members tm where tm.team_id = s.team_id))
                 order by s.place), '[]'::jsonb)
            into v_rows
            from regions_standings(v_game.id) s;

        when 'challenge' then
          -- As jsonb, not as a row type: the setup gains columns
          -- (wom_metrics, 20261207120000) and this should read them when
          -- they are there without naming them when they are not.
          select to_jsonb(cs) into v_setup from challenge_setup cs where cs.game_id = v_game.id;
          if v_setup is null then raise exception 'This challenge has no setup row'; end if;

          if (v_setup ->> 'solo')::boolean then
            select coalesce(jsonb_agg(jsonb_build_object(
                     'id', c.profile_id, 'name', c.name, 'score', c.ranked,
                     'place', c.place, 'players', 1)
                   order by c.place), '[]'::jsonb)
              into v_rows
              from challenge_standings(v_game.id) c;
            -- No team to name: a solo winner is whoever is first, if they
            -- scored, and "mine" is the caller's own entry.
            v_win := case when coalesce((v_rows -> 0 ->> 'score')::bigint, 0) > 0
                          then (v_rows -> 0 ->> 'id')::uuid end;
            v_mine := case when exists (select 1 from challenge_entries e
                                         where e.game_id = v_game.id and e.profile_id = v_uid)
                           then v_uid end;
          else
            select coalesce(jsonb_agg(jsonb_build_object(
                     'id', c.team_id, 'name', c.name, 'score', c.ranked,
                     'place', c.place, 'players', c.entrants)
                   order by c.place), '[]'::jsonb)
              into v_rows
              from challenge_standings(v_game.id) c;
            -- An entrant is put on a team by an organiser; that is their
            -- team here even if they were never on its roster.
            v_mine := coalesce(v_mine, (select e.team_id from challenge_entries e
                                         where e.game_id = v_game.id and e.profile_id = v_uid
                                           and e.team_id is not null));
          end if;

        else
          v_rows := '[]'::jsonb;
      end case;
    exception when others then
      v_rows := '[]'::jsonb;
      v_broken := true;
    end;

    v_list := v_list || jsonb_build_array(jsonb_build_object(
      'game_id',        v_game.id,
      'name',           v_game.name,
      'mode',           v_game.mode,
      'starts_at',      v_game.starts_at,
      'ended_at',       v_game.ended_at,
      'created_at',     v_game.created_at,
      'winner_id',      v_win,
      'my_id',          v_mine,
      'out_of',         v_out,
      'board_size',     case when v_game.mode in ('bingo', 'battleships') then v_game.grid_size end,
      'solo',           v_setup -> 'solo',
      'ranked_by',      v_setup -> 'ranked_by',
      'metric',         v_setup -> 'wom_metric',
      'metrics',        v_setup -> 'wom_metrics',
      'declared_label', v_setup -> 'declared_label',
      -- The unit of the figure that ranks. A wom-ranked event may collect a
      -- declared gp figure too, but its ranking is a count.
      'unit',           case when v_setup ->> 'ranked_by' = 'declared'
                             then v_setup -> 'declared_unit' end,
      'unreadable',     v_broken,
      'standings',      v_rows));
  end loop;

  return v_list;
end;
$fn$;

revoke execute on function game_history(int) from public, anon;
grant  execute on function game_history(int) to authenticated;
