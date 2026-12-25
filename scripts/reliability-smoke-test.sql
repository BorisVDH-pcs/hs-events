-- High Society Events -- reliability smoke test that leaves nothing behind
--
-- Paste the whole file into the Supabase SQL editor and press Run.
--
-- Same idea as scripts/bingo-smoke-test.sql: throwaway accounts and events that
-- exist only inside this run, the same functions the site calls, and one DO
-- block that ALWAYS ends by raising an error, which rolls every change back.
--
-- So the editor shows this as an ERROR. The error text IS the report: one
-- PASS/FAIL line per check. Look for FAIL, or a "STOPPED at" line if something
-- broke part-way.
--
-- What it covers:
--   * events start and finish by the clock, with no page open, once each, and
--     one broken event does not hold up the rest (20261225130000)
--   * a screenshot sent again counts once, in every place one can be handed in,
--     and one whose file never arrived is refused (20261225130100)
--   * the same picture handed in twice is marked for the organiser, and only
--     the organiser
--   * names a new account may take; who can read and write the player list; a
--     password reset ends the player's sessions; no Discord message can ping
--     (20261225130200)

create function pg_temp.smoke_as(p_id uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
                     coalesce(json_build_object('sub', p_id, 'role', 'authenticated')::text, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(p_id::text, ''), true);
end;
$$;

create function pg_temp.smoke_line(p_step text, p_ok boolean, p_detail text)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS  ' else 'FAIL  ' end
         || p_step || coalesce(' -- ' || p_detail, '');
$$;

-- Runs p_sql and expects it to fail with a message like p_like.
create function pg_temp.smoke_refused(p_step text, p_sql text, p_like text)
returns text language plpgsql as $$
begin
  execute p_sql;
  return pg_temp.smoke_line(p_step, false, 'it was allowed');
exception when others then
  return pg_temp.smoke_line(p_step, sqlerrm ilike p_like, sqlerrm);
end;
$$;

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


do $smoke$
declare
  v_log    text := '';
  v_step   text := 'creating the throwaway accounts';
  v_admin  uuid := gen_random_uuid();
  v_red    uuid := gen_random_uuid();
  v_blue   uuid := gen_random_uuid();
  g1 uuid; g2 uuid; ch uuid; ch2 uuid; sn uuid; bt uuid;
  red uuid; blue uuid;
  c uuid; e uuid;
  t uuid;
  p text; p2 text;
  g games%rowtype;
  res jsonb; res2 jsonb;
  id1 uuid; id2 uuid;
  n int; n2 int;
  s text;
begin
  begin  -- everything; a surprise is caught below so the report survives

    insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
           u.email, '', '{}'::jsonb, jsonb_build_object('display_name', u.name), now(), now()
      from (values
              (v_admin, 'smoke-rl-admin@players.hs-battleships.invalid', 'Smoke Organiser'),
              (v_red,   'smoke-rl-red@players.hs-battleships.invalid',   'Smoke Red'),
              (v_blue,  'smoke-rl-blue@players.hs-battleships.invalid',  'Smoke Blue')
           ) as u(id, email, name);
    update profiles set is_admin = true where id = v_admin;

    -- ========================================================
    -- A screenshot counts once
    -- ========================================================
    v_step := 'a bingo to hand things in to';
    perform pg_temp.smoke_as(v_admin);
    g1 := admin_new_game('Smoke reliability', 'bingo', array['Red', 'Blue'], 3::smallint, now() + interval '1 day');
    select id into red  from teams where game_id = g1 and slot = 1;
    select id into blue from teams where game_id = g1 and slot = 2;
    for r in 1 .. 3 loop
      for k in 1 .. 3 loop
        t := admin_set_tile(g1, r::smallint, k::smallint,
               jsonb_build_object('name', 'Smoke ' || r || ',' || k, 'rule', 'points', 'amount', 2));
      end loop;
    end loop;
    perform admin_set_member(red, v_red, 'captain');
    perform admin_set_member(blue, v_blue, 'captain');
    perform start_game(g1);

    perform pg_temp.smoke_as(v_red);
    c := bingo_open_tile(t);
    p := g1 || '/' || red || '/' || c || '/one.png';
    v_log := v_log || pg_temp.smoke_refused('a screenshot whose file never arrived is refused',
      format('select add_evidence(%L, %L, null, null, null)', c, p), '%did not arrive%');

    v_step := 'sent again, it answers the same and counts once';
    perform pg_temp.smoke_file(p);
    res  := add_evidence(c, p, 'https://evil.example/x.png', null, null);
    res2 := add_evidence(c, p, null, null, null);
    select count(*) into n from tile_evidence where claim_id = c;
    select count(*) into n2 from game_events where game_id = g1 and type = 'evidence_submitted';
    v_log := v_log || pg_temp.smoke_line(v_step,
      n = 1 and n2 = 1 and res ->> 'evidence_id' = res2 ->> 'evidence_id'
      and (res2 ->> 'evidence_count')::int = 1 and (res2 ->> 'repeated')::boolean,
      n || ' screenshot(s), ' || n2 || ' line(s) in the feed');

    v_step := 'a link that is not imgbb''s is dropped';
    select public_url into s from tile_evidence where claim_id = c;
    v_log := v_log || pg_temp.smoke_line(v_step, s is null, coalesce(s, 'no link'));

    v_step := 'an imgbb link is kept, and the last one sent again still says completed';
    p2 := pg_temp.smoke_file(g1 || '/' || red || '/' || c || '/two.png');
    res  := add_evidence(c, p2, 'https://i.ibb.co/AbC123/two.webp', null, null);
    res2 := add_evidence(c, p2, 'https://i.ibb.co/AbC123/two.webp', null, null);
    select count(*) into n from tile_evidence where claim_id = c;
    select public_url into s from tile_evidence where storage_path = p2;
    v_log := v_log || pg_temp.smoke_line(v_step,
      (res ->> 'completed')::boolean and (res2 ->> 'completed')::boolean and n = 2
      and s = 'https://i.ibb.co/AbC123/two.webp', n || ' screenshots, ' || coalesce(s, 'no link'));

    perform pg_temp.smoke_as(v_blue);
    v_log := v_log || pg_temp.smoke_refused('another team cannot use a repeat to read Red''s tile',
      format('select add_evidence(%L, %L, null, null, null)', c, p), '%other team%');

    -- ---- identical pictures -------------------------------------------------
    v_step := 'the same picture twice is marked, another is not';
    update storage.objects set metadata = '{"eTag": "\"aaa\"", "size": 10}' where name in (p, p2);
    perform pg_temp.smoke_as(v_blue);
    c := bingo_open_tile(t);
    p := pg_temp.smoke_file(g1 || '/' || blue || '/' || c || '/three.png');
    update storage.objects set metadata = '{"eTag": "\"bbb\"", "size": 10}' where name = p;
    perform add_evidence(c, p, null, null, null);
    perform pg_temp.smoke_as(v_admin);
    select count(*), count(distinct picture) into n, n2 from admin_same_pictures(g1);
    v_log := v_log || pg_temp.smoke_line(v_step, n = 2 and n2 = 1, n || ' marked, ' || n2 || ' picture');
    perform pg_temp.smoke_as(v_red);
    v_log := v_log || pg_temp.smoke_refused('a player cannot ask which pictures are the same',
      format('select admin_same_pictures(%L)', g1), '%Not your game%');

    -- ---- the other places a screenshot goes ---------------------------------
    v_step := 'a pet jar picture: refused without its file, counted once with it';
    perform pg_temp.smoke_as(v_admin);
    bt := admin_new_game('Smoke ships', 'battleships', array['North', 'South'], 10::smallint, null);
    select id into red from teams where game_id = bt and slot = 1;
    perform admin_set_member(red, v_red, 'captain');
    perform pg_temp.smoke_as(v_red);
    p := bt || '/' || red || '/pet.png';
    v_log := v_log || pg_temp.smoke_refused('a pet jar picture that never arrived is refused',
      format('select submit_pet_jar(%L, %L)', bt, p), '%did not arrive%');
    insert into storage.objects (bucket_id, name) values ('pet-jar', p);
    res  := submit_pet_jar(bt, p);
    res2 := submit_pet_jar(bt, p);
    v_log := v_log || pg_temp.smoke_line(v_step,
      (res ->> 'pet_jar_count')::int = 1 and (res2 ->> 'pet_jar_count')::int = 1,
      'counter ' || (res2 ->> 'pet_jar_count'));

    v_step := 'a pet traded in Snakes gives one rollback, sent once or twice';
    perform pg_temp.smoke_as(v_admin);
    sn := admin_new_game('Smoke snakes', 'snakes', array['Up', 'Down'], 10::smallint, null);
    select id into red from teams where game_id = sn and slot = 1;
    perform admin_set_member(red, v_red, 'captain');
    -- One tile by hand: a whole board of a hundred is snakes-smoke-test's job.
    insert into tiles (game_id, "row", col, name) values (sn, 1, 5, 'Smoke pet tile') returning id into t;
    update games set status = 'active' where id = sn;
    update teams set board_tile = 5 where id = red;
    insert into tile_claims (tile_id, team_id, claimed_by) values (t, red, v_red) returning id into c;
    perform pg_temp.smoke_as(v_red);
    p := pg_temp.smoke_file(sn || '/' || red || '/' || c || '/pet.png');
    select rollbacks_available into n from teams where id = red;
    perform snakes_trade_pet(c, p);
    res := snakes_trade_pet(c, p);
    v_log := v_log || pg_temp.smoke_line(v_step, (res ->> 'rollbacks_available')::int = n + 1,
      n || ' -> ' || (res ->> 'rollbacks_available'));

    v_step := 'a buy-in sent again keeps one picture and takes the new amount';
    perform pg_temp.smoke_as(v_admin);
    insert into game_buyins (game_id, amount, pay_to) values (g1, 100, 'Smoke Organiser');
    perform pg_temp.smoke_as(v_red);
    p := pg_temp.smoke_file('buyin/' || g1 || '/' || v_red || '/pay.png');
    id1 := buyin_send(g1, 100, 'trade', p);
    id2 := buyin_send(g1, 90, 'trade', p);
    select count(*) into n from buyin_shots where payment_id = id1;
    select claimed into n2 from buyin_payments where id = id1;
    v_log := v_log || pg_temp.smoke_line(v_step, id1 = id2 and n = 1 and n2 = 90,
      n || ' picture, amount ' || n2);

    -- ========================================================
    -- The clock
    -- ========================================================
    v_step := 'nothing is due: the clock does nothing';
    perform pg_temp.smoke_as(v_admin);
    ch  := admin_new_challenge('Smoke on time', now() + interval '1 hour', now() + interval '2 hours',
                               p_declared_label => 'Loot value', p_declared_unit => 'gp');
    ch2 := admin_new_challenge('Smoke measured', now() + interval '1 hour', now() + interval '2 hours',
                               p_wom_metric => 'vorkath');
    perform pg_temp.smoke_as(v_red);
    perform challenge_join(ch2, 'Smoke Red');
    perform challenge_join(ch, 'Smoke Red');
    perform pg_temp.smoke_as(null);
    perform event_clock();
    select count(*) into n from games where id in (ch, ch2) and status = 'setup';
    v_log := v_log || pg_temp.smoke_line(v_step, n = 2
      and (select status from games where id = g1) = 'active', n || ' still waiting to start');

    v_step := 'past its start, a challenge starts with nobody signed in';
    update games set starts_at = now() - interval '1 minute' where id in (ch, ch2);
    perform event_clock();
    perform event_clock();
    select count(*) into n from games where id in (ch, ch2) and status = 'active';
    select count(*) into n2 from game_events where game_id in (ch, ch2) and type = 'game_started';
    v_log := v_log || pg_temp.smoke_line(v_step, n = 2 and n2 = 2, n || ' started, ' || n2 || ' announcements');

    v_step := '...and asks Wise Old Man for its competition once';
    select count(*) into n from challenge_fetch_log where game_id = ch2 and purpose = 'create';
    v_log := v_log || pg_temp.smoke_line(v_step, n = 1, n || ' request');

    v_step := 'while it runs, its figures are asked for, but not every minute';
    insert into challenge_wom (game_id, competition_id, verification_code) values (ch2, 1, 'x');
    perform event_clock();
    perform event_clock();
    select count(*) into n from challenge_fetch_log where game_id = ch2 and purpose = 'fetch';
    v_log := v_log || pg_temp.smoke_line(v_step, n = 1, n || ' request');

    v_log := v_log || pg_temp.smoke_refused('a challenge picture that never arrived is refused',
      format('select set_config(''request.jwt.claim.sub'', %L, true), challenge_add_shot(%L, ''start'', %L)', v_red, ch,
             'challenge/' || ch || '/' || (select id from challenge_entries where game_id = ch) || '/a.png'),
      '%did not arrive%');
    v_step := '...and one sent again is one picture';
    perform pg_temp.smoke_as(v_red);
    select id into e from challenge_entries where game_id = ch and profile_id = v_red;
    p := pg_temp.smoke_file('challenge/' || ch || '/' || e || '/a.png');
    id1 := challenge_add_shot(ch, 'start', p);
    id2 := challenge_add_shot(ch, 'start', p);
    select count(*) into n from challenge_evidence where entry_id = e;
    v_log := v_log || pg_temp.smoke_line(v_step, id1 = id2 and n = 1, n || ' picture');

    -- A challenge the clock cannot finish must not stop the bingo behind it.
    v_step := 'past the end, bingo and challenge finish, whatever else goes wrong';
    perform pg_temp.smoke_as(null);
    update games set ends_at = now() - interval '3 minutes' where id = ch2;  -- no figures yet: it waits
    -- A loot event: its players have a quarter of an hour to hand in.
    update games set ends_at = now() - interval '16 minutes' where id = ch;
    update games set ends_at = now() - interval '1 minute'  where id = g1;
    create function pg_temp.smoke_break() returns trigger language plpgsql as
      $f$ begin raise exception 'broken on purpose'; end $f$;
    create trigger smoke_break before insert on challenge_fetch_log
      for each row execute function pg_temp.smoke_break();
    update challenge_fetch_log set created_at = now() - interval '20 minutes' where game_id = ch2;
    perform event_clock();
    drop trigger smoke_break on challenge_fetch_log;
    select count(*) into n from games where id in (ch, g1) and status = 'finished' and ended_reason = 'time_up';
    select * into g from games where id = g1;
    v_log := v_log || pg_temp.smoke_line(v_step,
      n = 2 and g.ended_at = g.ends_at and (select status from games where id = ch2) = 'active',
      n || ' finished, bingo at its end time: ' || (g.ended_at = g.ends_at));

    v_step := 'the clock is not for players';
    begin
      execute 'set local role authenticated';
      perform event_clock();
      execute 'reset role';
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was allowed');
    exception when insufficient_privilege then
      v_log := v_log || pg_temp.smoke_line(v_step, true, sqlerrm);
    end;

    -- ========================================================
    -- Names, the player list, resets, Discord
    -- ========================================================
    for s, p in select * from (values
        ('@everyone',            '%2 to 32 letters%'),
        ('see https://a.example','%2 to 32 letters%'),
        ('x',                    '%2 to 32 letters%'),
        ('smoke  RED',           '%taken%')) as v(a, b)
    loop
      v_log := v_log || pg_temp.smoke_refused('a new account cannot be called "' || s || '"',
        format('insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), %L, %L)',
               md5(s) || '@example.invalid', jsonb_build_object('display_name', s)), p);
    end loop;

    v_step := 'signed out, the player list is closed; signed in, it is read only';
    begin
      execute 'set local role anon';
      perform 1 from profiles;
      execute 'reset role';
      s := 'anon reads';
    exception when insufficient_privilege then s := 'anon refused'; end;
    begin
      perform pg_temp.smoke_as(v_red);
      execute 'set local role authenticated';
      select count(*) into n from profiles where id in (v_admin, v_red, v_blue);
      execute 'reset role';
    end;
    begin
      execute 'set local role authenticated';
      update profiles set display_name = 'Smoke Blue' where id = v_red;
      execute 'reset role';
      s := s || ', renamed';
    exception when insufficient_privilege then s := s || ', rename refused'; end;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 3 and s = 'anon refused, rename refused',
      s || ', ' || n || ' names read signed in');

    v_step := 'a password reset ends that player''s sessions and nobody else''s';
    insert into auth.sessions (id, user_id, created_at, updated_at)
    values (gen_random_uuid(), v_red, now(), now()), (gen_random_uuid(), v_red, now(), now()),
           (gen_random_uuid(), v_blue, now(), now());
    perform pg_temp.smoke_as(v_admin);
    perform admin_reset_password(v_red, 'smoke-smoke-smoke');
    select count(*) filter (where user_id = v_red), count(*) filter (where user_id = v_blue)
      into n, n2 from auth.sessions where user_id in (v_red, v_blue);
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0 and n2 = 1, 'Red ' || n || ', Blue ' || n2);

    v_step := 'every message to Discord says nothing in it is a mention';
    delete from net.http_request_queue;
    perform admin_set_webhook(g1, null, 'https://discord.invalid/smoke');
    perform relay_flush(g1, null, 'https://discord.invalid/smoke', 20, false);
    select count(*), count(*) filter (where convert_from(body, 'utf8')::jsonb -> 'allowed_mentions' = '{"parse": []}')
      into n, n2 from net.http_request_queue where url = 'https://discord.invalid/smoke';
    v_log := v_log || pg_temp.smoke_line(v_step, n >= 2 and n = n2, n2 || ' of ' || n);

    v_step := 'done';
  exception when others then
    v_log := v_log || E'\n\nSTOPPED at "' || v_step || '": ' || sqlerrm;
  end;

  raise exception using message =
    E'RELIABILITY SMOKE TEST -- this error is deliberate: it rolled everything back, nothing was saved.\n'
    || (select count(*) from regexp_matches(v_log, E'\nPASS', 'g')) || ' passed, '
    || (select count(*) from regexp_matches(v_log, E'\nFAIL', 'g')) || ' failed'
    || case when v_step <> 'done' then ', and it stopped early' else '' end
    || E'\n' || v_log;
end;
$smoke$;
