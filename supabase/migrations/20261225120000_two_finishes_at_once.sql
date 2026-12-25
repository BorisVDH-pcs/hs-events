-- ============================================================
-- Two teams finishing in the same moment
-- ============================================================
--
-- Found in a rehearsal on a local copy: two teams handing in the last tile of
-- a full card within about a second of each other. One of the two players got
-- "deadlock detected" and lost the submission, in 25 games out of 25.
--
-- Writing a feed row takes a share lock on the game's own row (the foreign key
-- does that), and both submissions have written theirs by the time either ends
-- the game. finish_bingo then asked for the row `for update`, which waits for
-- every share lock to go -- each for the other's.
--
-- `for no key update` does not wait for those, and still lets only one of the
-- two end the game: the second waits for the first, sees a finished game and
-- goes on, so its tile counts and its player is told so.
--
-- Only for the endings that happen inside a submission. The other endings (the
-- timer, the organiser) hold no feed row of their own, so they cannot be half
-- of a deadlock, and there `for update` is what is wanted: it makes the result
-- wait for the submissions that were accepted just before the end.
--
-- Otherwise these functions are exactly as they were.

create or replace function finish_bingo(p_game_id uuid, p_reason text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_game   games%rowtype;
  v_winner uuid;
  v_count  int;
begin
  if p_reason = 'full_card' then
    select * into v_game from games where id = p_game_id for no key update;
  else
    select * into v_game from games where id = p_game_id for update;
  end if;
  if not found or v_game.mode <> 'bingo' or v_game.status <> 'active' then
    return null;
  end if;

  -- Nobody wins a game in which nothing was finished.
  select s.team_id, s.tiles_completed into v_winner, v_count
    from bingo_standings(p_game_id) s
   where s.tiles_completed > 0
   order by s.place
   limit 1;

  update games
     set status         = 'finished',
         winner_team_id = v_winner,
         ended_reason   = p_reason,
         -- A timer that ran out ended the game at the time it was set for, not
         -- whenever the first page noticed.
         ended_at       = case when p_reason = 'time_up'
                               then coalesce(v_game.ends_at, now()) else now() end
   where id = p_game_id;

  insert into game_events (game_id, team_id, type, payload)
  values (p_game_id, v_winner, 'game_ended',
          jsonb_build_object('reason',          p_reason,
                             'winner_team_id',  v_winner,
                             'tiles_completed', coalesce(v_count, 0),
                             'tiles_total',     v_game.grid_size * v_game.grid_size)
          || case when v_game.line_bonus > 0 and v_winner is not null
                  then jsonb_build_object('points', (select s.points from bingo_standings(p_game_id) s
                                                      where s.team_id = v_winner))
                  else '{}'::jsonb end);

  return v_winner;
end;
$$;

create or replace function finish_snakes(p_game_id uuid, p_reason text, p_winner uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_game games%rowtype;
  v_tile int;
  v_n    int;
begin
  if p_reason = 'won' then
    select * into v_game from games where id = p_game_id for no key update;
  else
    select * into v_game from games where id = p_game_id for update;
  end if;
  if not found or v_game.mode <> 'snakes' or v_game.status <> 'active' then
    return null;
  end if;

  update games
     set status         = 'finished',
         winner_team_id = p_winner,
         ended_reason   = p_reason,
         ended_at       = now()
   where id = p_game_id;

  select s.board_tile, s.tiles_completed into v_tile, v_n
    from snakes_standings(p_game_id) s where s.team_id = p_winner;

  insert into game_events (game_id, team_id, type, payload)
  values (p_game_id, p_winner, 'game_ended',
          jsonb_build_object('mode',            'snakes',
                             'reason',          p_reason,
                             'winner_team_id',  p_winner,
                             'tile',            v_tile,
                             'tiles_completed', v_n));
  return p_winner;
end;
$$;

create or replace function complete_bingo_tile(p_claim_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_claim tile_claims%rowtype;
  v_tile  tiles%rowtype;
  v_done  int;
  v_total int;
begin
  -- The claims_need_evidence trigger re-checks claim_is_complete on this
  -- transition, as it does for a battleships shot.
  update tile_claims
     set status = 'completed', fired_by = auth.uid(), fired_at = now()
   where id = p_claim_id and status = 'active'
  returning * into v_claim;
  if not found then return; end if;

  select * into v_tile from tiles where id = v_claim.tile_id;

  select count(*)::int into v_done
    from tile_claims c join tiles t on t.id = c.tile_id
   where c.team_id = v_claim.team_id and c.status = 'completed'
     and t.game_id = v_tile.game_id;
  select count(*)::int into v_total from tiles where game_id = v_tile.game_id;

  -- Public. The card is open in bingo, so the tile name is no secret.
  insert into game_events (game_id, team_id, type, payload)
  values (v_tile.game_id, v_claim.team_id, 'tile_completed',
          jsonb_build_object('tile_id',         v_tile.id,
                             'position',        v_tile.position,
                             'tile_name',       v_tile.name,
                             'by',              auth.uid(),
                             'by_name',         (select display_name from profiles
                                                  where id = auth.uid()),
                             'tiles_completed', v_done,
                             'tiles_total',     v_total)
          || bingo_line_payload(v_claim.team_id, v_tile.id));

  if v_done >= v_total then
    if finish_bingo(v_tile.game_id, 'full_card') is null then
      -- Another team filled its card first, and this one waited for it. The
      -- standings break a tie on time, so this tile has to read as the later.
      update tile_claims set fired_at = clock_timestamp() where id = p_claim_id;
    end if;
  end if;
end;
$$;

-- `create or replace` keeps the grants; said again so this file can be read alone.
revoke execute on function complete_bingo_tile(uuid) from public, anon, authenticated;
revoke execute on function finish_bingo(uuid, text) from public, anon, authenticated;
revoke execute on function finish_snakes(uuid, text, uuid) from public, anon, authenticated;
