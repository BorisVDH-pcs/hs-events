-- High Society Events -- group fun and hosting smoke test that leaves nothing behind
--
-- Paste the whole file into the Supabase SQL editor and press Run.
--
-- It runs announcements, "I'm on this", dealing the teams, line bonuses, the
-- awards and the reminders (20261225100100 to 20261225100600) through the real
-- functions, on one small bingo and six throwaway accounts that exist only
-- inside this run.
--
-- No real account is touched, and nothing is kept: the whole test is one DO
-- block that ALWAYS ends by raising an error, which rolls every change back.
--
-- So the editor will show this as an ERROR. That is the point: the error text
-- IS the report, one PASS/FAIL line per check. Look for any line starting with
-- FAIL, or a "STOPPED at" line if something broke part-way.
--
-- WHAT IT CANNOT COVER. now() stands still inside one transaction, so the
-- times a tile was finished are written in by hand before the awards are read.
-- And pg_cron calling send_due_reminders() is only checked as a job that is
-- there, not as a job that runs.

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

-- Runs a call that has to be refused, with words from the reason it must give.
create function pg_temp.smoke_refused(p_step text, p_call text, p_reason text)
returns text language plpgsql as $$
begin
  execute p_call;
  return pg_temp.smoke_line(p_step, false, 'it was allowed');
exception when others then
  return pg_temp.smoke_line(p_step, sqlerrm ilike '%' || p_reason || '%', sqlerrm);
end;
$$;

do $smoke$
declare
  v_log   text := '';
  v_step  text := 'creating the throwaway accounts';
  v_admin uuid := gen_random_uuid();
  v_p     uuid[] := array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(),
                          gen_random_uuid(), gen_random_uuid()];
  g1 uuid; red uuid; blue uuid;
  t1 uuid[] := '{}';        -- the nine tiles, in reading order
  red2 uuid; blue2 uuid;    -- a member of each team
  ev game_events%rowtype;
  s  record;
  c uuid; a uuid; j jsonb;
  n int; i int; k int;
  t text;
begin
  begin  -- everything; a surprise is caught below so the report survives

    insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
           u.email, '', '{}'::jsonb, jsonb_build_object('display_name', u.name), now(), now()
      from (select v_admin as id, 'smoke-fun-admin@players.hs-events.invalid' as email,
                   'Smoke Organiser' as name
            union all
            select v_p[x], 'smoke-fun-' || x || '@players.hs-events.invalid', 'Smoke P' || x
              from generate_series(1, 5) x) u;
    update profiles set is_admin = true where id = v_admin;

    -- ========================================================
    -- Fair teams in one press
    -- ========================================================
    perform pg_temp.smoke_as(v_admin);
    v_step := 'create the bingo';
    g1 := admin_new_game('Smoke fun', 'bingo', array['Red', 'Blue'], 3::smallint, now() + interval '3 hours');
    select id into red  from teams where game_id = g1 and slot = 1;
    select id into blue from teams where game_id = g1 and slot = 2;
    for i in 1 .. 3 loop
      for k in 1 .. 3 loop
        t1 := t1 || admin_set_tile(g1, i::smallint, k::smallint,
                                   jsonb_build_object('name', 'Smoke tile ' || i || ',' || k));
      end loop;
    end loop;

    v_step := 'five players sign up';
    for i in 1 .. 5 loop
      perform pg_temp.smoke_as(v_p[i]);
      perform game_signup_join(g1);
    end loop;

    v_log := v_log || pg_temp.smoke_refused('a player cannot deal the teams',
      format('select admin_deal_signups(%L)', g1), 'not your game');

    perform pg_temp.smoke_as(v_admin);
    v_step := 'a captain placed by hand stays, and the rest are dealt evenly';
    perform admin_set_member(red, v_p[1], 'captain');
    n := admin_deal_signups(g1);
    select count(*) filter (where team_id = red) * 10 + count(*) filter (where team_id = blue)
      into i from team_members where team_id in (red, blue);
    v_log := v_log || pg_temp.smoke_line(v_step, n = 4 and i in (32, 23)
      and exists (select 1 from team_members where team_id = red and profile_id = v_p[1] and role = 'captain'),
      n || ' dealt, sizes ' || i);

    v_step := 'dealing with nobody left to place does nothing';
    v_log := v_log || pg_temp.smoke_line(v_step, admin_deal_signups(g1) = 0, null);

    v_step := 'dealing again moves the players and keeps the captain';
    n := admin_deal_signups(g1, true);
    select count(*) into i from team_members where team_id in (red, blue);
    v_log := v_log || pg_temp.smoke_line(v_step, n = 4 and i = 5
      and exists (select 1 from team_members where team_id = red and profile_id = v_p[1] and role = 'captain'),
      n || ' dealt, ' || i || ' on a team');

    -- ========================================================
    -- Line bonuses: set before the start
    -- ========================================================
    v_step := 'a bingo has no line bonus until somebody sets one';
    select line_bonus into n from games where id = g1;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0, n::text);
    v_log := v_log || pg_temp.smoke_refused('a bonus of 26 is refused',
      format('select admin_set_line_bonus(%L, 26)', g1), '0 to 25');
    perform admin_set_line_bonus(g1, 3);

    -- ========================================================
    -- Reminders
    -- ========================================================
    v_step := 'the scheduler has the job';
    v_log := v_log || pg_temp.smoke_line(v_step, reminders_ready(), null);

    v_step := 'no reminder for a game that did not ask for one';
    perform admin_set_start_time(g1, now() + interval '20 minutes');
    perform send_due_reminders();
    select count(*) into n from game_events where game_id = g1 and type = 'reminder';
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0, n || ' sent');

    v_log := v_log || pg_temp.smoke_refused('two minutes before is refused',
      format('select admin_set_reminders(%L, 2)', g1), '5 minutes');

    v_step := 'a start within the hour is announced once, however often it is asked';
    perform admin_set_reminders(g1, 60);
    perform send_due_reminders();
    perform send_due_reminders();
    select count(*) into n from game_events where game_id = g1 and type = 'reminder';
    select * into ev from game_events where game_id = g1 and type = 'reminder' limit 1;
    t := discord_line(ev);
    v_log := v_log || pg_temp.smoke_line(v_step, n = 1 and t like '%Smoke fun%starts <t:%', n || ' sent: ' || coalesce(t, '-'));

    v_step := 'a moved start gets a reminder of its own';
    perform admin_set_start_time(g1, now() + interval '40 minutes');
    perform send_due_reminders();
    select count(*) into n from game_events where game_id = g1 and type = 'reminder';
    v_log := v_log || pg_temp.smoke_line(v_step, n = 2, n || ' sent');

    -- ========================================================
    -- The game starts
    -- ========================================================
    v_step := 'start the game';
    perform start_game(g1);
    v_log := v_log || pg_temp.smoke_refused('the bonus is fixed once it runs',
      format('select admin_set_line_bonus(%L, 0)', g1), 'scoring is fixed');
    v_log := v_log || pg_temp.smoke_refused('and so are dealt teams',
      format('select admin_deal_signups(%L)', g1), 'has started');

    v_step := 'an end three hours off is not announced, one within the hour is';
    perform send_due_reminders();
    select count(*) into n from game_events where game_id = g1 and payload ->> 'kind' = 'end';
    update games set started_at = now() - interval '5 hours', ends_at = now() + interval '50 minutes' where id = g1;
    perform send_due_reminders();
    select count(*) into i from game_events where game_id = g1 and payload ->> 'kind' = 'end';
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0 and i = 1, n || ' then ' || i);
    update games set started_at = now() where id = g1;

    -- ========================================================
    -- Announcements
    -- ========================================================
    v_step := 'an announcement is a public event, and cannot ping everyone';
    a := admin_announce(g1, '  Last hour, @everyone!  ');
    select * into ev from game_events where id = a;
    t := discord_line(ev);
    v_log := v_log || pg_temp.smoke_line(v_step,
      ev.payload ->> 'message' = 'Last hour, @everyone!' and not is_team_private_event(ev.type)
      and t like '%Announcement%Last hour%' and t not like '%@everyone%', t);
    v_log := v_log || pg_temp.smoke_refused('an empty one is refused',
      format('select admin_announce(%L, %L)', g1, '   '), 'write a message');
    v_log := v_log || pg_temp.smoke_refused('and one over 280 characters',
      format('select admin_announce(%L, %L)', g1, repeat('x', 281)), '280');

    perform pg_temp.smoke_as(v_p[1]);
    v_log := v_log || pg_temp.smoke_refused('a player cannot announce',
      format('select admin_announce(%L, %L)', g1, 'hi'), 'not your game');
    v_log := v_log || pg_temp.smoke_refused('or take one down',
      format('select admin_remove_announcement(%L)', a), 'not your game');

    perform pg_temp.smoke_as(v_admin);
    v_step := 'the organiser takes it down';
    perform admin_remove_announcement(a);
    v_log := v_log || pg_temp.smoke_line(v_step, not exists (select 1 from game_events where id = a), null);

    -- ========================================================
    -- I'm on this
    -- ========================================================
    select profile_id into red2  from team_members where team_id = red and role = 'member' limit 1;
    select profile_id into blue2 from team_members where team_id = blue limit 1;

    v_step := 'a team-mate sees who is on a tile';
    perform pg_temp.smoke_as(red2);
    perform tile_mark(t1[1], true);
    perform tile_mark(t1[1], true);   -- twice is once
    perform pg_temp.smoke_as(v_p[1]);
    j := tile_marks_for_me(g1);
    v_log := v_log || pg_temp.smoke_line(v_step, jsonb_array_length(j) = 1
      and j -> 0 ->> 'tile_id' = t1[1]::text and (j -> 0 ->> 'mine') = 'false', j::text);

    v_step := 'the other team and the organiser do not';
    perform pg_temp.smoke_as(blue2);
    n := jsonb_array_length(tile_marks_for_me(g1));
    perform pg_temp.smoke_as(v_admin);
    i := jsonb_array_length(tile_marks_for_me(g1));
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0 and i = 0, n || ' and ' || i);
    v_log := v_log || pg_temp.smoke_refused('somebody on no team cannot mark',
      format('select tile_mark(%L, true)', t1[1]), 'not on a team');

    v_step := 'taking a mark off';
    perform pg_temp.smoke_as(red2);
    perform tile_mark(t1[2], true);
    perform tile_mark(t1[2], false);
    n := jsonb_array_length(tile_marks_for_me(g1));
    v_log := v_log || pg_temp.smoke_line(v_step, n = 1, n || ' left');

    -- ========================================================
    -- Playing: Red a full row, Blue four loose tiles
    -- ========================================================
    v_step := 'Red completes the top row';
    for i in 1 .. 3 loop
      c := bingo_open_tile(t1[i]);
      perform add_evidence(c, pg_temp.smoke_file(g1 || '/' || red || '/' || c || '/smoke.png'), null, null, null);
      update tile_claims set fired_at = now() + make_interval(mins => i) where id = c;
    end loop;
    v_log := v_log || pg_temp.smoke_line('a finished tile drops its mark',
      jsonb_array_length(tile_marks_for_me(g1)) = 0, null);
    v_log := v_log || pg_temp.smoke_refused('and cannot be marked again',
      format('select tile_mark(%L, true)', t1[1]), 'already completed');

    select * into ev from game_events
     where game_id = g1 and type = 'tile_completed' and payload ->> 'tile_id' = t1[3]::text;
    t := discord_line(ev);
    v_log := v_log || pg_temp.smoke_line('the tile that makes the line says so',
      (ev.payload ->> 'lines_made')::int = 1 and (ev.payload ->> 'points')::int = 6
      and t like '%a full line (+3)%6 points%', t);

    v_step := 'Blue completes four tiles and no line';
    perform pg_temp.smoke_as(blue2);
    n := 0;
    foreach c in array array[t1[1], t1[2], t1[6], t1[7]] loop
      n := n + 1;
      c := bingo_open_tile(c);
      perform add_evidence(c, pg_temp.smoke_file(g1 || '/' || blue || '/' || c || '/smoke.png'), null, null, null);
      update tile_claims set fired_at = now() + make_interval(mins => 10 + n) where id = c;
    end loop;

    v_step := 'three tiles and a line beat four tiles';
    select * into s from bingo_standings(g1) where place = 1;
    v_log := v_log || pg_temp.smoke_line(v_step,
      s.team_id = red and s.tiles_completed = 3 and s.lines = 1 and s.points = 6,
      s.team_name || ', ' || s.points || ' points');

    v_step := 'awards are empty while the game runs';
    v_log := v_log || pg_temp.smoke_line(v_step, game_awards(g1) = '[]'::jsonb, null);

    -- ========================================================
    -- The end, and the awards
    -- ========================================================
    v_step := 'the time runs out and Red wins on points';
    update games set started_at = now() - interval '5 hours', ends_at = now() where id = g1;
    perform bingo_settle(g1);
    select winner_team_id into c from games where id = g1;
    select * into ev from game_events where game_id = g1 and type = 'game_ended';
    t := discord_line(ev);
    v_log := v_log || pg_temp.smoke_line(v_step, c = red and t like '%Red%wins with 6 points%', t);

    v_step := 'the awards';
    j := game_awards(g1);
    v_log := v_log || pg_temp.smoke_line('most tiles helped is Blue''s player, with four',
      j -> 0 ->> 'key' = 'most_helped' and j -> 0 ->> 'team' = 'Blue' and (j -> 0 ->> 'count')::int = 4
      and (j -> 0 ->> 'mine')::boolean, j -> 0 #>> '{}');
    v_log := v_log || pg_temp.smoke_line('the first tile is Red''s, the last minute Blue''s',
      j -> 1 ->> 'key' = 'first_tile' and j -> 1 ->> 'tile' = 'Smoke tile 1,1' and j -> 1 ->> 'team' = 'Red'
      and j -> 2 ->> 'key' = 'last_minute' and j -> 2 ->> 'tile' = 'Smoke tile 3,1',
      (j -> 1)::text || (j -> 2)::text);
    select count(*) into n from jsonb_array_elements(j) x where x ->> 'key' = 'team_hero';
    v_log := v_log || pg_temp.smoke_line('every team has a hero', n = 2, n || ' heroes');

    v_step := 'the same event in the player stats';
    select x ->> 'player_id' into t from jsonb_array_elements(j) x where x ->> 'key' = 'most_helped';
    j := player_stats(t::uuid);
    select x into ev.payload from jsonb_array_elements(j -> 'players') x where x ->> 'id' = t;
    v_log := v_log || pg_temp.smoke_line(v_step,
      (ev.payload ->> 'tiles')::int = 4 and (ev.payload ->> 'wins')::int = 0
      and (j #>> '{player,awards,most_helped}')::int = 1
      and j #>> '{player,events,0,team}' = 'Blue', (j -> 'player')::text);

    v_step := 'a tile the organiser takes back leaves the awards';
    perform pg_temp.smoke_as(v_admin);
    perform admin_revoke_evidence((select e.id from tile_evidence e join tile_claims tc on tc.id = e.claim_id
                                    where tc.tile_id = t1[7] and tc.team_id = blue));
    j := game_awards(g1);
    v_log := v_log || pg_temp.smoke_line(v_step, (j -> 0 ->> 'count')::int = 3
      -- Three each now, so the first award is shared.
      and j -> 1 ->> 'key' = 'most_helped'
      and exists (select 1 from jsonb_array_elements(j) x
                   where x ->> 'key' = 'last_minute' and x ->> 'tile' = 'Smoke tile 2,3'),
      jsonb_array_length(j) || ' awards');

    v_step := 'game history scores it in points';
    select x into j from jsonb_array_elements(game_history(500)) x where x ->> 'game_id' = g1::text;
    v_log := v_log || pg_temp.smoke_line(v_step,
      (j ->> 'line_bonus')::int = 3 and (j ->> 'out_of')::int = 27
      and (j -> 'standings' -> 0 ->> 'score')::int = 6, j ->> 'out_of');

    v_step := 'done';
  exception when others then
    v_log := v_log || E'\n\nSTOPPED at "' || v_step || '": ' || sqlerrm;
  end;

  raise exception using message =
    E'GROUP FUN SMOKE TEST -- this error is deliberate: it rolled everything back, nothing was saved.\n'
    || (select count(*) from regexp_matches(v_log, E'\nPASS', 'g')) || ' passed, '
    || (select count(*) from regexp_matches(v_log, E'\nFAIL', 'g')) || ' failed'
    || case when v_step <> 'done' then ', and it stopped early' else '' end
    || E'\n' || v_log;
end;
$smoke$;
