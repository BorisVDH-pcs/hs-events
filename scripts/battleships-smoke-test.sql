-- High Society Events -- battleships smoke test that leaves nothing behind
--
-- Paste the whole file into the Supabase SQL editor and press Run, or let CI
-- run it (scripts/run-smoke-tests.sh, from .github/workflows/db-test.yml).
--
-- It plays one 10x10 match end to end, through the same functions the site
-- calls, as five throwaway accounts that exist only inside this run:
--
--   Smoke Organiser (admin)      Smoke Red Captain, Smoke Red Mate (Red)
--   Smoke Blue Captain (Blue)    Smoke Outsider (on no team)
--
-- Nothing is kept: the whole test is one DO block that ALWAYS ends by raising
-- an error, which rolls every change back -- the accounts, the game, the
-- fleets, the shots, the events. Because nothing commits, no Discord message
-- is sent and no realtime update reaches an open page.
--
-- So the editor will show this as an ERROR. That is the point: the error text
-- IS the report, one PASS/FAIL line per check. Look for any line starting with
-- FAIL, or a "STOPPED at" line if something broke part-way.
--
-- What it covers, in order:
--   1. creating the game, and the two-team rule;
--   2. placing a fleet: who may, and every guard place_fleet has. These are
--      the guards 0016 lost by accident and 0017 put back -- an organiser
--      placing either fleet, every cell on the grid, and ships that do not
--      touch, not even at a corner -- so losing them again fails here;
--   3. starting: placement first, a captain on each team, both fleets placed;
--      and the fleets freezing the moment it starts;
--   4. firing: claims and the slot limit, misses, hits, a two-screenshot
--      square, a sinking and the ring of water it reveals, the win;
--   5. the two secrets -- where the enemy's ships are, and what is on squares
--      a team has not claimed -- read as the site reads them, under
--      row-level security;
--   6. after the end: no more shots, every task shown;
--   7. taking the winning screenshot back reopens the match; resetting.
--
-- Fleets, rows first then columns, 1 to 10:
--
--   Blue (placed by the organiser)     Red (placed by Red's captain)
--   row 1, cols 1-5   Man o' War       col 10, rows 1-5   Man o' War
--   row 3, cols 1-4   Galleon          col 8,  rows 1-4   Galleon
--   row 5, cols 1-3   Frigate          col 6,  rows 1-3   Frigate
--   row 7, cols 1-3   Frigate          row 10, cols 6-8   Frigate
--   row 9, cols 1-2   Cutter           row 8,  cols 9-10  Cutter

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
  select E'\n' || case when p_ok then 'PASS  ' else 'FAIL  ' end
         || p_step || coalesce(' -- ' || p_detail, '');
$$;

create function pg_temp.smoke_refused(p_step text, p_sql text, p_like text)
returns text language plpgsql as $$
begin
  execute p_sql;
  return pg_temp.smoke_line(p_step, false, 'it was allowed');
exception when others then
  return pg_temp.smoke_line(p_step, sqlerrm ilike p_like, sqlerrm);
end;
$$;

-- One ship as place_fleet takes it: `p_size` cells from (row, col), across
-- unless `p_down`.
create function pg_temp.ship(p_row int, p_col int, p_size int, p_down boolean default false)
returns jsonb language sql as $$
  select jsonb_build_object('size', p_size, 'cells',
    (select jsonb_agg(jsonb_build_object(
              'row', p_row + case when p_down then i else 0 end,
              'col', p_col + case when p_down then 0 else i end) order by i)
       from generate_series(0, p_size - 1) as i));
$$;

-- A ship given cell by cell, for the shapes ship() cannot make.
create function pg_temp.ship_cells(p_size int, p_cells int[][])
returns jsonb language sql as $$
  select jsonb_build_object('size', p_size, 'cells',
    (select jsonb_agg(jsonb_build_object('row', p_cells[i][1], 'col', p_cells[i][2]) order by i)
       from generate_subscripts(p_cells, 1) as i));
$$;

create function pg_temp.tile_at(p_game uuid, p_row int, p_col int) returns uuid
language sql as $$
  select id from tiles where game_id = p_game and "row" = p_row and col = p_col;
$$;

-- One screenshot on a claim, filed where the client would file it.
create function pg_temp.upload(p_game uuid, p_team uuid, p_claim uuid, p_n int default 1)
returns jsonb language plpgsql as $$
begin
  return add_evidence(p_claim, pg_temp.smoke_file(p_game || '/' || p_team || '/' || p_claim || '/smoke-' || p_n || '.png'),
                      null, null, null);
end;
$$;

-- The player acting now claims a square and hands in one screenshot.
create function pg_temp.shoot(p_game uuid, p_team uuid, p_row int, p_col int)
returns jsonb language plpgsql as $$
declare c tile_claims;
begin
  c := claim_tile(pg_temp.tile_at(p_game, p_row, p_col));
  return pg_temp.upload(p_game, p_team, c.id);
end;
$$;

do $smoke$
declare
  v_log     text := '';
  v_step    text := 'creating the throwaway accounts';
  v_admin   uuid := gen_random_uuid();
  v_redcap  uuid := gen_random_uuid();
  v_redmate uuid := gen_random_uuid();
  v_bluecap uuid := gen_random_uuid();
  v_out     uuid := gen_random_uuid();
  g1 uuid;
  red uuid; blue uuid;
  red_fleet jsonb; blue_fleet jsonb;
  c tile_claims;
  ca uuid; cb uuid; cc uuid; c_blue uuid; c_last uuid;
  ev uuid;
  res jsonb;
  n int; n2 int; n3 int; n4 int; n5 int;
  b boolean;
  s text;
  g games%rowtype;
  r int; k int;
  cell int[];
begin
  begin  -- everything; a surprise is caught below so the report survives

    -- ========================================================
    -- Throwaway accounts (the signup trigger makes their profiles)
    -- ========================================================
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
           u.email, '', '{}'::jsonb, jsonb_build_object('display_name', u.name), now(), now()
      from (values
              (v_admin,   'smoke-bs-admin@players.hs-battleships.invalid',    'Smoke Organiser'),
              (v_redcap,  'smoke-bs-redcap@players.hs-battleships.invalid',   'Smoke Red Captain'),
              (v_redmate, 'smoke-bs-redmate@players.hs-battleships.invalid',  'Smoke Red Mate'),
              (v_bluecap, 'smoke-bs-bluecap@players.hs-battleships.invalid',  'Smoke Blue Captain'),
              (v_out,     'smoke-bs-outsider@players.hs-battleships.invalid', 'Smoke Outsider')
           ) as u(id, email, name);
    update profiles set is_admin = true where id = v_admin;

    select count(*) into n from profiles
     where id in (v_admin, v_redcap, v_redmate, v_bluecap, v_out);
    v_log := v_log || pg_temp.smoke_line('five throwaway profiles made', n = 5, n || ' profiles');

    -- ========================================================
    -- 1. Creating the game
    -- ========================================================
    perform pg_temp.smoke_as(v_redcap);
    v_log := v_log || pg_temp.smoke_refused('a player cannot create a game',
      $q$select admin_new_game('Smoke', 'battleships', array['A', 'B'], 10::smallint, null)$q$,
      '%not a mode you run%');

    perform pg_temp.smoke_as(v_admin);
    v_log := v_log || pg_temp.smoke_refused('battleships needs exactly two teams',
      $q$select admin_new_game('Smoke', 'battleships', array['A', 'B', 'C'], 10::smallint, null)$q$,
      '%exactly two teams%');

    v_step := 'create the game (10x10, Red v Blue)';
    g1 := admin_new_game('Smoke battleships', 'battleships', array['Red', 'Blue'], 10::smallint, null);
    select * into g from games where id = g1;
    select id into red  from teams where game_id = g1 and slot = 1;
    select id into blue from teams where game_id = g1 and slot = 2;
    v_log := v_log || pg_temp.smoke_line(v_step,
               g.mode = 'battleships' and g.status = 'setup' and g.grid_size = 10
               and g.fleet = '{2,3,3,4,5}' and red is not null and blue is not null,
               g.mode || ', ' || g.status || ', ' || g.grid_size || 'x' || g.grid_size
               || ', fleet ' || array_to_string(g.fleet, ',') || ', '
               || g.max_active_tiles || ' squares at a time');

    v_log := v_log || pg_temp.smoke_refused('a third team is refused',
      format('select admin_add_team(%L, %L)', g1, 'Green'), '%exactly two teams%');

    v_step := 'fill the board (Blue''s A1 needs two screenshots)';
    for r in 1 .. 10 loop
      for k in 1 .. 10 loop
        perform admin_set_tile(g1, r::smallint, k::smallint,
                  case when r = 1 and k = 1
                       then '{"name":"Smoke two-shot","rule":"points","amount":2}'::jsonb
                       else jsonb_build_object('name', 'Smoke task ' || r || ',' || k) end);
      end loop;
    end loop;
    select count(*) into n from tiles where game_id = g1;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 100, n || ' tiles');

    v_step := 'roster: Red has a captain and a mate; Blue''s captain starts as a plain member';
    perform admin_set_member(red,  v_redcap,  'captain');
    perform admin_set_member(red,  v_redmate, 'member');
    perform admin_set_member(blue, v_bluecap, 'member');
    select count(*) into n from team_members where team_id in (red, blue);
    v_log := v_log || pg_temp.smoke_line(v_step, n = 3, n || ' on the roster');

    -- ========================================================
    -- 2. Placing a fleet
    -- ========================================================
    red_fleet := jsonb_build_array(
      pg_temp.ship(1, 10, 5, true), pg_temp.ship(1, 8, 4, true), pg_temp.ship(1, 6, 3, true),
      pg_temp.ship(10, 6, 3), pg_temp.ship(8, 9, 2));
    blue_fleet := jsonb_build_array(
      pg_temp.ship(1, 1, 5), pg_temp.ship(3, 1, 4), pg_temp.ship(5, 1, 3),
      pg_temp.ship(7, 1, 3), pg_temp.ship(9, 1, 2));

    perform pg_temp.smoke_as(v_redcap);
    v_log := v_log || pg_temp.smoke_refused('no placing before placement opens',
      format('select place_fleet(%L, %L)', red, red_fleet), '%placement is closed%setup%');

    v_log := v_log || pg_temp.smoke_refused('no starting from setup either',
      format('select start_game(%L)', g1), '%organiser%');
    perform pg_temp.smoke_as(v_admin);
    v_log := v_log || pg_temp.smoke_refused('the organiser cannot start from setup',
      format('select start_game(%L)', g1), '%only be started from placement%');

    v_step := 'the organiser opens placement';
    perform admin_open_placement(g1);
    select status::text into s from games where id = g1;
    v_log := v_log || pg_temp.smoke_line(v_step, s = 'placement', s);

    perform pg_temp.smoke_as(v_redmate);
    v_log := v_log || pg_temp.smoke_refused('a player who is not captain cannot place',
      format('select place_fleet(%L, %L)', red, red_fleet), '%team captain%');
    perform pg_temp.smoke_as(v_out);
    v_log := v_log || pg_temp.smoke_refused('an outsider cannot place',
      format('select place_fleet(%L, %L)', red, red_fleet), '%team captain%');
    perform pg_temp.smoke_as(v_bluecap);
    v_log := v_log || pg_temp.smoke_refused('Blue cannot place Red''s fleet',
      format('select place_fleet(%L, %L)', red, red_fleet), '%team captain%');

    -- Each of these is Red's good fleet with one ship swapped for a bad one.
    perform pg_temp.smoke_as(v_redcap);
    v_log := v_log || pg_temp.smoke_refused('a ship off the edge of the grid',
      format('select place_fleet(%L, %L)', red,
             jsonb_set(red_fleet, '{4}', pg_temp.ship(10, 10, 2))), '%outside the 10 x 10 grid%');
    v_log := v_log || pg_temp.smoke_refused('a ship that bends',
      format('select place_fleet(%L, %L)', red,
             jsonb_set(red_fleet, '{4}', pg_temp.ship_cells(2, array[[8, 9], [9, 10]]))),
      '%neither horizontal nor vertical%');
    v_log := v_log || pg_temp.smoke_refused('a ship with a gap in it',
      format('select place_fleet(%L, %L)', red,
             jsonb_set(red_fleet, '{3}', pg_temp.ship_cells(3, array[[10, 6], [10, 7], [10, 9]]))),
      '%not contiguous%');
    v_log := v_log || pg_temp.smoke_refused('a ship whose size does not match its cells',
      format('select place_fleet(%L, %L)', red,
             jsonb_set(red_fleet, '{4,size}', '3'::jsonb)), '%declares size 3 but supplied 2%');
    v_log := v_log || pg_temp.smoke_refused('a fleet one ship short',
      format('select place_fleet(%L, %L)', red, red_fleet - 4), '%Fleet must be sizes 2,3,3,4,5%');
    v_log := v_log || pg_temp.smoke_refused('ships side by side',
      format('select place_fleet(%L, %L)', red,
             jsonb_set(red_fleet, '{4}', pg_temp.ship(6, 10, 2, true))), '%may not touch%r6c10%');
    v_log := v_log || pg_temp.smoke_refused('ships touching only at a corner',
      format('select place_fleet(%L, %L)', red,
             jsonb_set(red_fleet, '{4}', pg_temp.ship(6, 8, 2))), '%may not touch%r6c9%');

    v_step := 'a refused fleet leaves nothing behind';
    select count(*) into n  from ships where team_id = red;
    select count(*) into n2 from game_events where game_id = g1 and type = 'fleet_placed';
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0 and n2 = 0,
               n || ' ships, ' || n2 || ' fleet_placed events');

    v_step := 'Red''s captain places a good fleet';
    perform place_fleet(red, red_fleet);
    select count(*) into n  from ships where team_id = red;
    select count(*) into n2 from ship_cells where team_id = red;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 5 and n2 = 17, n || ' ships, ' || n2 || ' cells');

    v_step := 'the event says only that a fleet was placed, never where';
    select count(*), bool_and(payload = '{"ships": 5}'::jsonb) into n, b
      from game_events where game_id = g1 and type = 'fleet_placed' and team_id = red;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 1 and b, n || ' event(s)');

    v_step := 'placing again replaces the fleet rather than adding to it';
    perform place_fleet(red, red_fleet);
    select count(*) into n from ships where team_id = red;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 5, n || ' ships');

    -- ========================================================
    -- 3. Starting
    -- ========================================================
    perform pg_temp.smoke_as(v_admin);
    v_log := v_log || pg_temp.smoke_refused('no start while Blue has no captain, and it says which team',
      format('select start_game(%L)', g1), '%Blue needs a captain%');

    perform admin_set_member(blue, v_bluecap, 'captain');
    v_log := v_log || pg_temp.smoke_refused('no start while a fleet is missing',
      format('select start_game(%L)', g1), '%1 team(s) have not finished placing%');

    v_step := 'the organiser may place either fleet: Blue''s';
    perform place_fleet(blue, blue_fleet);
    select count(*) into n from ship_cells where team_id = blue;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 17, n || ' cells');

    v_step := 'the organiser sees both fleets';
    select count(*) into n from admin_list_ship_cells(g1);
    v_log := v_log || pg_temp.smoke_line(v_step, n = 34, n || ' cells');

    perform pg_temp.smoke_as(v_redcap);
    v_log := v_log || pg_temp.smoke_refused('a captain cannot start the game',
      format('select start_game(%L)', g1), '%organiser%');

    v_step := 'the organiser starts it';
    perform pg_temp.smoke_as(v_admin);
    perform start_game(g1);
    select status::text into s from games where id = g1;
    select count(*) into n from game_events where game_id = g1 and type = 'game_started';
    v_log := v_log || pg_temp.smoke_line(v_step, s = 'active' and n = 1, s || ', ' || n || ' game_started');

    perform pg_temp.smoke_as(v_redcap);
    v_log := v_log || pg_temp.smoke_refused('the fleet is frozen once it starts: place_fleet',
      format('select place_fleet(%L, %L)', red, red_fleet), '%placement is closed%active%');
    -- Not through any function: the table itself refuses, whoever asks.
    v_log := v_log || pg_temp.smoke_refused('...and the table itself refuses a change, organiser or not',
      format('delete from ship_cells where team_id = %L', red), '%locked once the game leaves placement%');

    -- ========================================================
    -- 4. Firing
    -- ========================================================
    perform pg_temp.smoke_as(v_out);
    v_log := v_log || pg_temp.smoke_refused('an outsider cannot claim a square',
      format('select claim_tile(%L)', pg_temp.tile_at(g1, 6, 6)), '%not a member of a team%');

    v_step := 'Red claims three squares: F6 (water), I1 (Blue''s Cutter) and H1 (next to it)';
    perform pg_temp.smoke_as(v_redcap);
    c := claim_tile(pg_temp.tile_at(g1, 6, 6));  ca := c.id;
    c := claim_tile(pg_temp.tile_at(g1, 9, 1));  cb := c.id;
    perform pg_temp.smoke_as(v_redmate);  -- any player on the team may claim
    c := claim_tile(pg_temp.tile_at(g1, 8, 1));  cc := c.id;
    select count(*) into n from tile_claims where team_id = red and status = 'active';
    v_log := v_log || pg_temp.smoke_line(v_step, n = 3, n || ' active');

    v_log := v_log || pg_temp.smoke_refused('a claim twice over is refused',
      format('select claim_tile(%L)', pg_temp.tile_at(g1, 6, 6)), '%already has that tile locked in%');
    v_log := v_log || pg_temp.smoke_refused('a fourth square is refused: three at a time',
      format('select claim_tile(%L)', pg_temp.tile_at(g1, 6, 7)), '%already holding 3 active tiles%');

    perform pg_temp.smoke_as(v_bluecap);
    v_log := v_log || pg_temp.smoke_refused('Blue cannot hand in a screenshot on Red''s square',
      format('select pg_temp.upload(%L, %L, %L)', g1, red, ca), '%belongs to the other team%');
    perform pg_temp.smoke_as(v_redcap);
    v_log := v_log || pg_temp.smoke_refused('a screenshot filed under another square is refused',
      format($q$select add_evidence(%L, %L || '/' || %L || '/' || %L || '/x.png', null, null, null)$q$,
             ca, g1, red, cb), '%does not belong to this claim%');

    -- The secret of an unclaimed square, through the function the board reads.
    v_step := 'only Red sees the task on the square Red claimed';
    select name into s from tiles_for_me(g1) where "row" = 6 and col = 6;
    perform pg_temp.smoke_as(v_bluecap);
    select count(*) filter (where name is not null) into n from tiles_for_me(g1);
    select name is null into b from tiles_for_me(g1) where "row" = 6 and col = 6;
    v_log := v_log || pg_temp.smoke_line(v_step, s = 'Smoke task 6,6' and b and n = 0,
               'Red reads "' || coalesce(s, '') || '"; Blue reads ' || n || ' task names');

    v_step := 'a screenshot on water is a miss, and frees the slot';
    perform pg_temp.smoke_as(v_redcap);
    res := pg_temp.upload(g1, red, ca);
    select count(*) into n from tile_claims where team_id = red and status = 'active';
    v_log := v_log || pg_temp.smoke_line(v_step,
               (res ->> 'fired')::boolean and res ->> 'result' = 'miss' and n = 2,
               coalesce(res ->> 'result', 'not fired') || ', ' || n || ' still active');

    v_log := v_log || pg_temp.smoke_refused('a square already fired at cannot be claimed again',
      format('select claim_tile(%L)', pg_temp.tile_at(g1, 6, 6)), '%already fired at that square%');

    v_step := 'a screenshot on a hull is a hit; one hit does not sink the Cutter';
    res := pg_temp.upload(g1, red, cb);
    select count(*) into n from game_events where game_id = g1 and type = 'ship_sunk';
    v_log := v_log || pg_temp.smoke_line(v_step, res ->> 'result' = 'hit' and n = 0,
               coalesce(res ->> 'result', 'not fired') || ', ' || n || ' sunk');

    v_step := 'the second hit sinks it';
    res := pg_temp.shoot(g1, red, 9, 2);
    select count(*), max((payload ->> 'size')::int) into n, n2
      from game_events where game_id = g1 and type = 'ship_sunk';
    v_log := v_log || pg_temp.smoke_line(v_step, res ->> 'result' = 'hit' and n = 1 and n2 = 2,
               n || ' sunk, size ' || coalesce(n2::text, '?'));

    v_step := 'the water around it is marked for Red, all 7 squares, free';
    select count(*) into n
      from tile_claims tc join tiles t on t.id = tc.tile_id
     where tc.team_id = red and t.game_id = g1
       and tc.status = 'fired' and tc.result = 'miss'
       and (t."row", t.col) in ((8, 1), (8, 2), (8, 3), (9, 3), (10, 1), (10, 2), (10, 3))
       and not exists (select 1 from tile_evidence e where e.claim_id = tc.id);
    v_log := v_log || pg_temp.smoke_line(v_step, n = 7, n || ' of 7');

    v_step := 'Red''s open claim on H1, now known water, gave its slot back';
    select count(*) into n from tile_claims where id = cc;
    select count(*) into n2 from game_events
     where game_id = g1 and team_id = red and type = 'slot_freed'
       and payload ->> 'reason' = 'ring_revealed';
    select count(*) into n3 from tile_claims where team_id = red and status = 'active';
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0 and n2 = 1 and n3 = 0,
               n || ' old claim left, ' || n2 || ' slot_freed, ' || n3 || ' active');

    v_step := 'the first of two screenshots on A1 does not fire';
    c := claim_tile(pg_temp.tile_at(g1, 1, 1));
    res := pg_temp.upload(g1, red, c.id, 1);
    v_log := v_log || pg_temp.smoke_line(v_step,
               not (res ->> 'fired')::boolean and (res ->> 'evidence_count')::int = 1,
               'fired=' || (res ->> 'fired') || ', count=' || (res ->> 'evidence_count'));

    v_step := 'the second one fires: a hit';
    res := pg_temp.upload(g1, red, c.id, 2);
    v_log := v_log || pg_temp.smoke_line(v_step, res ->> 'result' = 'hit',
               coalesce(res ->> 'result', 'not fired'));

    -- ========================================================
    -- 5. The two secrets, read as the site reads them
    -- ========================================================
    -- Blue fires once too, so each side has something of its own to hide.
    perform pg_temp.smoke_as(v_bluecap);
    res := pg_temp.shoot(g1, blue, 1, 10);   -- Red's Man o' War

    -- The authenticated role, under row-level security. Values only here;
    -- logged after the role resets.
    v_step := 'reading as Blue under row-level security';
    execute 'set local role authenticated';
    select count(*) into n  from ship_cells where team_id = red;
    select count(*) into n2 from ship_cells where team_id = blue;
    select count(*) into n3 from tile_evidence where team_id = red;
    select count(*) into n4 from game_events
     where game_id = g1 and team_id = red and type = 'evidence_submitted';
    select count(*) into n5 from tiles where game_id = g1;
    execute 'reset role';
    v_log := v_log || pg_temp.smoke_line('Blue cannot see where Red''s ships are', n = 0, n || ' cells visible');
    v_log := v_log || pg_temp.smoke_line('Blue sees its own fleet', n2 = 17, n2 || ' cells');
    v_log := v_log || pg_temp.smoke_line('Blue cannot see Red''s screenshots', n3 = 0, n3 || ' visible');
    v_log := v_log || pg_temp.smoke_line('Blue cannot see Red''s submission events', n4 = 0, n4 || ' visible');
    v_log := v_log || pg_temp.smoke_line('the tiles table cannot be read directly', n5 = 0, n5 || ' rows');

    v_step := 'reading as Red, and as a signed-out visitor';
    perform pg_temp.smoke_as(v_redmate);
    execute 'set local role authenticated';
    select count(*) into n  from ship_cells where team_id = red;
    select count(*) into n2 from tile_evidence where team_id = red;
    execute 'reset role';
    begin
      execute 'set local role anon';
      select count(*) into n3 from ship_cells where team_id in (red, blue);
      execute 'reset role';
    exception when insufficient_privilege then
      execute 'reset role';
      n3 := 0;  -- no grant at all is hidden too
    end;
    v_log := v_log || pg_temp.smoke_line('Red''s mate sees Red''s own fleet and screenshots',
               n = 17 and n2 >= 4, n || ' cells, ' || n2 || ' screenshots');
    v_log := v_log || pg_temp.smoke_line('a signed-out visitor sees no fleet at all', n3 = 0, n3 || ' cells');

    v_step := 'the public feed never names a task';
    select count(*) into n from game_events
     where game_id = g1
       and not is_team_private_event(type)
       and (payload ? 'tile_name' or payload ? 'name' or payload ? 'icon');
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0, n || ' public events with a task in them');

    -- ========================================================
    -- 4, continued. The win
    -- ========================================================
    v_step := 'Red sinks the rest of Blue''s fleet but one square';
    perform pg_temp.smoke_as(v_redcap);
    foreach cell slice 1 in array array[
        [1, 2], [1, 3], [1, 4], [1, 5],
        [3, 1], [3, 2], [3, 3], [3, 4],
        [5, 1], [5, 2], [5, 3],
        [7, 1], [7, 2]] loop
      res := pg_temp.shoot(g1, red, cell[1], cell[2]);
      if res ->> 'result' is distinct from 'hit' then
        raise exception 'shot at %,% was %', cell[1], cell[2], coalesce(res ->> 'result', 'not fired');
      end if;
    end loop;
    select count(*) into n from game_events where game_id = g1 and type = 'ship_sunk';
    select status::text into s from games where id = g1;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 4 and s = 'active', n || ' sunk, ' || s);

    -- Blue is mid-square when the end comes.
    perform pg_temp.smoke_as(v_bluecap);
    c := claim_tile(pg_temp.tile_at(g1, 2, 2));  c_blue := c.id;

    v_step := 'the last hit wins it for Red';
    perform pg_temp.smoke_as(v_redcap);
    c := claim_tile(pg_temp.tile_at(g1, 7, 3));  c_last := c.id;
    res := pg_temp.upload(g1, red, c_last);
    select * into g from games where id = g1;
    select count(*) into n from game_events where game_id = g1 and type = 'game_won';
    select ships_sunk into n2 from team_scores(g1) where team_id = red;
    v_log := v_log || pg_temp.smoke_line(v_step,
               res ->> 'result' = 'hit' and g.status = 'finished' and g.winner_team_id = red
               and g.ended_at is not null and n = 1 and n2 = 5,
               g.status || ', ' || n || ' game_won, Red sank ' || coalesce(n2::text, '?'));

    -- ========================================================
    -- 6. After the end
    -- ========================================================
    v_log := v_log || pg_temp.smoke_refused('no new claims once it is over',
      format('select claim_tile(%L)', pg_temp.tile_at(g1, 6, 7)), '%not active%');

    perform pg_temp.smoke_as(v_bluecap);
    v_log := v_log || pg_temp.smoke_refused('Blue''s square left open cannot be fired now',
      format('select pg_temp.upload(%L, %L, %L)', g1, blue, c_blue), '%finished%no more shots%');
    select count(*) into n from tile_evidence where claim_id = c_blue;
    v_log := v_log || pg_temp.smoke_line('...and the refused screenshot was not kept', n = 0, n || ' kept');

    v_step := 'after the end every square''s task is shown';
    select count(*) filter (where name is null) into n from tiles_for_me(g1);
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0, n || ' still hidden from Blue');

    -- ========================================================
    -- 7. Taking it back, and resetting
    -- ========================================================
    select id into ev from tile_evidence where claim_id = c_last;

    perform pg_temp.smoke_as(v_redcap);
    v_log := v_log || pg_temp.smoke_refused('a player cannot withdraw a screenshot',
      format('select admin_revoke_evidence(%L)', ev), '%not your game%');

    v_step := 'a dry run of withdrawing the winning screenshot says what it would do';
    perform pg_temp.smoke_as(v_admin);
    res := admin_revoke_evidence(ev, true);
    select status::text into s from games where id = g1;
    v_log := v_log || pg_temp.smoke_line(v_step,
               (res ->> 'unfired')::boolean and (res ->> 'ship_refloated')::boolean
               and (res ->> 'game_reopened')::boolean and s = 'finished',
               'unfired=' || (res ->> 'unfired') || ', refloated=' || (res ->> 'ship_refloated')
               || ', reopened=' || (res ->> 'game_reopened') || '; game still ' || s);

    v_step := 'withdrawing it reopens the match and refloats the Frigate';
    res := admin_revoke_evidence(ev, false);
    select * into g from games where id = g1;
    select count(*) into n from ship_status where team_id = blue and not sunk;
    select status::text into s from tile_claims where id = c_last;
    v_log := v_log || pg_temp.smoke_line(v_step,
               g.status = 'active' and g.winner_team_id is null and n = 1
               and s is distinct from 'fired',
               g.status || ', winner ' || coalesce(g.winner_team_id::text, 'none') || ', '
               || n || ' ship afloat, the square is ' || coalesce(s, 'gone'));

    v_step := 'the other team is told only that a shot was withdrawn';
    perform pg_temp.smoke_as(v_bluecap);
    execute 'set local role authenticated';
    select count(*) into n from game_events
     where game_id = g1 and team_id = red and type = 'evidence_revoked';
    execute 'reset role';
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0, n || ' of Red''s withdrawals readable by Blue');

    perform pg_temp.smoke_as(v_redcap);
    v_log := v_log || pg_temp.smoke_refused('a player cannot reset the game',
      format('select admin_reset_game(%L, false)', g1), '%admins only%');

    v_step := 'reset, keeping the fleets';
    perform pg_temp.smoke_as(v_admin);
    perform admin_reset_game(g1, false);
    select status::text into s from games where id = g1;
    select count(*) into n from tile_claims tc join tiles t on t.id = tc.tile_id where t.game_id = g1;
    select count(*) into n2 from ships where team_id in (red, blue);
    v_log := v_log || pg_temp.smoke_line(v_step, s = 'placement' and n = 0 and n2 = 10,
               s || ', ' || n || ' claims, ' || n2 || ' ships');

    v_step := 'reset again, clearing them';
    perform admin_reset_game(g1, true);
    select count(*) into n from ships where team_id in (red, blue);
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0, n || ' ships');

    v_step := 'done';
  exception when others then
    v_log := v_log || E'\n\nSTOPPED at "' || v_step || '": ' || sqlerrm;
  end;

  raise exception using message =
    E'BATTLESHIPS SMOKE TEST -- this error is deliberate: it rolled everything back, nothing was saved.\n'
    || (select count(*) from regexp_matches(v_log, E'\nPASS', 'g')) || ' passed, '
    || (select count(*) from regexp_matches(v_log, E'\nFAIL', 'g')) || ' failed'
    || case when v_step <> 'done' then ', and it stopped early' else '' end
    || E'\n' || v_log;
end;
$smoke$;
