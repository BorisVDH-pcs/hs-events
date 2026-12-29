-- HS_Battleships -- Region Bingo smoke test that leaves nothing behind
--
-- Paste the whole file into the Supabase SQL editor and press Run.
--
-- It plays two small Region Bingo games end to end, through the same functions
-- the site calls, as five throwaway accounts that exist only inside this run:
--
--   Smoke Organiser (admin)        Smoke Red  (Red captain)
--   Smoke Mate      (Red member)   Smoke Blue (Blue captain)
--   Smoke Outsider  (on no team)
--
-- No real account is put on a team, and nothing is kept: the whole test is one
-- DO block that ALWAYS ends by raising an error, which rolls every change back.
-- Because nothing commits, no Discord message is sent and no realtime update
-- reaches an open page.
--
-- So the editor will show this as an ERROR. That is the point: the error text
-- IS the report, one PASS/FAIL line per check. Look for any line starting with
-- FAIL, or a "STOPPED at" line if something broke part-way.
--
-- The board (docs/region-bingo-rules.md): region k owns squares (k-1)*100+1
-- to k*100, ten to a row, so a region game runs to row 110. Game 1 puts
--   Misthalin  squares 1, 2, 3   worth 2, 3, 5  (total 10, needs 5 at 50%)
--   Asgarnia   squares 101, 102  worth 4, 4     (total 8,  needs 4)
--   the other nine regions       one tile each, worth 1
--
-- The games:
--   1. Red v Blue -- set-up refusals, the captain's first pick, hidden tiles,
--      a region completed and its pick spent by a member, revokes before and
--      after a pick is spent, the timer, a revoke after the end that moves the
--      winner, and a reset.
--   2. One team, the board copied from game 1 through a saved board -- the
--      points come along; the organiser ends it; nobody scored, nobody wins.
--   3. Room to grow: far more than nine tasks in a region, the edges of the
--      board, the random deal, and which saved boards load where.
--   4. Karamja open to every team from the start: its points count, it earns no
--      pick, and the captain still picks a first region.

-- Puts an empty stand-in for a picture where p_path says it is, as an upload
-- would, and answers the path: a screenshot without its file is refused
-- (20261225130100).
create function pg_temp.smoke_file(p_path text) returns text
language plpgsql security definer as $$
begin
  insert into storage.objects (bucket_id, name) values ('evidence', p_path)
  on conflict do nothing;
  return p_path;
end;
$$;

create function pg_temp.smoke_as(p_id uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
                     json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_id::text, true);
end;
$$;

create function pg_temp.smoke_line(p_step text, p_ok boolean, p_detail text)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS  ' else 'FAIL  ' end
         || p_step || coalesce(' -- ' || p_detail, '');
$$;

-- A tile on square p of a 10x10 card, worth w.
create function pg_temp.smoke_tile(p_game uuid, p_square int, p_worth int)
returns uuid language plpgsql as $$
declare v uuid;
begin
  v := admin_set_tile(p_game, ((p_square - 1) / 10 + 1)::smallint, ((p_square - 1) % 10 + 1)::smallint,
                      jsonb_build_object('name', 'Smoke secret ' || p_square));
  perform admin_set_tile_worth(p_game, p_square, p_worth);
  return v;
end;
$$;

-- A player opens tile p_tile for their team and files one screenshot.
create function pg_temp.smoke_complete(p_game uuid, p_team uuid, p_tile uuid)
returns jsonb language plpgsql as $$
declare c uuid;
begin
  c := regions_open_tile(p_tile);
  return add_evidence(c, pg_temp.smoke_file(p_game || '/' || p_team || '/' || c || '/smoke-' || gen_random_uuid() || '.png'),
                      null, null, null);
end;
$$;

do $smoke$
declare
  v_log   text := '';
  v_step  text := 'creating the throwaway accounts';
  v_admin uuid := gen_random_uuid();
  v_red   uuid := gen_random_uuid();
  v_mate  uuid := gen_random_uuid();
  v_blue  uuid := gen_random_uuid();
  v_out   uuid := gen_random_uuid();
  g1 uuid; g2 uuid; g3 uuid; g4 uuid; gb uuid; card uuid;
  red uuid; blue uuid; solo uuid;
  t uuid[] := array_fill(null::uuid, array[1100]);
  ev uuid; preset uuid;
  res jsonb; st jsonb;
  s text;
  n int; n2 int; n3 int; n4 int; n5 int; n6 int; b3 boolean;
  w uuid; b boolean; b2 boolean;
  g games%rowtype;
  k int;
begin
  begin  -- everything; a surprise is caught below so the report survives

    insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
           u.email, '', '{}'::jsonb, jsonb_build_object('display_name', u.name), now(), now()
      from (values
              (v_admin, 'smoke-admin@players.hs-battleships.invalid',    'Smoke Organiser'),
              (v_red,   'smoke-red@players.hs-battleships.invalid',      'Smoke Red'),
              (v_mate,  'smoke-mate@players.hs-battleships.invalid',     'Smoke Mate'),
              (v_blue,  'smoke-blue@players.hs-battleships.invalid',     'Smoke Blue'),
              (v_out,   'smoke-outsider@players.hs-battleships.invalid', 'Smoke Outsider')
           ) as u(id, email, name);
    update profiles set is_admin = true where id = v_admin;

    select count(*) into n from profiles where id in (v_admin, v_red, v_mate, v_blue, v_out);
    v_log := v_log || pg_temp.smoke_line('five throwaway profiles made', n = 5, n || ' profiles');

    -- ========================================================
    -- Game 1: setting it up
    -- ========================================================
    perform pg_temp.smoke_as(v_red);
    v_step := 'a player cannot create a game';
    begin
      perform admin_new_game('Smoke', 'regions', array['A'], 10::smallint, null);
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was allowed');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, true, sqlerrm);
    end;

    perform pg_temp.smoke_as(v_admin);
    v_step := 'create game 1 (Red v Blue, ends tomorrow): always the 10x10 card';
    g1 := admin_new_game('Smoke regions 1', 'regions', array['Red', 'Blue'], 3::smallint,
                         now() + interval '1 day');
    select * into g from games where id = g1;
    select id into red  from teams where game_id = g1 and slot = 1;
    select id into blue from teams where game_id = g1 and slot = 2;
    v_log := v_log || pg_temp.smoke_line(v_step,
               g.mode = 'regions' and g.status = 'setup' and g.grid_size = 10
               and g.region_threshold = 50 and red is not null and blue is not null,
               g.mode || ', ' || g.status || ', ' || g.grid_size || 'x' || g.grid_size
               || ', ' || g.region_threshold || '%');

    v_step := 'a threshold of 0% is refused';
    begin
      perform admin_set_region_threshold(g1, 0);
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was saved');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%1 to 100%', sqlerrm);
    end;

    v_step := 'place Misthalin (2, 3, 5), Asgarnia (4, 4) and a tile on square 100';
    t[1]  := pg_temp.smoke_tile(g1, 1, 2);
    t[2]  := pg_temp.smoke_tile(g1, 2, 3);
    t[3]  := pg_temp.smoke_tile(g1, 3, 5);
    t[101] := pg_temp.smoke_tile(g1, 101, 4);
    t[102] := pg_temp.smoke_tile(g1, 102, 4);
    t[100] := pg_temp.smoke_tile(g1, 100, 1);
    select count(*), sum(worth) into n, n2 from admin_tile_worths(g1);
    v_log := v_log || pg_temp.smoke_line(v_step, n = 6 and n2 = 19, n || ' tiles, ' || n2 || ' points');

    v_step := 'a tile worth 0 is refused';
    begin
      perform admin_set_tile_worth(g1, 1, 0);
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was saved');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%1 to 100 points%', sqlerrm);
    end;

    v_step := 'points on an empty square are refused';
    begin
      perform admin_set_tile_worth(g1, 4, 3);
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was saved');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%no tile on that square%', sqlerrm);
    end;

    v_step := 'x% rounds up: 33% of 10 needs 4, of 8 needs 3';
    perform admin_set_region_threshold(g1, 33);
    select need into n  from regions_totals(g1) where region = 'misthalin';
    select need into n2 from regions_totals(g1) where region = 'asgarnia';
    v_log := v_log || pg_temp.smoke_line(v_step, n = 4 and n2 = 3, 'Misthalin ' || n || ', Asgarnia ' || n2);
    perform admin_set_region_threshold(g1, 50);

    v_step := 'square 100 is Misthalin''s hundredth: 4 tasks there';
    select tiles, total into n, n2 from regions_totals(g1) where region = 'misthalin';
    v_log := v_log || pg_temp.smoke_line(v_step, n = 4 and n2 = 11, n || ' tasks, ' || n2 || ' points');

    perform admin_clear_tile(g1, 10::smallint, 10::smallint);
    v_step := 'cannot start with empty regions, and says which';
    begin
      perform start_game(g1);
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it started');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step,
                 sqlerrm ilike '%Still empty: Kandarin, Fremennik%Varlamore'
                 and sqlerrm not ilike '%Misthalin%', sqlerrm);
    end;

    v_step := 'one tile, worth 1, in each of the other nine regions';
    for k in 3 .. 11 loop
      t[(k - 1) * 100 + 1] := pg_temp.smoke_tile(g1, (k - 1) * 100 + 1, 1);
    end loop;
    select count(*), sum(total) into n, n2 from regions_totals(g1) where tiles > 0;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 11 and n2 = 27, n || ' regions, ' || n2 || ' points');

    v_step := 'cannot start without captains, and says which teams';
    perform admin_set_member(red,  v_red,  'member');
    perform admin_set_member(red,  v_mate, 'member');
    perform admin_set_member(blue, v_blue, 'member');
    begin
      perform start_game(g1);
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it started');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike 'Red and Blue each need a captain%', sqlerrm);
    end;

    perform admin_set_member(blue, v_blue, 'captain');
    v_step := 'still refused while Red has no captain';
    begin
      perform start_game(g1);
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it started');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike 'Red needs a captain%', sqlerrm);
    end;

    perform admin_set_member(red, v_red, 'captain');
    v_step := 'starts once every region has a tile and every team a captain';
    perform start_game(g1);
    v_log := v_log || pg_temp.smoke_line(v_step,
               (select status from games where id = g1) = 'active', null);

    v_step := 'points are fixed once the game has started';
    begin
      perform admin_set_tile_worth(g1, 1, 9);
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was saved');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%fixed once%', sqlerrm);
    end;

    v_step := 'the threshold is fixed once the game has started';
    begin
      perform admin_set_region_threshold(g1, 60);
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was saved');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%fixed once%', sqlerrm);
    end;

    -- ========================================================
    -- Game 1: the first region
    -- ========================================================
    -- Read as the site reads it: the authenticated role, through board_for_me.
    perform pg_temp.smoke_as(v_red);
    v_step := 'before its first pick Red sees no tiles and no region totals';
    execute 'set local role authenticated';
    res := board_for_me(g1);
    execute 'reset role';
    st := res -> 'regions';
    v_log := v_log || pg_temp.smoke_line(v_step,
               jsonb_array_length(res -> 'tiles') = 0
               and (st ->> 'needs_start')::boolean and (st ->> 'picks')::int = 0
               and (st ->> 'is_captain')::boolean and (st ->> 'threshold')::int = 50
               and jsonb_array_length(st -> 'regions') = 11
               and not (st -> 'regions' -> 0 ? 'total')
               and st -> 'worth' = '{}'::jsonb,
               jsonb_array_length(res -> 'tiles') || ' tiles, needs_start ' || (st ->> 'needs_start'));

    v_step := 'board_for_me carries the region standings';
    v_log := v_log || pg_temp.smoke_line(v_step,
               jsonb_array_length(res -> 'standings') = 2
               and (res -> 'standings' -> 0 ->> 'needs_start')::boolean,
               jsonb_array_length(res -> 'standings') || ' rows');

    perform pg_temp.smoke_as(v_mate);
    v_step := 'a member who is not the captain cannot pick the first region';
    begin
      perform regions_pick(g1, 'misthalin');
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was picked');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%captain picks%', sqlerrm);
    end;

    v_step := 'and Mate''s screen knows Mate is not the captain';
    st := regions_state(g1, red);
    v_log := v_log || pg_temp.smoke_line(v_step, st -> 'is_captain' = 'false'::jsonb, st ->> 'is_captain');

    perform pg_temp.smoke_as(v_out);
    v_step := 'someone on no team cannot pick';
    begin
      perform regions_pick(g1, 'misthalin');
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was picked');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%not a member%', sqlerrm);
    end;

    perform pg_temp.smoke_as(v_red);
    v_step := 'a region that does not exist is refused';
    begin
      perform regions_pick(g1, 'atlantis');
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was picked');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%no such region%', sqlerrm);
    end;

    v_step := 'Red''s captain picks Misthalin';
    res := regions_pick(g1, 'misthalin');
    select count(*) into n from tiles_for_me(g1);
    select count(*) into n2 from game_events
     where game_id = g1 and team_id = red and type = 'region_opened';
    v_log := v_log || pg_temp.smoke_line(v_step,
               (res ->> 'first')::boolean and res ->> 'funded_by' is null and n = 3 and n2 = 1,
               n || ' tiles visible, ' || n2 || ' region_opened');

    v_step := 'Red now sees Misthalin''s totals and points, nothing else''s';
    st := regions_state(g1, red);
    v_log := v_log || pg_temp.smoke_line(v_step,
               (st -> 'regions' -> 0 ->> 'total')::int = 10
               and (st -> 'regions' -> 0 ->> 'need')::int = 5
               and not (st -> 'regions' -> 1 ? 'total')
               and (select count(*) from jsonb_object_keys(st -> 'worth')) = 3
               and not (st ->> 'needs_start')::boolean,
               'worth map ' || (st -> 'worth')::text);

    v_step := 'no second pick before a region is complete';
    begin
      perform regions_pick(g1, 'asgarnia');
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was picked');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, position('reach 50% of' in sqlerrm) > 0, sqlerrm);
    end;

    v_step := 'picking a region twice is refused';
    begin
      perform regions_pick(g1, 'misthalin');
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was picked');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%already has Misthalin%', sqlerrm);
    end;

    v_step := 'a tile in a region the team has not opened cannot be started';
    begin
      perform regions_open_tile(t[101]);
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it opened');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%not opened that region%', sqlerrm);
    end;

    perform pg_temp.smoke_as(v_blue);
    v_step := 'Blue sees nothing of Misthalin; its captain picks Asgarnia';
    select count(*) into n from tiles_for_me(g1);
    perform regions_pick(g1, 'asgarnia');
    select count(*) into n2 from tiles_for_me(g1);
    select count(*) into n3 from tiles_for_me(g1) x where x.position <= 9;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0 and n2 = 2 and n3 = 0,
               n || ' then ' || n2 || ' tiles, ' || n3 || ' of Misthalin');

    -- ========================================================
    -- Game 1: completing a region, spending the pick
    -- ========================================================
    perform pg_temp.smoke_as(v_red);
    v_step := 'Red completes square 1 (2 points): no region yet';
    res := pg_temp.smoke_complete(g1, red, t[1]);
    select count(*) into n from game_events
     where game_id = g1 and team_id = red and type = 'region_completed';
    select e.payload || d.details into st from game_events e
      join region_event_details d on d.event_id = e.id
     where e.game_id = g1 and e.team_id = red and e.type = 'tile_completed';
    v_log := v_log || pg_temp.smoke_line(v_step,
               (res ->> 'completed')::boolean and n = 0
               and st ->> 'region' = 'misthalin' and (st ->> 'points')::int = 2,
               coalesce(st::text, 'no event'));

    v_step := 'the public tile_completed event does not name the tile';
    v_log := v_log || pg_temp.smoke_line(v_step,
               not (st ? 'tile_name') and position('Smoke secret' in st::text) = 0, null);

    v_step := 'square 2 (3 more) takes Misthalin to 5 of 10: complete, one pick';
    res := pg_temp.smoke_complete(g1, red, t[2]);
    select count(*) into n from game_events
     where game_id = g1 and team_id = red and type = 'region_completed';
    select picks into n2 from regions_standings(g1) where team_id = red;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 1 and n2 = 1,
               n || ' region_completed, ' || n2 || ' pick(s)');

    perform pg_temp.smoke_as(v_mate);
    v_step := 'any member spends the pick: Mate opens Kandarin, paid for by Misthalin';
    res := regions_pick(g1, 'kandarin');
    select count(*) into n from tiles_for_me(g1);
    select picks into n2 from regions_standings(g1) where team_id = red;
    v_log := v_log || pg_temp.smoke_line(v_step,
               not (res ->> 'first')::boolean and res ->> 'funded_by' = 'misthalin'
               and n = 4 and n2 = 0,
               n || ' tiles visible, ' || n2 || ' pick(s) left');

    v_step := 'one complete region pays for one pick';
    begin
      perform regions_pick(g1, 'wilderness');
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was picked');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike 'No pick yet%', sqlerrm);
    end;

    perform pg_temp.smoke_as(v_red);
    v_step := 'square 3 (5 more): Misthalin does not pay twice';
    res := pg_temp.smoke_complete(g1, red, t[3]);
    select count(*) into n from game_events
     where game_id = g1 and team_id = red and type = 'region_completed';
    select points, picks into n2, n3 from regions_standings(g1) where team_id = red;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 1 and n2 = 10 and n3 = 0,
               n || ' region_completed, ' || n2 || ' points, ' || n3 || ' pick(s)');

    v_step := 'Discord: nothing for a tile; opened and completed regions by name';
    select count(*), count(*) filter (where discord_line(e) = '') into n, n2
      from game_events e
     where e.game_id = g1 and e.team_id = red and e.type = 'tile_completed';
    select string_agg(discord_line(e), ' ') into s from game_events e
     where e.game_id = g1 and e.team_id = red and e.type in ('region_opened', 'region_completed');
    v_log := v_log || pg_temp.smoke_line(v_step,
               n = 3 and n2 = n and s ilike '%Red** starts in **Misthalin**.%'
               and s ilike '%Red** opened **Kandarin**.%'
               and s ilike '%Red** reached 50% of **Misthalin** and can pick%'
               and s not ilike '%Smoke secret%',
               n2 || ' of ' || n || ' tiles silent; ' || s);

    -- Rolled back with everything else, so the request never leaves.
    v_step := 'Discord: only tiles waiting sends no message and leaves none waiting';
    update game_events set relayed_at = now() where game_id = g1;
    update game_events set relayed_at = null where game_id = g1 and type = 'tile_completed';
    perform relay_flush(g1, null, 'https://discord.invalid/smoke', 20, false);
    select count(*) into n from discord_relay_log where game_id = g1;
    select count(*) into n2 from game_events
     where game_id = g1 and relayed_at is null and type = 'tile_completed';
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0 and n2 = 0,
               n || ' message(s), ' || n2 || ' waiting');

    v_step := 'Discord: regions among the tiles are sent';
    update game_events set relayed_at = null
     where game_id = g1 and type in ('region_opened', 'tile_completed', 'region_completed');
    perform relay_flush(g1, null, 'https://discord.invalid/smoke', 20, false);
    select count(*) into n from discord_relay_log where game_id = g1;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 1, n || ' message(s)');

    -- What Blue can reach, read as the site reads it.
    perform pg_temp.smoke_as(v_blue);
    v_step := 'reading as Blue under row-level security';
    execute 'set local role authenticated';
    select count(*) into n from region_unlocks;
    select count(*) into n2 from game_events
     where game_id = g1 and team_id = red
       and type in ('region_opened', 'region_completed', 'tile_completed');
    select count(*) into n3 from game_events
     where game_id = g1 and team_id = red and type = 'evidence_submitted';
    select count(*) into n4 from tiles_for_me(g1);
    begin
      perform regions_state(g1, red);
      b := true;
    exception when others then
      b := false;
    end;
    begin
      perform regions_totals(g1);
      b2 := true;
    exception when others then
      b2 := false;
    end;
    res := board_for_me(g1);
    -- Everything about Red's regions that Blue's browser can get at: the rows
    -- Realtime sends, the board, the standings, and the secret half itself.
    select string_agg(e.payload::text, ' ') into s from game_events e
     where e.game_id = g1 and e.team_id = red;
    select count(*) into n5 from region_event_details;
    select count(*) into n6 from regions_event_details(g1, red);
    b3 := exists (select 1 from regions_standings_for(g1, red) x
                   where x.team_id = red and x.regions_open <> '{}');
    execute 'reset role';
    v_log := v_log || pg_temp.smoke_line('Red''s feed rows say nothing of which region or tile',
               s not ilike '%misthalin%' and s not ilike '%kandarin%' and s not like '%region_need%'
               and s not like '%region_points%' and s not like '%tile_id%', s);
    v_log := v_log || pg_temp.smoke_line('Blue cannot get the rest any other way',
               n5 = 0 and n6 = 0 and not b3, n5 || ' rows, ' || n6 || ' details');
    v_log := v_log || pg_temp.smoke_line('Blue''s board: Red''s lines without regions, its own with them',
               not exists (select 1 from jsonb_array_elements(res -> 'events') e
                            where e ->> 'team_id' = red::text and e -> 'payload' ? 'region')
               and exists (select 1 from jsonb_array_elements(res -> 'events') e
                            where e ->> 'team_id' = blue::text and e -> 'payload' ->> 'region' = 'asgarnia'),
               null);
    v_log := v_log || pg_temp.smoke_line('Blue''s board: Red''s regions left out of the standings',
               (select bool_and((x -> 'regions_open' = '[]'::jsonb) = (x ->> 'team_id' = red::text))
                  from jsonb_array_elements(res -> 'standings') x), res ->> 'standings');
    v_log := v_log || pg_temp.smoke_line('Blue cannot read region_unlocks directly', n = 0, n || ' rows');
    v_log := v_log || pg_temp.smoke_line('Red''s regions and tiles completed are public', n2 = 6, n2 || ' events');
    v_log := v_log || pg_temp.smoke_line('Red''s submissions (with tile names) are not', n3 = 0, n3 || ' visible');
    v_log := v_log || pg_temp.smoke_line('Blue still sees only Asgarnia''s two tiles', n4 = 2, n4 || ' tiles');
    v_log := v_log || pg_temp.smoke_line('Blue cannot read Red''s region state', not b, null);
    v_log := v_log || pg_temp.smoke_line('Blue cannot read the region totals', not b2, null);
    v_log := v_log || pg_temp.smoke_line('Blue''s board shows Misthalin locked, no totals',
               not (res -> 'regions' -> 'regions' -> 0 ->> 'opened')::boolean
               and not (res -> 'regions' -> 'regions' -> 0 ? 'total')
               and (res -> 'regions' -> 'regions' -> 1 ->> 'total')::int = 8, null);

    -- ========================================================
    -- Game 1: revokes
    -- ========================================================
    v_step := 'Blue completes square 10 (4 of 8): Asgarnia complete, one pick';
    res := pg_temp.smoke_complete(g1, blue, t[101]);
    select picks into n from regions_standings(g1) where team_id = blue;
    v_log := v_log || pg_temp.smoke_line(v_step, (res ->> 'completed')::boolean and n = 1, n || ' pick(s)');

    perform pg_temp.smoke_as(v_admin);
    v_step := 'a revoke before the pick is spent takes the pick back';
    select e.id into ev from tile_evidence e join tile_claims c on c.id = e.claim_id
     where c.team_id = blue and c.tile_id = t[101];
    res := admin_revoke_evidence(ev, false);
    select picks, points into n, n2 from regions_standings(g1) where team_id = blue;
    v_log := v_log || pg_temp.smoke_line(v_step, (res ->> 'uncompleted')::boolean and n = 0 and n2 = 0,
               n || ' pick(s), ' || n2 || ' points');

    perform pg_temp.smoke_as(v_blue);
    v_step := 'so Blue cannot pick';
    begin
      perform regions_pick(g1, 'kandarin');
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was picked');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike 'No pick yet%', sqlerrm);
    end;

    v_step := 'Blue redoes square 10, gets the pick back and opens Kandarin';
    res := pg_temp.smoke_complete(g1, blue, t[101]);
    res := regions_pick(g1, 'kandarin');
    v_log := v_log || pg_temp.smoke_line(v_step, res ->> 'funded_by' = 'asgarnia', res::text);

    perform pg_temp.smoke_as(v_admin);
    v_step := 'a revoke after the pick is spent leaves Kandarin open';
    select e.id into ev from tile_evidence e join tile_claims c on c.id = e.claim_id
     where c.team_id = blue and c.tile_id = t[101];
    res := admin_revoke_evidence(ev, false);
    perform pg_temp.smoke_as(v_blue);
    select count(*) into n from tiles_for_me(g1);
    select picks, points into n2, n3 from regions_standings(g1) where team_id = blue;
    v_log := v_log || pg_temp.smoke_line(v_step,
               (res ->> 'uncompleted')::boolean and n = 3 and n2 = 0 and n3 = 0,
               n || ' tiles visible, ' || n2 || ' pick(s), ' || n3 || ' points');

    v_step := 'back over the line on square 11: Asgarnia does not pay twice';
    res := pg_temp.smoke_complete(g1, blue, t[102]);
    select picks, points into n, n2 from regions_standings(g1) where team_id = blue;
    select count(*) into n3 from game_events
     where game_id = g1 and team_id = blue and type = 'region_completed';
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0 and n2 = 4 and n3 = 2,
               n || ' pick(s), ' || n2 || ' points, ' || n3 || ' region_completed');

    v_step := 'standings: Red 10 first, Blue 4 second';
    select points, place into n, n2 from regions_standings(g1) where team_id = red;
    select points, place into n3, n4 from regions_standings(g1) where team_id = blue;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 10 and n2 = 1 and n3 = 4 and n4 = 2,
               'Red ' || n || ' (' || n2 || '), Blue ' || n3 || ' (' || n4 || ')');

    v_step := 'Blue sees its own regions, never Red''s';
    v_log := v_log || pg_temp.smoke_line(v_step,
               (select regions_open = '{}' and regions_complete = '{}'
                  from regions_standings(g1) where team_id = red)
               and (select regions_open = '{asgarnia,kandarin}'
                      from regions_standings(g1) where team_id = blue), null);

    perform pg_temp.smoke_as(v_admin);
    v_step := 'regions open and complete per team, for the organiser';
    v_log := v_log || pg_temp.smoke_line(v_step,
               (select regions_open = '{misthalin,kandarin}' and regions_complete = '{misthalin}'
                  from regions_standings(g1) where team_id = red)
               and (select regions_open = '{asgarnia,kandarin}' and regions_complete = '{asgarnia}'
                      from regions_standings(g1) where team_id = blue),
               (select string_agg(team_name || ' ' || regions_open::text || ' ' || regions_complete::text, '; ')
                  from regions_standings(g1)));

    v_step := 'no replay while the game runs, not even for the organiser';
    perform pg_temp.smoke_as(v_admin);
    select count(*) into n from regions_replay(g1);
    perform pg_temp.smoke_as(v_red);
    select count(*) into n2 from regions_replay(g1);
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0 and n2 = 0, n || ' and ' || n2 || ' steps');

    -- ========================================================
    -- Game 1: the timer
    -- ========================================================
    perform pg_temp.smoke_as(v_admin);
    v_step := 'the organiser can move the end time';
    perform admin_set_end_time(g1, now() + interval '2 hours');
    v_log := v_log || pg_temp.smoke_line(v_step,
               (select ends_at from games where id = g1) = now() + interval '2 hours', null);

    v_step := 'settling before the deadline does nothing';
    b := regions_settle(g1);
    v_log := v_log || pg_temp.smoke_line(v_step,
               not b and (select status from games where id = g1) = 'active', null);

    -- The clock cannot be wound forward inside a transaction, so the deadline
    -- is brought back to now instead.
    update games set ends_at = now() where id = g1;

    perform pg_temp.smoke_as(v_red);
    v_step := 'after the deadline, starting a tile is refused';
    begin
      perform regions_open_tile(t[201]);
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it opened');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%Time is up%', sqlerrm);
    end;

    v_step := 'and so is a pick';
    begin
      perform regions_pick(g1, 'wilderness');
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was picked');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%Time is up%', sqlerrm);
    end;

    v_step := 'the first page to notice records the result: Red wins on points';
    b := regions_settle(g1);
    select * into g from games where id = g1;
    v_log := v_log || pg_temp.smoke_line(v_step,
               b and g.status = 'finished' and g.ended_reason = 'time_up'
               and g.winner_team_id = red and g.ended_at = g.ends_at,
               g.status || ', ' || coalesce(g.ended_reason, 'no reason') || ', winner '
               || coalesce((select name from teams where id = g.winner_team_id), 'none'));

    v_step := 'settling twice does nothing';
    b := regions_settle(g1);
    select count(*) into n from game_events where game_id = g1 and type = 'game_ended';
    v_log := v_log || pg_temp.smoke_line(v_step, not b and n = 1, n || ' game_ended event(s)');

    v_step := 'Discord: the winner and the points';
    select discord_line(e) into s from game_events e where e.game_id = g1 and e.type = 'game_ended';
    v_log := v_log || pg_temp.smoke_line(v_step, s ilike '%Red** wins with 10 points%', s);

    perform pg_temp.smoke_as(v_blue);
    v_step := 'once it is over every tile and total is shown';
    select count(*) into n from tiles_for_me(g1);
    st := regions_state(g1, blue);
    v_log := v_log || pg_temp.smoke_line(v_step,
               n = 14 and (st -> 'regions' -> 0 ->> 'total')::int = 10
               and (select regions_open = '{misthalin,kandarin}' from regions_standings(g1) where team_id = red)
               and exists (select 1 from jsonb_array_elements(board_for_me(g1) -> 'events') e
                            where e ->> 'team_id' = red::text and e -> 'payload' ->> 'region' = 'kandarin')
               and (select count(*) from jsonb_object_keys(st -> 'worth')) = 14,
               n || ' tiles');

    v_step := 'and the replay has every region opened, and adds up to the standings';
    select count(*) into n from regions_replay(g1) where worth is null;
    v_log := v_log || pg_temp.smoke_line(v_step,
               n = 4 and not exists (
                 select 1 from regions_standings(g1) s
                  where s.points <> coalesce((select sum(r.worth) from regions_replay(g1) r
                                               where r.team_id = s.team_id), 0)),
               n || ' regions opened');

    -- ========================================================
    -- Game 1: a revoke after the end moves the winner
    -- ========================================================
    perform pg_temp.smoke_as(v_admin);
    v_step := 'revoking Red''s squares 3 and 2 leaves Red 2 v Blue 4: Blue wins';
    select e.id into ev from tile_evidence e join tile_claims c on c.id = e.claim_id
     where c.team_id = red and c.tile_id = t[3];
    perform admin_revoke_evidence(ev, false);
    select e.id into ev from tile_evidence e join tile_claims c on c.id = e.claim_id
     where c.team_id = red and c.tile_id = t[2];
    res := admin_revoke_evidence(ev, false);
    select * into g from games where id = g1;
    v_log := v_log || pg_temp.smoke_line(v_step,
               (res ->> 'winner_changed')::boolean and g.winner_team_id = blue and g.status = 'finished',
               'winner ' || coalesce((select name from teams where id = g.winner_team_id), 'none'));

    v_step := 'the replay follows the revoke';
    select sum(worth) into n from regions_replay(g1) where team_id = red;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 2, coalesce(n, 0) || ' points for Red');

    v_step := 'and Red keeps Kandarin';
    v_log := v_log || pg_temp.smoke_line(v_step,
               exists (select 1 from region_unlocks where team_id = red and region = 'kandarin'), null);

    v_step := 'save game 1''s board';
    res := admin_save_board_preset(g1, 'Smoke regions board ' || gen_random_uuid());
    preset := (res ->> 'id')::uuid;
    v_log := v_log || pg_temp.smoke_line(v_step, preset is not null, res::text);

    v_step := 'reset game 1: every region locked again';
    perform admin_reset_game(g1, true);
    select count(*) into n from region_unlocks where game_id = g1;
    v_log := v_log || pg_temp.smoke_line(v_step,
               n = 0 and (select status from games where id = g1) in ('setup', 'placement'),
               n || ' unlocks left, ' || (select status from games where id = g1));

    -- ========================================================
    -- Game 2: a saved board, the organiser ends it
    -- ========================================================
    v_step := 'create game 2 and lay game 1''s saved board on it: the points come along';
    g2 := admin_new_game('Smoke regions 2', 'regions', array['Solo'], 10::smallint, null);
    select id into solo from teams where game_id = g2;
    perform admin_apply_board_preset(g2, preset);
    select count(*), sum(worth) into n, n2 from admin_tile_worths(g2);
    select worth into n3 from admin_tile_worths(g2) where position = 3;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 14 and n2 = 27 and n3 = 5,
               n || ' tiles, ' || n2 || ' points, square 3 worth ' || n3);

    v_step := 'End game now on a game in set-up is refused';
    begin
      perform admin_end_game(g2);
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was allowed');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%not running%', sqlerrm);
    end;

    perform admin_set_member(solo, v_red, 'captain');
    perform start_game(g2);
    v_step := 'End game now: finished, nobody scored, no winner';
    w := admin_end_game(g2);
    select * into g from games where id = g2;
    v_log := v_log || pg_temp.smoke_line(v_step,
               w is null and g.status = 'finished' and g.ended_reason = 'admin'
               and g.winner_team_id is null,
               g.status || ', ' || coalesce(g.ended_reason, 'no reason'));

    v_step := 'Discord: nobody wins';
    select discord_line(e) into s from game_events e where e.game_id = g2 and e.type = 'game_ended';
    v_log := v_log || pg_temp.smoke_line(v_step, s ilike '%Nobody scored, so nobody wins%', s);

    v_step := 'ending it twice is refused';
    begin
      perform admin_end_game(g2);
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was allowed');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%not running%', sqlerrm);
    end;

    -- ========================================================
    -- Game 3: room to grow
    -- ========================================================
    v_step := 'twenty-five tasks in Kandarin, squares 201 to 225';
    g3 := admin_new_game('Smoke regions 3', 'regions', array['Solo3'], 10::smallint, null);
    for k in 201 .. 225 loop
      perform pg_temp.smoke_tile(g3, k, 1 + k % 3);
    end loop;
    select tiles into n from regions_totals(g3) where region = 'kandarin';
    select count(*) into n2 from regions_totals(g3) where tiles > 0;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 25 and n2 = 1, n || ' in Kandarin, ' || n2 || ' region(s) used');

    v_step := 'Varlamore''s last square, 1100 (row 110), takes a task';
    perform pg_temp.smoke_tile(g3, 1100, 2);
    v_log := v_log || pg_temp.smoke_line(v_step,
               regions_region_at(1100) = 'varlamore' and regions_region_at(1001) = 'varlamore'
               and regions_region_at(1000) = 'kourend' and regions_region_at(1101) is null,
               (select tiles || ' in Varlamore' from regions_totals(g3) where region = 'varlamore'));

    v_step := 'row 111 is off the board';
    begin
      perform admin_set_tile(g3, 111::smallint, 1::smallint, jsonb_build_object('name', 'Too far'));
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was placed');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%off a%', sqlerrm);
    end;

    v_step := 'a loot tile may ask for 1.5B, and stops at 3B';
    perform admin_set_tile(g3, 1::smallint, 1::smallint, jsonb_build_object('name', 'Loot', 'rule', 'value', 'amount', '15000'));
    select required_evidence into n from tiles where game_id = g3 and position = 1;
    perform admin_set_tile(g3, 1::smallint, 1::smallint, jsonb_build_object('name', 'Loot', 'rule', 'value', 'amount', '40000'));
    v_log := v_log || pg_temp.smoke_line(v_step, n = 15000
      and (select required_evidence from tiles where game_id = g3 and position = 1) = 30000, n::text);
    perform admin_clear_tile(g3, 1::smallint, 1::smallint);

    v_step := 'column 11 is off the board';
    begin
      perform admin_set_tile(g3, 5::smallint, 11::smallint, jsonb_build_object('name', 'Too wide'));
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was placed');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%off a%', sqlerrm);
    end;

    v_step := 'a task moves from Kandarin (201) to Morytania (501)';
    res := admin_swap_tiles(g3, 21, 1, 51, 1);
    select tiles into n from regions_totals(g3) where region = 'kandarin';
    select tiles into n2 from regions_totals(g3) where region = 'morytania';
    v_log := v_log || pg_temp.smoke_line(v_step, n = 24 and n2 = 1, 'Kandarin ' || n || ', Morytania ' || n2);

    v_step := 'the random deal deals nothing onto a region game';
    res := admin_autofill_board(g3);
    select count(*) into n from tiles where game_id = g3;
    v_log := v_log || pg_temp.smoke_line(v_step,
               coalesce((res ->> 'filled')::int, 0) = 0 and n = 26, n || ' tasks, ' || res::text);

    v_step := 'game 1''s saved board is listed as a region board';
    select regions into b from admin_list_board_presets() where id = preset;
    v_log := v_log || pg_temp.smoke_line(v_step, b, coalesce(b::text, 'not listed'));

    v_step := 'a region board will not load into a bingo card';
    gb := admin_new_game('Smoke card', 'bingo', array['Card'], 10::smallint, null);
    begin
      perform admin_apply_board_preset(gb, preset);
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it loaded');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%only loads into a Region Bingo game%', sqlerrm);
    end;

    v_step := 'and a card will not load into a region game';
    perform admin_set_tile(gb, 1::smallint, 1::smallint, jsonb_build_object('name', 'Card task'));
    res := admin_save_board_preset(gb, 'Smoke card board ' || gen_random_uuid());
    card := (res ->> 'id')::uuid;
    begin
      perform admin_apply_board_preset(g3, card);
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it loaded');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step,
                 sqlerrm ilike '%not a Region Bingo board%'
                 and not (select regions from admin_list_board_presets() where id = card), sqlerrm);
    end;

    -- ========================================================
    -- Game 4: Karamja open to everyone from the start
    -- ========================================================
    v_step := 'create game 4 with Karamja (701, 702: worth 2, 3) open to everyone';
    g4 := admin_new_game('Smoke regions 4', 'regions', array['Red4', 'Blue4'], 10::smallint, null);
    select id into red  from teams where game_id = g4 and slot = 1;
    select id into blue from teams where game_id = g4 and slot = 2;
    for k in 1 .. 11 loop
      t[(k - 1) * 100 + 1] := pg_temp.smoke_tile(g4, (k - 1) * 100 + 1, 2);
    end loop;
    t[702] := pg_temp.smoke_tile(g4, 702, 3);
    perform admin_set_member(red,  v_red,  'captain');
    perform admin_set_member(red,  v_mate, 'member');
    perform admin_set_member(blue, v_blue, 'captain');
    perform admin_set_region_passive(g4, 'karamja');
    v_log := v_log || pg_temp.smoke_line(v_step,
               (select region_passive from games where id = g4) = 'karamja'
               and (select need is null and total = 5 from regions_totals(g4) where region = 'karamja')
               and (select need = 1 from regions_totals(g4) where region = 'misthalin'), null);

    v_step := 'a region that does not exist cannot be the open one';
    begin
      perform admin_set_region_passive(g4, 'atlantis');
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was saved');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%no such region%', sqlerrm);
    end;

    perform pg_temp.smoke_as(v_red);
    v_step := 'a player cannot set it';
    begin
      perform admin_set_region_passive(g4, null);
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was saved');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%not your game%', sqlerrm);
    end;
    v_step := 'before the start Karamja''s tasks are still hidden';
    select count(*) into n from tiles_for_me(g4);
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0, n || ' tiles');

    perform pg_temp.smoke_as(v_admin);
    perform start_game(g4);
    v_step := 'at the start both teams have Karamja, from the moment it started';
    select count(*) into n from region_unlocks u join games x on x.id = u.game_id
     where u.game_id = g4 and u.region = 'karamja' and u.passive and u.opened_at = x.started_at;
    select discord_line(e) into s from game_events e where e.game_id = g4 and e.type = 'game_started';
    select count(*) into n2 from game_events where game_id = g4 and type = 'region_opened';
    v_log := v_log || pg_temp.smoke_line(v_step,
               n = 2 and n2 = 0 and s ilike '%**Karamja** is open to every team.', n || ' teams; ' || s);

    v_step := 'and it is fixed from then on';
    begin
      perform admin_set_region_passive(g4, null);
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was saved');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%fixed once%', sqlerrm);
    end;

    perform pg_temp.smoke_as(v_mate);
    v_step := 'before the first pick Mate sees Karamja''s two tasks and finishes both';
    select count(*) into n from tiles_for_me(g4);
    perform pg_temp.smoke_complete(g4, red, t[701]);
    perform pg_temp.smoke_complete(g4, red, t[702]);
    st := regions_state(g4, red);
    select count(*) into n2 from game_events where game_id = g4 and type = 'region_completed';
    select x.points, x.picks into n3, n4 from regions_standings(g4) x where x.team_id = red;
    v_log := v_log || pg_temp.smoke_line(v_step,
               n = 2 and n3 = 5, n || ' tiles, ' || n3 || ' points');
    v_log := v_log || pg_temp.smoke_line('all of Karamja done earns no pick',
               n2 = 0 and n4 = 0 and (st ->> 'picks')::int = 0
               and (st ->> 'needs_start')::boolean and st ->> 'passive' = 'karamja'
               and (select needs_start and regions_open = '{karamja}' and regions_complete = '{}'
                      from regions_standings(g4) where team_id = red),
               n2 || ' region_completed, ' || n4 || ' pick(s)');

    v_step := 'the first region is still the captain''s';
    begin
      perform regions_pick(g4, 'misthalin');
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was picked');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%captain picks%', sqlerrm);
    end;

    perform pg_temp.smoke_as(v_red);
    v_step := 'Karamja cannot be picked';
    begin
      perform regions_pick(g4, 'karamja');
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was picked');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%already has Karamja%', sqlerrm);
    end;

    v_step := 'the captain picks Misthalin, free; no second pick without completing it';
    res := regions_pick(g4, 'misthalin');
    begin
      perform regions_pick(g4, 'asgarnia');
      b := false;
    exception when others then
      b := sqlerrm ilike 'No pick yet%';
    end;
    v_log := v_log || pg_temp.smoke_line(v_step,
               (res ->> 'first')::boolean and res ->> 'funded_by' is null and b
               and not (regions_state(g4, red) ->> 'needs_start')::boolean, res::text);

    v_step := 'Misthalin complete pays for Asgarnia, not Karamja';
    perform pg_temp.smoke_complete(g4, red, t[1]);
    res := regions_pick(g4, 'asgarnia');
    v_log := v_log || pg_temp.smoke_line(v_step, res ->> 'funded_by' = 'misthalin', res::text);

    perform pg_temp.smoke_as(v_admin);
    perform admin_end_game(g4);
    v_step := 'the replay: the chosen regions, and every point';
    select count(*) filter (where worth is null), sum(worth) into n, n2 from regions_replay(g4);
    v_log := v_log || pg_temp.smoke_line(v_step, n = 2 and n2 = 7, n || ' opened, ' || n2 || ' points');

    v_step := 'a reset closes Karamja too, and a new start opens it again';
    perform admin_reset_game(g4, true);
    select count(*) into n from region_unlocks where game_id = g4;
    perform start_game(g4);
    select count(*) into n2 from region_unlocks where game_id = g4;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0 and n2 = 2, n || ' then ' || n2);

    v_step := 'done';
  exception when others then
    v_log := v_log || E'\n\nSTOPPED at "' || v_step || '": ' || sqlerrm;
  end;

  raise exception using message =
    E'REGION BINGO SMOKE TEST -- this error is deliberate: it rolled everything back, nothing was saved.\n'
    || (select count(*) from regexp_matches(v_log, E'\nPASS', 'g')) || ' passed, '
    || (select count(*) from regexp_matches(v_log, E'\nFAIL', 'g')) || ' failed'
    || case when v_step <> 'done' then ', and it stopped early' else '' end
    || E'\n' || v_log;
end;
$smoke$;
