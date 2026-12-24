-- ============================================================
-- End-of-game awards
-- ============================================================
--
-- Worked out from the finished tiles and their screenshots each time they are
-- asked for, never stored: an organiser who takes a screenshot back after the
-- end changes the awards with it.
--
--   most_helped   the player with a screenshot on the most completed tiles.
--                 A tie is shared, by up to three.
--   first_tile    who finished the first tile of the game.
--   winning_tile  who finished the tile that won it: a full card, tile 100,
--                 the last ship. Only when a tile ended the game.
--   last_minute   who finished the last tile before the time ran out, if that
--                 was in the last hour (or the last quarter of a short game).
--   team_hero     each team's own most_helped, so that every team has one.
--
-- "Who finished" is whoever sent the tile's last screenshot. Only players on
-- the team count, so a tile an organiser sent in for a team earns nobody one.
--
-- Everyone who may look at the finished game may read them; by then its tiles
-- are open to them too (20261207190000_spectate_finished_games.sql). Before
-- the end the answer is empty. A challenge has a ladder of players already.

create or replace function game_awards(p_game_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_game   games%rowtype;
  v_window interval;
  v_out    jsonb;
begin
  if not may_spectate_game(p_game_id) then return '[]'::jsonb; end if;
  select * into v_game from games where id = p_game_id;
  if v_game.mode = 'challenge' then return '[]'::jsonb; end if;

  v_window := least(interval '1 hour',
                    (v_game.ended_at - coalesce(v_game.started_at, v_game.ended_at)) / 4);

  with done as (
    select c.id, c.team_id, c.fired_at, t.name as tile
      from tile_claims c
      join tiles t on t.id = c.tile_id
     where t.game_id = p_game_id and c.status in ('completed', 'fired')
       -- The water around a sunk ship is fired on with no screenshot.
       and exists (select 1 from tile_evidence x where x.claim_id = c.id)
  ), shots as (
    select d.id as claim_id, d.team_id, d.fired_at, d.tile, e.uploaded_by, e.created_at, e.id
      from done d
      join tile_evidence e on e.claim_id = d.id
      join team_members m  on m.team_id = d.team_id and m.profile_id = e.uploaded_by
  ), helped as (
    select team_id, uploaded_by, count(distinct claim_id)::int as n, count(*)::int as sent
      from shots group by team_id, uploaded_by
  ), finishers as (
    select distinct on (claim_id) claim_id, team_id, uploaded_by, fired_at, tile
      from shots order by claim_id, created_at desc, id
  ), won as (
    select 1 as sort, 'most_helped' as key, x.team_id, x.uploaded_by, x.n, null::text as tile,
           x.sent, x.r as pos
      from (select h.*, rank() over (order by h.n desc) as rk,
                   row_number() over (order by h.n desc, h.sent desc, h.uploaded_by) as r
              from helped h) x
     where x.rk = 1 and x.r <= 3
    union all
    (select 2, 'first_tile', f.team_id, f.uploaded_by, null, f.tile, 0, 1
       from finishers f
      where f.claim_id = (select id from done order by fired_at, id limit 1))
    union all
    (select 3, case when v_game.ended_reason = 'time_up' then 'last_minute' else 'winning_tile' end,
            f.team_id, f.uploaded_by, null, f.tile, 0, 1
       from finishers f
      where f.claim_id = (select id from done order by fired_at desc, id limit 1)
        and case
              when v_game.ended_reason = 'time_up' then f.fired_at >= v_game.ended_at - v_window
              when v_game.ended_reason = 'admin'   then false
              else f.team_id = v_game.winner_team_id
            end)
    union all
    select 4, 'team_hero', x.team_id, x.uploaded_by, x.n, null, x.sent, 1
      from (select h.*, row_number() over (partition by h.team_id
                                           order by h.n desc, h.sent desc, h.uploaded_by) as r
              from helped h) x
     where x.r = 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'key',     w.key,
           'player',  p.display_name,
           'mine',    w.uploaded_by = auth.uid(),
           'team_id', w.team_id,
           'team',    t.name,
           'count',   w.n,
           'tile',    w.tile)
         order by w.sort, w.pos, w.n desc, t.name), '[]'::jsonb)
    into v_out
    from won w
    join profiles p on p.id = w.uploaded_by
    join teams t    on t.id = w.team_id;
  return v_out;
end;
$$;

revoke execute on function game_awards(uuid) from public, anon;
grant  execute on function game_awards(uuid) to authenticated;
