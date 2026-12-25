-- High Society Events -- Discord relay smoke test that leaves nothing behind
--
-- Paste the whole file into the Supabase SQL editor and press Run.
--
-- It checks how messages are paced and sent again (20261225120100): the first
-- goes out at once, what follows waits for the sweep, what Discord refused is
-- sent again, and a team's own lines stay in that team's channel.
--
-- Nothing is sent: pg_net posts only what is committed, and the whole test is
-- one DO block that ALWAYS ends by raising an error, which rolls every change
-- back. So the editor will show this as an ERROR. That is the point: the error
-- text IS the report, one PASS/FAIL line per check. Look for any line starting
-- with FAIL, or a "STOPPED at" line if something broke part-way.
--
-- WHAT IT CANNOT COVER: pg_cron running the sweep, and two moves at once.

create function pg_temp.smoke_line(p_step text, p_ok boolean, p_detail text)
returns text language sql as $$
  select E'\n' || case when p_ok then 'PASS  ' else 'FAIL  ' end
         || p_step || coalesce(' -- ' || p_detail, '');
$$;

do $smoke$
declare
  v_log  text := '';
  v_step text := 'making a game with two channels';
  g uuid; red uuid;
  n int; r bigint; v_ids uuid[];
begin
  begin
    insert into games (name, mode, status, grid_size, max_active_tiles)
    values ('Discord smoke', 'bingo', 'active', 3, 1) returning id into g;
    insert into teams (game_id, name, slot) values (g, 'Red', 1) returning id into red;
    insert into discord_webhooks (game_id, label, url) values (g, 'general', 'http://smoke.invalid/general');
    insert into discord_webhooks (game_id, team_id, label, url) values (g, red, 'team', 'http://smoke.invalid/red');

    v_step := 'the schedule is there';
    v_log := v_log || pg_temp.smoke_line(v_step, relay_scheduled(), null);

    v_step := 'the first message goes out at once';
    insert into game_events (game_id, type, payload) values (g, 'host_announcement', '{"message":"one"}');
    n := relay_pending(g);
    v_log := v_log || pg_temp.smoke_line(v_step, n = 1, n || ' line(s)');

    v_step := 'the next ones, straight after, wait';
    insert into game_events (game_id, type, payload)
    select g, 'host_announcement', jsonb_build_object('message', 'more ' || i) from generate_series(1, 3) i;
    n := relay_pending(g);
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0, n || ' line(s)');

    v_step := 'a team channel does not wait for the shared one';
    insert into game_events (game_id, team_id, type, payload)
    values (g, red, 'evidence_submitted', '{"tile_name":"Smoke tile"}');
    n := relay_pending(g);
    select count(*) into n from discord_relay_log where game_id = g and team_id = red;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 1, n || ' message(s) to the team');

    v_step := 'then they go out together, in one message';
    update discord_relay_log set created_at = created_at - interval '5 seconds' where game_id = g;
    perform relay_sweep();
    select request_id, event_ids into r, v_ids from discord_relay_log
     where game_id = g and team_id is null order by request_id desc limit 1;
    v_log := v_log || pg_temp.smoke_line(v_step, cardinality(v_ids) = 3, cardinality(v_ids) || ' lines');

    v_step := 'refused by Discord, they are sent again';
    insert into net._http_response (id, status_code) values (r, 429);
    update discord_relay_log set created_at = created_at - interval '5 seconds' where game_id = g;
    perform relay_sweep();
    select count(*) into n from discord_relay_log
     where game_id = g and request_id > r and event_ids = v_ids;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 1, n || ' new message(s)');

    v_step := 'delivered, they are not';
    select max(request_id) into r from discord_relay_log where game_id = g;
    insert into net._http_response (id, status_code) values (r, 204);
    update discord_relay_log set created_at = created_at - interval '5 seconds' where game_id = g;
    perform relay_sweep();
    select count(*) into n from discord_relay_log where game_id = g and request_id > r;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0, n || ' new message(s)');

    v_step := 'a message stays under Discord''s 2000 characters';
    insert into game_events (game_id, type, payload)
    select g, 'host_announcement', jsonb_build_object('message', repeat('x', 280)) from generate_series(1, 12);
    perform relay_sweep();
    select cardinality(event_ids) into n from discord_relay_log where game_id = g order by request_id desc limit 1;
    v_log := v_log || pg_temp.smoke_line(v_step, n between 1 and 6, n || ' lines of 280');

    v_step := 'done';
  exception when others then
    v_log := v_log || E'\n\nSTOPPED at "' || v_step || '": ' || sqlerrm;
  end;

  raise exception using message =
    E'DISCORD SMOKE TEST -- this error is deliberate: it rolled everything back, nothing was saved.\n'
    || (select count(*) from regexp_matches(v_log, E'\nPASS', 'g')) || ' passed, '
    || (select count(*) from regexp_matches(v_log, E'\nFAIL', 'g')) || ' failed'
    || case when v_step <> 'done' then ', and it stopped early' else '' end
    || E'\n' || v_log;
end;
$smoke$;
