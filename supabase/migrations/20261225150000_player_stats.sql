-- ============================================================
-- Player stats: what every player did across all finished events
-- ============================================================
--
-- Read by "Your record", the Hall of fame and the player pages
-- (web/src/components/players/). Nothing new is recorded: it is worked out on
-- every call from the events themselves, as game_history() does, so evidence
-- an organiser takes back after the end changes the stats with it, and events
-- finished before this existed count too.
--
-- NOTHING NEW IS MADE PUBLIC. Results, rosters and awards of a finished event
-- are already open to every signed-in player (game_history, game_awards,
-- admin_board_for_team). Hidden games are left out for everybody, organisers
-- included, so that a player's stats are the same whoever looks.
--
--   won       their team is games.winner_team_id; alone, first with a score.
--   podium    top three with somebody below them, and a score. Last of two
--             or of three is not a podium.
--   tiles     finished tiles with a screenshot of theirs on them, counted as
--             game_awards counts "most tiles helped".

-- ---- One row per competitor per finished event -------------------------------

-- Each mode's own standings function, so these places are the ones the board
-- and the history show. One event that cannot be read is skipped, not fatal.
create function event_results()
returns table (game_id uuid, team_id uuid, profile_id uuid, place int, score bigint, entrants int, won boolean)
language plpgsql stable
security definer set search_path = public as $fn$
#variable_conflict use_column
declare
  g      games%rowtype;
  v_solo boolean;
begin
  for g in select * from games where status = 'finished' and not hidden loop
    begin
      case g.mode
        when 'battleships' then
          return query
            select g.id, s.team_id, null::uuid,
                   (row_number() over (
                      order by coalesce(s.team_id = g.winner_team_id, false) desc,
                               s.ships_sunk desc, s.hits desc, s.team_name))::int,
                   s.ships_sunk::bigint, (count(*) over ())::int,
                   coalesce(s.team_id = g.winner_team_id, false)
              from team_scores(g.id) s;
        when 'bingo' then
          return query
            select g.id, s.team_id, null::uuid, s.place::int, s.points::bigint, (count(*) over ())::int,
                   coalesce(s.team_id = g.winner_team_id, false)
              from bingo_standings(g.id) s;
        when 'snakes' then
          return query
            select g.id, s.team_id, null::uuid, s.place::int, s.board_tile::bigint, (count(*) over ())::int,
                   coalesce(s.team_id = g.winner_team_id, false)
              from snakes_standings(g.id) s;
        when 'territory' then
          return query
            select g.id, s.team_id, null::uuid, s.place::int, s.score::bigint, (count(*) over ())::int,
                   coalesce(s.team_id = g.winner_team_id, false)
              from territory_standings(g.id) s;
        when 'regions' then
          return query
            select g.id, s.team_id, null::uuid, s.place::int, s.points::bigint, (count(*) over ())::int,
                   coalesce(s.team_id = g.winner_team_id, false)
              from regions_standings(g.id) s;
        when 'challenge' then
          select cs.solo into strict v_solo from challenge_setup cs where cs.game_id = g.id;
          return query
            select g.id, case when v_solo then null else s.team_id end,
                   s.profile_id, s.place::int, s.ranked::bigint, (count(*) over ())::int,
                   case when v_solo then s.place = 1 and s.ranked > 0
                        else coalesce(s.team_id = g.winner_team_id, false) end
              from challenge_standings(g.id) s;
        else null;
      end case;
    exception when others then
      raise warning 'event_results: % (%) skipped: %', g.name, g.id, sqlerrm;
    end;
  end loop;
end;
$fn$;

revoke execute on function event_results() from public, anon, authenticated;

-- ---- One row per player per finished event -----------------------------------

create function player_results()
returns table (game_id uuid, profile_id uuid, team_id uuid, place int, score bigint,
               entrants int, won boolean, podium boolean, tiles int)
language sql stable
security definer set search_path = public as $$
  with r as materialized (
    select * from event_results()
  ), took_part as (
    select r.game_id, m.profile_id, r.team_id, r.place, r.score, r.entrants, r.won
      from r join team_members m on m.team_id = r.team_id
    union
    -- An entrant is put on a team by an organiser, on its roster or not.
    select r.game_id, e.profile_id, r.team_id, r.place, r.score, r.entrants, r.won
      from r join challenge_entries e on e.game_id = r.game_id and e.team_id = r.team_id
    union
    select r.game_id, r.profile_id, null::uuid, r.place, r.score, r.entrants, r.won
      from r where r.profile_id is not null
  ), one as (
    -- Somebody on two teams of one game (legal, for testing) played it once:
    -- for the name-first team, as everywhere else.
    select distinct on (p.game_id, p.profile_id) p.*
      from took_part p left join teams t on t.id = p.team_id
     order by p.game_id, p.profile_id, t.name
  ), helped as (
    select c.team_id, e.uploaded_by, count(distinct c.id)::int as n
      from tile_claims c join tile_evidence e on e.claim_id = c.id
     where c.status in ('completed', 'fired')
     group by 1, 2
  )
  select o.game_id, o.profile_id, o.team_id, o.place, o.score, o.entrants, o.won,
         o.won or (o.score > 0 and o.place <= 3 and o.place < o.entrants),
         coalesce(h.n, 0)
    from one o
    left join helped h on h.team_id = o.team_id and h.uploaded_by = o.profile_id;
$$;

revoke execute on function player_results() from public, anon, authenticated;

-- ---- The awards say whose they are -------------------------------------------

do $patch$
declare
  v_def text := replace(pg_get_functiondef('game_awards(uuid)'::regprocedure), E'\r', '');
  v_old text := $o$           'player',  p.display_name,$o$;
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'player stats: game_awards() is not the one this was written for';
  end if;
  execute replace(v_def, v_old, v_old || $n$
           'player_id', w.uploaded_by,$n$);
end;
$patch$;

-- ---- What the site asks for --------------------------------------------------

-- { players: [ { id, name, events, wins, podiums, tiles } ],    everybody who
--                                             finished an event, most tiles first
--   player:  { id, name, awards: { key: times }, events: [ ... ] } }
--                                             p_profile_id's own; null for nobody
create function player_stats(p_profile_id uuid default null)
returns jsonb
language plpgsql stable
security definer set search_path = public as $fn$
declare
  v_players jsonb;
  v_events  jsonb;
  v_awards  jsonb;
begin
  if auth.uid() is null then return null; end if;

  with r as materialized (select * from player_results())
  select (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', x.profile_id, 'name', x.name, 'events', x.events, 'wins', x.wins,
                   'podiums', x.podiums, 'tiles', x.tiles)
                 order by x.tiles desc, x.wins desc, x.events desc, x.name), '[]'::jsonb)
            from (select r.profile_id, p.display_name as name, count(*) as events,
                         count(*) filter (where r.won) as wins,
                         count(*) filter (where r.podium) as podiums, sum(r.tiles) as tiles
                    from r join profiles p on p.id = r.profile_id
                   group by 1, 2) x),
         (select coalesce(jsonb_agg(jsonb_build_object(
                   'game_id', g.id, 'name', g.name, 'mode', g.mode,
                   'starts_at', coalesce(g.started_at, g.starts_at), 'ended_at', g.ended_at,
                   'created_at', g.created_at,
                   'team', t.name, 'place', r.place, 'of', r.entrants, 'won', r.won,
                   'podium', r.podium, 'scored', r.score > 0, 'tiles', r.tiles,
                   -- A challenge: this player's own figure, on a team or not.
                   'metric', cs.wom_metric, 'metrics', cs.wom_metrics,
                   'figure', case when cs.ranked_by = 'wom' then e.wom_gained else e.declared end,
                   'declared_label', case when cs.ranked_by = 'declared' then cs.declared_label end,
                   'unit', case when cs.ranked_by = 'declared' then cs.declared_unit end)
                 order by coalesce(g.ended_at, g.started_at, g.created_at) desc), '[]'::jsonb)
            from r
            join games g on g.id = r.game_id
            left join teams t on t.id = r.team_id
            left join challenge_setup cs on cs.game_id = g.id
            left join challenge_entries e on e.game_id = g.id and e.profile_id = r.profile_id
           where r.profile_id = p_profile_id)
    into v_players, v_events;

  select coalesce(jsonb_object_agg(a.key, a.n), '{}'::jsonb)
    into v_awards
    from (select x ->> 'key' as key, count(*) as n
            from jsonb_array_elements(v_events) ev,
                 jsonb_array_elements(game_awards((ev ->> 'game_id')::uuid)) x
           where x ->> 'player_id' = p_profile_id::text
           group by 1) a;

  return jsonb_build_object(
    'players', v_players,
    'player', (select jsonb_build_object('id', p.id, 'name', p.display_name,
                                         'awards', v_awards, 'events', v_events)
                 from profiles p where p.id = p_profile_id));
end;
$fn$;

revoke execute on function player_stats(uuid) from public, anon;
grant  execute on function player_stats(uuid) to authenticated;
