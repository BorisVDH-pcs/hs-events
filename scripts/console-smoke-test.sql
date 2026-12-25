-- High Society Events -- console and notifications smoke test that leaves nothing behind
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
--   * a page that asks "what changed" gets nothing, one tile, or everything,
--     and never what it may not see (20261225140000)
--   * "Checked" marks, which files may be cleared and by whom, and the list of
--     errors players ran into (20261225140100)
--   * notifications: who is told, when, and that nobody else can read or set
--     what the sending needs (20261225140200)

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
  g1 uuid; g2 uuid; g3 uuid;
  red uuid; blue uuid;
  c uuid; t uuid;
  p text;
  full_b jsonb; res jsonb; res2 jsonb; hv jsonb;
  n int; n2 int; n3 int;
  s text;
  k1 constant text := 'https://fcm.googleapis.com/smoke/red';
  k2 constant text := 'https://web.push.apple.com/smoke-blue';
  key constant text := repeat('A', 87);
begin
  begin  -- everything; a surprise is caught below so the report survives

    insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
           u.email, '', '{}'::jsonb, jsonb_build_object('display_name', u.name), now(), now()
      from (values
              (v_admin, 'smoke-co-admin@players.hs-battleships.invalid', 'Smoke Organiser'),
              (v_red,   'smoke-co-red@players.hs-battleships.invalid',   'Smoke Red'),
              (v_blue,  'smoke-co-blue@players.hs-battleships.invalid',  'Smoke Blue')
           ) as u(id, email, name);
    update profiles set is_admin = true where id = v_admin;

    -- ========================================================
    -- Only what changed
    -- ========================================================
    v_step := 'a bingo to look at';
    perform pg_temp.smoke_as(v_admin);
    g1 := admin_new_game('Smoke console', 'bingo', array['Red', 'Blue'], 3::smallint, now() + interval '1 day');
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
    v_step := 'the first time, everything: the same board as board_for_me';
    execute 'set local role authenticated';
    full_b := board_for_me(g1);
    res := board_if_new(g1);
    execute 'reset role';
    hv := res -> 'have';
    v_log := v_log || pg_temp.smoke_line(v_step,
      res -> 'parts' = full_b - 'tiles' and jsonb_array_length(res -> 'tiles') = 9
      and (select count(*) from jsonb_array_elements(res -> 'tiles') x where full_b -> 'tiles' @> jsonb_build_array(x)) = 9,
      jsonb_array_length(res -> 'tiles') || ' tiles');

    v_step := 'asked again, nothing at all';
    execute 'set local role authenticated';
    res := board_if_new(g1, hv);
    execute 'reset role';
    v_log := v_log || pg_temp.smoke_line(v_step, res = '{"have": {}, "parts": {}}'::jsonb, left(res::text, 80));

    v_step := 'after one screenshot, only that tile, and not the card or the teams';
    c := bingo_open_tile(t);
    p := pg_temp.smoke_file(g1 || '/' || red || '/' || c || '/one.png');
    perform add_evidence(c, p, null, null, null);
    execute 'set local role authenticated';
    res := board_if_new(g1, hv);
    execute 'reset role';
    select count(*) into n from jsonb_array_elements(res -> 'tiles') x where x <> 'null'::jsonb;
    v_log := v_log || pg_temp.smoke_line(v_step,
      n = 1 and jsonb_array_length(res -> 'tiles') = 9 and res -> 'parts' ? 'events'
      and not res -> 'parts' ? 'game' and not res -> 'parts' ? 'teams',
      n || ' tile(s), parts ' || (select string_agg(k, ', ') from jsonb_object_keys(res -> 'parts') k));

    v_step := 'an organiser''s edit, which writes no line in the feed, is noticed';
    hv := hv || (res -> 'have');
    update tiles set name = 'Smoke renamed' where id = t;
    execute 'set local role authenticated';
    res := board_if_new(g1, hv);
    execute 'reset role';
    v_log := v_log || pg_temp.smoke_line(v_step,
      (select count(*) from jsonb_array_elements(res -> 'tiles') x where x ->> 'name' = 'Smoke renamed') = 1, null);

    v_log := v_log || pg_temp.smoke_refused('a player cannot ask for another team''s board',
      format('select board_if_new(%L, ''{}'', %L)', g1, blue), '%organiser%');

    -- ========================================================
    -- Checked
    -- ========================================================
    v_log := v_log || pg_temp.smoke_refused('a player cannot see the marks',
      format('select * from admin_evidence_checks(%L)', g1), '%not your game%');
    v_log := v_log || pg_temp.smoke_refused('a player cannot set one',
      format('select admin_check_evidence(%L, array[''x''], true)', g1), '%not your game%');
    perform pg_temp.smoke_as(v_admin);
    select id::text into s from tile_evidence where claim_id = c;
    n  := admin_check_evidence(g1, array[s, 'made-up'], true);
    n2 := admin_check_evidence(g1, array[s], true);
    select count(*) into n3 from admin_evidence_checks(g1) x where x.row_id = s and x.checked_by_name = 'Smoke Organiser';
    v_log := v_log || pg_temp.smoke_line('a mark is set once, with a name, and only on real evidence',
      n = 1 and n2 = 0 and n3 = 1, n || ', ' || n2 || ', ' || n3);
    n := admin_check_evidence(g1, array[s], false);
    select count(*) into n2 from admin_evidence_checks(g1);
    v_log := v_log || pg_temp.smoke_line('and comes off again', n = 1 and n2 = 0, null);

    -- ========================================================
    -- Storage
    -- ========================================================
    v_step := 'whose file is whose';
    v_log := v_log || pg_temp.smoke_line(v_step,
      file_game(p) = g1 and file_game('challenge/' || g1 || '/x/y.png') = g1
      and file_game('buyin/' || g1 || '/x/y.png') = g1 and file_game('loose.png') is null, null);

    v_step := 'an event that is running cannot be cleared, not even by an admin';
    v_log := v_log || pg_temp.smoke_refused(v_step, format('select * from admin_old_files(%L)', g1), '%not over yet%');
    v_log := v_log || pg_temp.smoke_line('and the storage rule agrees', not file_is_old('evidence', p), null);

    g2 := gen_random_uuid();   -- an event that was deleted
    perform pg_temp.smoke_file(g2 || '/team/claim/old.png');
    update storage.objects set metadata = '{"size": 1000}' where name like g2 || '/%' or name = p;
    select files, bytes into n, n2 from admin_storage_usage() where game_id = g1;
    v_log := v_log || pg_temp.smoke_line('the meter counts files and bytes per event', n = 1 and n2 = 1000, n || ' files, ' || n2 || ' bytes');
    select count(*) into n from admin_old_files(null, 500) x where x.path like g2 || '/%';
    select count(*) into n2 from admin_old_files(null, 500) x where x.path = p;
    v_log := v_log || pg_temp.smoke_line('files of deleted events can be cleared, and only those', n = 1 and n2 = 0, null);
    update games set status = 'finished', ended_at = now() where id = g1;
    select count(*) into n from admin_old_files(g1);
    v_log := v_log || pg_temp.smoke_line('once it is over, its files can be cleared', n = 1 and file_is_old('evidence', p), null);

    perform pg_temp.smoke_as(v_red);
    v_log := v_log || pg_temp.smoke_refused('a player cannot see the storage', 'select * from admin_storage_usage()', '%admins only%');
    v_log := v_log || pg_temp.smoke_refused('nor list files to clear', format('select * from admin_old_files(%L)', g1), '%admins only%');
    select count(*) into n from pg_policies where schemaname = 'storage' and tablename = 'objects' and cmd = 'DELETE';
    v_log := v_log || pg_temp.smoke_line('there is one rule for deleting files, and it asks for an admin',
      n = 1 and exists (select 1 from pg_policies where policyname = 'old_files_delete' and qual like '%is_admin()%file_is_old%'), n || ' rule(s)');

    -- ========================================================
    -- Errors
    -- ========================================================
    delete from client_errors;
    for i in 1 .. 40 loop perform report_error('Smoke broke', 'board', 'at smoke.js:1', 'v1', 'Smoke/1'); end loop;
    perform pg_temp.smoke_as(v_blue);
    perform report_error('Smoke broke', 'board', null, 'v2', null);
    perform report_error('', 'board');
    perform pg_temp.smoke_as(null);
    perform report_error('From nobody', 'board');
    v_log := v_log || pg_temp.smoke_refused('a player cannot read the errors', 'select * from admin_client_errors()', '%admins only%');
    perform pg_temp.smoke_as(v_admin);
    select count(*), max(times), max(people) into n, n2, n3 from admin_client_errors();
    v_log := v_log || pg_temp.smoke_line('the same error is one line, thirty an hour per player, nothing from strangers',
      n = 1 and n2 = 31 and n3 = 2, n || ' line(s), ' || n2 || ' times, ' || n3 || ' people');
    perform admin_clear_client_errors();
    select count(*) into n from admin_client_errors();
    v_log := v_log || pg_temp.smoke_line('the list can be cleared', n = 0, null);

    -- ========================================================
    -- Notifications
    -- ========================================================
    delete from push_outbox; delete from push_setup; delete from push_devices;
    perform pg_temp.smoke_as(v_red);
    v_log := v_log || pg_temp.smoke_refused('only a real push service is written to',
      format('select push_subscribe(''https://evil.example/x'', %L, %L)', key, repeat('a', 22)), '%not supported%');
    v_log := v_log || pg_temp.smoke_refused('nor an address that only looks like one',
      format('select push_subscribe(''https://evil.example/fcm.googleapis.com/'', %L, %L)', key, repeat('a', 22)), '%not supported%');
    v_log := v_log || pg_temp.smoke_refused('no test before it is on', 'select push_test()', '%on first%');
    perform push_subscribe(k1, key, repeat('a', 22));
    perform push_subscribe(k1, key, repeat('b', 22));
    select count(*) into n from push_devices where profile_id = v_red;
    v_log := v_log || pg_temp.smoke_line('signing a device up twice keeps one', n = 1, n::text);

    -- Blue plays a different event.
    perform pg_temp.smoke_as(v_blue);
    perform push_subscribe(k2, key, repeat('a', 22));
    perform pg_temp.smoke_as(v_admin);
    g3 := admin_new_game('Smoke other', 'bingo', array['A', 'B'], 3::smallint, now() + interval '1 day');
    perform admin_set_member((select id from teams where game_id = g3 and slot = 1), v_red, 'captain');
    insert into game_events (game_id, type, payload) values (g3, 'host_announcement', '{"message": "Pizza at nine"}');
    insert into game_events (game_id, type, payload)
    values (g3, 'reminder', jsonb_build_object('kind', 'end', 'at', now() + interval '10 minutes', 'game_name', 'Smoke other')),
           (g3, 'team_renamed', '{}');
    select count(*), string_agg(body, ' / ' order by id) into n, s from push_outbox where game_id = g3;
    v_log := v_log || pg_temp.smoke_line('an announcement and "time is almost up" go out, a renamed team does not',
      n = 2 and s = 'Pizza at nine / Time is almost up: ends in 10 minutes.', s);

    v_step := 'only the players of that event are told';
    perform push_keys('pub', '{}', 'https://project.invalid/functions/v1/push/send');
    select count(*), sum(jsonb_array_length(devices)),
           count(*) filter (where devices -> 0 ->> 'endpoint' = k1) into n, n2, n3 from push_take();
    v_log := v_log || pg_temp.smoke_line(v_step, n = 2 and n2 = 2 and n3 = 2, n || ' messages, ' || n2 || ' devices');
    select count(*) into n from push_take();
    v_log := v_log || pg_temp.smoke_line('and each once', n = 0, null);

    v_step := 'an event nobody has it on for keeps nothing';
    delete from push_devices where profile_id = v_red;
    insert into game_events (game_id, type, payload) values (g3, 'host_announcement', '{"message": "Again"}');
    select count(*) into n from push_outbox where body = 'Again';
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0, null);

    v_step := 'the function is woken, and not while nothing waits';
    perform pg_temp.smoke_as(v_blue);
    delete from net.http_request_queue;
    update push_outbox set done_at = now();
    perform push_wake();
    select count(*) into n from net.http_request_queue;
    perform push_test();
    select count(*) into n2 from net.http_request_queue where url = 'https://project.invalid/functions/v1/push/send';
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0 and n2 = 1, n || ', then ' || n2);

    v_step := 'a phone that changes hands tells the new player''s news only';
    perform pg_temp.smoke_as(v_red);
    perform push_subscribe(k2, key, repeat('a', 22));
    select count(*) filter (where profile_id = v_red), count(*) filter (where profile_id = v_blue)
      into n, n2 from push_devices;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 1 and n2 = 0, null);

    select count(*) into n from pg_proc f where f.pronamespace = 'public'::regnamespace
       and f.proname in ('push_keys', 'push_take', 'push_done', 'push_send', 'push_people', 'push_wake')
       and (has_function_privilege('authenticated', f.oid, 'execute') or has_function_privilege('anon', f.oid, 'execute'));
    v_log := v_log || pg_temp.smoke_line('players can reach none of the sending, nor the key',
      n = 0 and not has_table_privilege('authenticated', 'push_setup', 'select'), n || ' reachable');

    v_step := 'done';
  exception when others then
    v_log := v_log || E'\n\nSTOPPED at "' || v_step || '": ' || sqlerrm;
  end;

  raise exception using message =
    E'CONSOLE SMOKE TEST -- this error is deliberate: it rolled everything back, nothing was saved.\n'
    || (select count(*) from regexp_matches(v_log, E'\nPASS', 'g')) || ' passed, '
    || (select count(*) from regexp_matches(v_log, E'\nFAIL', 'g')) || ' failed'
    || case when v_step <> 'done' then ', and it stopped early' else '' end
    || E'\n' || v_log;
end;
$smoke$;
