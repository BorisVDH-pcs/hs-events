-- High Society Events -- challenge smoke test that leaves nothing behind
--
-- Paste the whole file into the Supabase SQL editor and press Run, or let CI
-- run it (scripts/run-smoke-tests.sh, from .github/workflows/db-test.yml).
--
-- It runs three short events through the same functions the site calls, as
-- throwaway accounts that exist only inside this run:
--
--   Smoke Organiser (admin)        Smoke Moderator (runs challenges only)
--   Smoke Bingo Mod (bingo only)   Smoke Ann, Smoke Ben, Smoke Cat (players)
--   Smoke Outsider (no RuneScape name)
--
--   Loot      solo; Wise Old Man counts Vorkath, the players' loot ranks.
--             Started and ended with the buttons.
--   Zulrah    North v South, ranked on Wise Old Man. Started and ended by the
--             clock, the way a scheduled event runs.
--   Empty     due before anybody joined: the clock opens it anyway, asks Wise
--             Old Man for a competition once somebody does, and never twice.
--
-- NOTHING REACHES WISE OLD MAN. Every request to WOM goes through pg_net,
-- which only queues it: the queue is a table, and a request is sent once the
-- transaction that queued it commits. Nothing here commits. WOM's replies are
-- written into net._http_response by hand, in the shapes WOM answers with,
-- and read back through the real challenge_reconcile.
--
-- Nothing is kept either: the whole test is one DO block that ALWAYS ends by
-- raising an error, which rolls every change back -- the accounts, the events,
-- the entries, the queued requests and the replies. No Discord message is sent
-- and no realtime update reaches an open page, for the same reason.
--
-- So the editor will show this as an ERROR. That is the point: the error text
-- IS the report, one PASS/FAIL line per check. Look for any line starting with
-- FAIL, or a "STOPPED at" line if something broke part-way.
--
-- What it covers, in order:
--   1. who may create an event, and every check admin_new_challenge makes;
--   2. signing up: the RuneScape name, leaving, and that who has signed up
--      stays the organiser's business until the start;
--   3. starting: who may, and the Wise Old Man competition it asks for;
--      WOM's reply; the verification code staying secret;
--   4. a latecomer, and a corrected name, reaching the competition;
--   5. the loot figure and the screenshots behind it, including the folder
--      in the evidence bucket; the organiser's corrections and checks;
--   6. reading the standings back from WOM; the ranking; ending;
--   7. the clock: a team event that starts and ends itself, on standings it
--      fetches first, summed per team over two things counted;
--   7b. the finish: figures read after the end, WOM silent, the hand-in time,
--      nobody scoring, a correction moving the winner;
--   8. an event that opens empty, and the repair when WOM never answers;
--      deleting it, which only an admin may do;
--   8b. deleting an event deleting its competition on WOM: the request, WOM
--      refusing, trying again, WOM confirming, no answer, setting it aside;
--   9. players reading the challenge tables directly.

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

create function pg_temp.smoke_signed_out() returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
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

-- What a query returns when run as `p_role` (anon or authenticated), as the
-- player smoke_as named last. A table with no grant at all says so.
create function pg_temp.peek(p_role text, p_sql text) returns text
language plpgsql as $$
declare v bigint;
begin
  execute 'set local role ' || p_role;
  execute p_sql into v;
  execute 'reset role';
  return v || ' rows';
exception when insufficient_privilege then
  return 'no access';
end;
$$;

-- The newest request an event logged for a purpose, and how many it logged.
create function pg_temp.req(p_game uuid, p_purpose text) returns bigint
language sql as $$
  select max(request_id) from challenge_fetch_log where game_id = p_game and purpose = p_purpose;
$$;

create function pg_temp.reqs(p_game uuid, p_purpose text) returns int
language sql as $$
  select count(*)::int from challenge_fetch_log where game_id = p_game and purpose = p_purpose;
$$;

-- A queued request as pg_net holds it, waiting for a commit that never comes.
create function pg_temp.queued(p_req bigint) returns jsonb
language sql as $$
  select jsonb_build_object('method', method::text, 'url', url,
                            'body', case when body is null then null
                                         else convert_from(body, 'UTF8')::jsonb end)
    from net.http_request_queue where id = p_req;
$$;

-- WOM's answer to a request, as pg_net would have written it.
create function pg_temp.wom_reply(p_req bigint, p_status int, p_body text) returns void
language sql as $$
  insert into net._http_response (id, status_code, content_type, content)
  values (p_req, p_status, 'application/json', p_body);
$$;

-- One participant in a GET /competitions/:id reply. `p_found` false is a name
-- WOM has never managed to look up.
create function pg_temp.wom_part(p_name text, p_start bigint, p_end bigint,
                                 p_found boolean default true) returns jsonb
language sql as $$
  select jsonb_build_object(
    'player', jsonb_build_object('username', lower(p_name), 'displayName', p_name,
                                 'updatedAt', case when p_found then '2026-12-01T00:00:00.000Z' end,
                                 'status', 'active'),
    'progress', jsonb_build_object('start', p_start, 'end', p_end,
                                   'gained', greatest(p_end - p_start, 0)));
$$;

do $smoke$
declare
  v_log    text := '';
  v_step   text := 'creating the throwaway accounts';
  v_admin  uuid := gen_random_uuid();
  v_mod    uuid := gen_random_uuid();
  v_bmod   uuid := gen_random_uuid();
  v_ann    uuid := gen_random_uuid();
  v_ben    uuid := gen_random_uuid();
  v_cat    uuid := gen_random_uuid();
  v_out    uuid := gen_random_uuid();
  v_l uuid; v_h uuid; v_e uuid;            -- the Loot, Zulrah and Empty events
  v_f uuid; v_g uuid; v_t uuid;            -- the ones about the finish (7b)
  e_ann uuid; e_ben uuid; e_cat uuid;      -- their entries in Loot
  north uuid; south uuid;
  rq bigint; rq2 bigint;
  j jsonb; q jsonb;
  n int; n2 int; n3 int;
  s text; s2 text;
  b boolean;
  g games%rowtype;
  i int;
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
              (v_admin, 'smoke-ch-admin@players.hs-events.invalid',    'Smoke Organiser'),
              (v_mod,   'smoke-ch-mod@players.hs-events.invalid',      'Smoke Moderator'),
              (v_bmod,  'smoke-ch-bmod@players.hs-events.invalid',     'Smoke Bingo Mod'),
              (v_ann,   'smoke-ch-ann@players.hs-events.invalid',      'Smoke Ann'),
              (v_ben,   'smoke-ch-ben@players.hs-events.invalid',      'Smoke Ben'),
              (v_cat,   'smoke-ch-cat@players.hs-events.invalid',      'Smoke Cat'),
              (v_out,   'smoke-ch-outsider@players.hs-events.invalid', 'Smoke Outsider')
           ) as u(id, email, name);
    update profiles set is_admin = true where id = v_admin;
    -- Ann and Cat saved a RuneScape name at sign-up; Ben and the outsider did not.
    update profiles set rsn = 'Smoke Ann' where id = v_ann;
    update profiles set rsn = 'smoke cat' where id = v_cat;
    insert into moderator_modes (profile_id, mode)
    values (v_mod, 'challenge'), (v_bmod, 'bingo');

    select count(*) into n from profiles
     where id in (v_admin, v_mod, v_bmod, v_ann, v_ben, v_cat, v_out);
    v_log := v_log || pg_temp.smoke_line('seven throwaway profiles made', n = 7, n || ' profiles');

    -- ========================================================
    -- 1. Creating an event
    -- ========================================================
    perform pg_temp.smoke_as(v_ann);
    v_log := v_log || pg_temp.smoke_refused('a player cannot create an event',
      $q$select admin_new_challenge('Smoke', now() + interval '1 day', now() + interval '8 days',
                                    p_wom_metric => 'vorkath')$q$, '%not a mode you run%');
    perform pg_temp.smoke_as(v_bmod);
    v_log := v_log || pg_temp.smoke_refused('a bingo moderator cannot create one either',
      $q$select admin_new_challenge('Smoke', now() + interval '1 day', now() + interval '8 days',
                                    p_wom_metric => 'vorkath')$q$, '%not a mode you run%');
    perform pg_temp.smoke_as(v_mod);
    v_log := v_log || pg_temp.smoke_refused('...and a challenge moderator cannot create a bingo',
      $q$select admin_new_game('Smoke', 'bingo', array['A'], 5::smallint, null)$q$, '%not a mode you run%');
    v_log := v_log || pg_temp.smoke_refused('a challenge is not made through admin_new_game',
      $q$select admin_new_game('Smoke', 'challenge', array['A'], 5::smallint, null)$q$,
      '%created with admin_new_challenge%');

    -- Each of these is a good event with one thing wrong.
    v_log := v_log || pg_temp.smoke_refused('an event needs a name',
      $q$select admin_new_challenge(' ', now() + interval '1 day', now() + interval '8 days',
                                    p_wom_metric => 'vorkath')$q$, '%needs a name%');
    v_log := v_log || pg_temp.smoke_refused('an event needs an end time',
      $q$select admin_new_challenge('Smoke', now() + interval '1 day', null,
                                    p_wom_metric => 'vorkath')$q$, '%needs an end time%');
    v_log := v_log || pg_temp.smoke_refused('an end time in the past',
      $q$select admin_new_challenge('Smoke', now() - interval '2 days', now() - interval '1 day',
                                    p_wom_metric => 'vorkath')$q$, '%end time is in the past%');
    v_log := v_log || pg_temp.smoke_refused('an end before the start',
      $q$select admin_new_challenge('Smoke', now() + interval '8 days', now() + interval '1 day',
                                    p_wom_metric => 'vorkath')$q$, '%after the start time%');
    v_log := v_log || pg_temp.smoke_refused('an event with nothing to score',
      $q$select admin_new_challenge('Smoke', now() + interval '1 day', now() + interval '8 days')$q$,
      '%needs something to score%');
    v_log := v_log || pg_temp.smoke_refused('two figures and no word on which one ranks',
      $q$select admin_new_challenge('Smoke', now() + interval '1 day', now() + interval '8 days',
                                    p_wom_metric => 'vorkath', p_declared_label => 'Loot value',
                                    p_declared_unit => 'gp')$q$, '%which one ranks%');
    v_log := v_log || pg_temp.smoke_refused('a solo event with teams',
      $q$select admin_new_challenge('Smoke', now() + interval '1 day', now() + interval '8 days',
                                    p_wom_metric => 'vorkath', p_teams => array['North'])$q$,
      '%takes no teams%');
    v_log := v_log || pg_temp.smoke_refused('a team event with no teams',
      $q$select admin_new_challenge('Smoke', now() + interval '1 day', now() + interval '8 days',
                                    p_solo => false, p_wom_metric => 'vorkath')$q$, '%at least one team%');
    v_log := v_log || pg_temp.smoke_refused('two teams with the same name',
      $q$select admin_new_challenge('Smoke', now() + interval '1 day', now() + interval '8 days',
                                    p_solo => false, p_wom_metric => 'vorkath',
                                    p_teams => array['North', 'north'])$q$, '%different name%');
    v_log := v_log || pg_temp.smoke_refused('every account counted, on an event with no hiscores figure',
      $q$select admin_new_challenge('Smoke', now() + interval '1 day', now() + interval '8 days',
                                    p_declared_label => 'Loot value', p_declared_unit => 'gp',
                                    p_all_accounts => true)$q$, '%only means something%');

    v_step := 'the challenge moderator creates Loot';
    v_l := admin_new_challenge('Smoke Vorkath loot', now() + interval '1 day', now() + interval '8 days',
                               p_wom_metric => 'vorkath', p_declared_label => 'Loot value',
                               p_declared_unit => 'gp', p_ranked_by => 'declared');
    select * into g from games where id = v_l;
    select array_to_string(wom_metrics, ',') || ', ranked by ' || ranked_by into s
      from challenge_setup where game_id = v_l;
    v_log := v_log || pg_temp.smoke_line(v_step,
               g.mode = 'challenge' and g.status = 'setup' and s = 'vorkath, ranked by declared',
               g.mode || ', ' || g.status || ', counts ' || coalesce(s, '?'));

    -- ========================================================
    -- 2. Signing up
    -- ========================================================
    perform pg_temp.smoke_signed_out();
    v_log := v_log || pg_temp.smoke_refused('a signed-out visitor cannot join',
      format('select challenge_join(%L)', v_l), '%sign in first%');
    perform pg_temp.smoke_as(v_out);
    v_log := v_log || pg_temp.smoke_refused('a player with no RuneScape name cannot join a hiscores event',
      format('select challenge_join(%L)', v_l), '%needs your RuneScape name%');

    v_step := 'Ann joins on her saved name; Ben types his';
    perform pg_temp.smoke_as(v_ann);
    e_ann := challenge_join(v_l);
    perform pg_temp.smoke_as(v_ben);
    e_ben := challenge_join(v_l, 'Smoke_Ben');
    select string_agg(rsn, ', ' order by rsn) into s from challenge_entries where game_id = v_l;
    v_log := v_log || pg_temp.smoke_line(v_step, s = 'Smoke Ann, Smoke_Ben', s);

    v_step := 'the outsider joins with a typed name, then leaves again';
    perform pg_temp.smoke_as(v_out);
    perform challenge_join(v_l, 'Smoke Out');
    perform challenge_leave(v_l);
    select count(*) into n from challenge_entries where game_id = v_l and profile_id = v_out;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0, n || ' entries left');

    v_step := 'before the start a player sees how many have joined, never who';
    perform pg_temp.smoke_as(v_cat);
    select x into j from jsonb_array_elements(challenge_list()) as x where x ->> 'game_id' = v_l::text;
    select count(*) into n from challenge_standings(v_l);
    v_log := v_log || pg_temp.smoke_line(v_step,
               (j ->> 'entrants')::int = 2 and not (j ->> 'joined')::boolean
               and j::text not ilike '%Smoke Ann%' and n = 0,
               'listed with ' || coalesce(j ->> 'entrants', '?') || ' entrants; the ranking has '
               || n || ' rows');

    perform pg_temp.smoke_as(v_ann);
    v_log := v_log || pg_temp.smoke_refused('nothing can be declared before it starts',
      format('select challenge_declare(%L, 10)', v_l), '%setup%nothing can be submitted%');

    -- ========================================================
    -- 3. Starting, and the competition on Wise Old Man
    -- ========================================================
    v_log := v_log || pg_temp.smoke_refused('a player cannot start it',
      format('select challenge_start(%L)', v_l), '%only an organiser%');
    perform pg_temp.smoke_as(v_bmod);
    v_log := v_log || pg_temp.smoke_refused('a bingo moderator cannot start it',
      format('select challenge_start(%L)', v_l), '%only an organiser%');
    perform pg_temp.smoke_as(v_mod);
    v_log := v_log || pg_temp.smoke_refused('start_game will not start a challenge',
      format('select start_game(%L)', v_l), '%started with challenge_start%');

    v_step := 'the moderator starts it';
    perform challenge_start(v_l);
    select status::text into s from games where id = v_l;
    select payload into j from game_events where game_id = v_l and type = 'game_started';
    v_log := v_log || pg_temp.smoke_line(v_step,
               s = 'active' and (j ->> 'entrants')::int = 2 and not (j ->> 'scheduled')::boolean
               and j ->> 'by' = v_mod::text,
               s || ', ' || coalesce(j ->> 'entrants', '?') || ' entrants, scheduled='
               || coalesce(j ->> 'scheduled', '?'));

    v_step := 'starting asks Wise Old Man for a competition of exactly those two -- queued, not sent';
    rq := pg_temp.req(v_l, 'create');
    q := pg_temp.queued(rq);
    v_log := v_log || pg_temp.smoke_line(v_step,
               pg_temp.reqs(v_l, 'create') = 1 and q ->> 'method' = 'POST'
               and q ->> 'url' = challenge_wom_base() || '/competitions'
               and q -> 'body' ->> 'metric' = 'vorkath'
               and q -> 'body' -> 'participants' @> '["Smoke Ann", "Smoke_Ben"]'
               and jsonb_array_length(q -> 'body' -> 'participants') = 2,
               coalesce(q ->> 'method', '?') || ' ' || coalesce(q ->> 'url', 'nothing queued')
               || ' ' || coalesce((q -> 'body' -> 'participants')::text, ''));

    v_log := v_log || pg_temp.smoke_refused('it cannot be started twice',
      format('select challenge_start(%L)', v_l), '%can only be started before it runs%');
    perform pg_temp.smoke_as(v_ben);
    v_log := v_log || pg_temp.smoke_refused('once it runs, a player cannot just leave',
      format('select challenge_leave(%L)', v_l), '%ask an organiser%');

    -- WOM answers. Any open browser reads the reply; Ben's will do.
    v_step := 'WOM''s reply is read back: the competition and its code are kept';
    perform pg_temp.wom_reply(rq, 201,
      '{"competition": {"id": 990001, "title": "Smoke Vorkath loot", "metric": "vorkath"},'
      || ' "verificationCode": "111-222-333"}');
    n := challenge_reconcile(v_l);
    select count(*) into n2 from challenge_wom
     where game_id = v_l and competition_id = 990001 and verification_code = '111-222-333';
    select count(*) into n3 from challenge_entries where game_id = v_l and wom_added_at is not null;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 1 and n2 = 1 and n3 = 2,
               n || ' reply read, competition kept: ' || (n2 = 1) || ', ' || n3 || ' entrants on it');

    v_step := 'and each player''s own screen says they are on it';
    j := challenge_mine(v_l);
    v_log := v_log || pg_temp.smoke_line(v_step, (j ->> 'wom_added')::boolean,
               'Ben: wom_added=' || coalesce(j ->> 'wom_added', 'null'));

    -- The code is the only way to change the competition, and WOM never issues
    -- another, so it is the one thing here nobody but an organiser may read.
    v_log := v_log || pg_temp.smoke_refused('a player cannot ask for the WOM details',
      format('select admin_challenge_wom(%L, true)', v_l), '%not your game%');
    perform pg_temp.smoke_as(v_mod);
    j := admin_challenge_wom(v_l);
    v_log := v_log || pg_temp.smoke_line('the organiser''s screen says there is a code without showing it',
               (j ->> 'competition_id')::bigint = 990001 and (j ->> 'has_code')::boolean
               and j ->> 'verification_code' is null,
               'competition ' || coalesce(j ->> 'competition_id', '?') || ', has_code='
               || coalesce(j ->> 'has_code', '?'));
    j := admin_challenge_wom(v_l, true);
    v_log := v_log || pg_temp.smoke_line('...and shows it when asked', j ->> 'verification_code' = '111-222-333',
               coalesce(j ->> 'verification_code', 'nothing'));

    -- ========================================================
    -- 4. A latecomer, and a corrected name
    -- ========================================================
    v_step := 'Cat joins after the start and is sent to the competition on her own';
    perform pg_temp.smoke_as(v_cat);
    e_cat := challenge_join(v_l);
    rq := pg_temp.req(v_l, 'add');
    q := pg_temp.queued(rq);
    select entry_ids into j from (select to_jsonb(entry_ids) as entry_ids from challenge_fetch_log
                                   where request_id = rq) as x;
    v_log := v_log || pg_temp.smoke_line(v_step,
               q ->> 'url' = challenge_wom_base() || '/competitions/990001/participants'
               and q -> 'body' -> 'participants' = '["smoke cat"]'
               and q -> 'body' ->> 'verificationCode' = '111-222-333'
               and j = to_jsonb(array[e_cat]),
               coalesce(q ->> 'url', 'nothing queued') || ' ' || coalesce((q -> 'body' -> 'participants')::text, ''));
    j := challenge_mine(v_l);
    v_log := v_log || pg_temp.smoke_line('...and until WOM says so, her screen says she is not on it yet',
               not (j ->> 'wom_added')::boolean, 'wom_added=' || coalesce(j ->> 'wom_added', 'null'));

    -- What a retry after a lost reply looks like: WOM already has everyone.
    v_step := 'WOM answering "already competing" counts as on it';
    perform pg_temp.wom_reply(rq, 400,
      '{"code": "ALL_PLAYERS_ALREADY_COMPETING", "message": "All players given are already competing."}');
    perform challenge_reconcile(v_l);
    j := challenge_mine(v_l);
    v_log := v_log || pg_temp.smoke_line(v_step, (j ->> 'wom_added')::boolean,
               'wom_added=' || coalesce(j ->> 'wom_added', 'null'));

    v_step := 'Ben corrects his name: the old one comes off the competition, the new one goes on';
    perform pg_temp.smoke_as(v_ben);
    perform challenge_join(v_l, 'Smoke Benjamin');
    q  := pg_temp.queued(pg_temp.req(v_l, 'drop'));
    rq := pg_temp.req(v_l, 'add');
    j  := pg_temp.queued(rq);
    v_log := v_log || pg_temp.smoke_line(v_step,
               q ->> 'method' = 'DELETE' and q -> 'body' -> 'participants' = '["Smoke_Ben"]'
               and j -> 'body' -> 'participants' = '["Smoke Benjamin"]'
               and not (challenge_mine(v_l) ->> 'wom_added')::boolean,
               'off: ' || coalesce(q ->> 'method', '?') || ' ' || coalesce((q -> 'body' -> 'participants')::text, '')
               || '; on: ' || coalesce((j -> 'body' -> 'participants')::text, ''));
    perform pg_temp.wom_reply(rq, 200, '[]');

    -- ========================================================
    -- 5. The loot figure, and the screenshots behind it
    -- ========================================================
    v_step := 'Ann declares 12.0m and the feed says so';
    perform pg_temp.smoke_as(v_ann);
    perform challenge_declare(v_l, 120);
    select declared into n from challenge_entries where id = e_ann;
    select count(*) into n2 from game_events
     where game_id = v_l and type = 'challenge_declared' and (payload ->> 'amount')::int = 120;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 120 and n2 = 1, n || ', ' || n2 || ' event');

    v_log := v_log || pg_temp.smoke_refused('a negative figure',
      format('select challenge_declare(%L, -1)', v_l), '%not an amount%');
    v_log := v_log || pg_temp.smoke_refused('a figure past the cap',
      format('select challenge_declare(%L, challenge_max_figure() + 1)', v_l), '%too large%');
    perform pg_temp.smoke_as(v_out);
    v_log := v_log || pg_temp.smoke_refused('a player not in the event cannot declare',
      format('select challenge_declare(%L, 5)', v_l), '%not in this event%');
    perform pg_temp.smoke_as(v_ben);
    perform challenge_declare(v_l, 80);

    v_step := 'Ann files her start shot under her own entry';
    perform pg_temp.smoke_as(v_ann);
    perform challenge_add_shot(v_l, 'start', pg_temp.smoke_file('challenge/' || v_l || '/' || e_ann || '/start-1.png'));
    select count(*) into n from challenge_evidence where entry_id = e_ann and phase = 'start';
    v_log := v_log || pg_temp.smoke_line(v_step, n = 1, n || ' shot');

    v_log := v_log || pg_temp.smoke_refused('a shot filed under Ben''s entry',
      format('select challenge_add_shot(%L, %L, %L)', v_l, 'finish',
             'challenge/' || v_l || '/' || e_ben || '/x.png'), '%not filed under this entry%');
    v_log := v_log || pg_temp.smoke_refused('a shot filed under another event',
      format('select challenge_add_shot(%L, %L, %L)', v_l, 'finish',
             'challenge/' || gen_random_uuid() || '/' || e_ann || '/x.png'), '%not filed under this entry%');
    v_log := v_log || pg_temp.smoke_refused('a shot that is neither start nor finish',
      format('select challenge_add_shot(%L, %L, %L)', v_l, 'middle',
             'challenge/' || v_l || '/' || e_ann || '/x.png'), '%either the start or the finish%');

    v_step := 'a shot taken again is kept beside the first, up to five';
    for i in 2 .. 5 loop
      perform challenge_add_shot(v_l, 'start', pg_temp.smoke_file('challenge/' || v_l || '/' || e_ann || '/start-' || i || '.png'));
    end loop;
    select count(*) into n from challenge_evidence where entry_id = e_ann and phase = 'start';
    v_log := v_log || pg_temp.smoke_line(v_step, n = 5, n || ' start shots');
    v_log := v_log || pg_temp.smoke_refused('...and a sixth is refused',
      format('select challenge_add_shot(%L, %L, %L)', v_l, 'start',
             'challenge/' || v_l || '/' || e_ann || '/start-6.png'), '%enough start shots%');

    -- The picture itself, in the private evidence bucket, as the browser
    -- uploads it: straight into storage.objects under row-level security.
    v_step := 'the bucket takes Ann''s picture in her own folder';
    begin
      execute 'set local role authenticated';
      insert into storage.objects (bucket_id, name)
      values ('evidence', 'challenge/' || v_l || '/' || e_ann || '/by-hand.png');
      execute 'reset role';
      v_log := v_log || pg_temp.smoke_line(v_step, true, null);
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, false, sqlerrm);
    end;

    v_step := '...but not in Ben''s';
    begin
      execute 'set local role authenticated';
      insert into storage.objects (bucket_id, name)
      values ('evidence', 'challenge/' || v_l || '/' || e_ben || '/forged.png');
      execute 'reset role';
      v_log := v_log || pg_temp.smoke_line(v_step, false, 'it was allowed');
    exception when others then
      v_log := v_log || pg_temp.smoke_line(v_step, sqlerrm ilike '%row-level security%', sqlerrm);
    end;

    v_step := 'Ben cannot open Ann''s picture; Ann can';
    s := pg_temp.peek('authenticated', format(
           'select count(*) from storage.objects where name like %L', 'challenge/' || v_l || '/%'));
    perform pg_temp.smoke_as(v_ben);
    s2 := pg_temp.peek('authenticated', format(
            'select count(*) from storage.objects where name like %L', 'challenge/' || v_l || '/%'));
    v_log := v_log || pg_temp.smoke_line(v_step, s = '6 rows' and s2 = '0 rows',
               'Ann sees ' || s || ', Ben sees ' || s2);

    -- ========================================================
    -- The organiser's review list
    -- ========================================================
    v_log := v_log || pg_temp.smoke_refused('a player cannot open the review list',
      format('select admin_challenge_entries(%L)', v_l), '%not your game%');
    perform pg_temp.smoke_as(v_bmod);
    v_log := v_log || pg_temp.smoke_refused('nor can a bingo moderator',
      format('select admin_challenge_entries(%L)', v_l), '%not your game%');

    v_step := 'the organiser sees every entry with its shots';
    perform pg_temp.smoke_as(v_mod);
    j := admin_challenge_entries(v_l);
    select jsonb_array_length(x -> 'evidence') into n
      from jsonb_array_elements(j) as x where x ->> 'entry_id' = e_ann::text;
    v_log := v_log || pg_temp.smoke_line(v_step, jsonb_array_length(j) = 3 and n = 5,
               jsonb_array_length(j) || ' entries, Ann''s with ' || coalesce(n::text, '?') || ' shots');

    perform pg_temp.smoke_as(v_ann);
    v_log := v_log || pg_temp.smoke_refused('a player cannot correct anybody''s figure',
      format('select admin_challenge_set_figure(%L, 999)', e_ben), '%not your game%');

    v_step := 'the organiser corrects Ben''s figure, and it says whose number it now is';
    perform pg_temp.smoke_as(v_mod);
    perform admin_challenge_set_figure(e_ben, 90);
    perform pg_temp.smoke_as(v_ben);
    j := challenge_mine(v_l);
    select count(*) into n from game_events
     where game_id = v_l and type = 'challenge_declared'
       and payload ->> 'altered_by_name' = 'Smoke Moderator' and (payload ->> 'amount')::int = 90;
    v_log := v_log || pg_temp.smoke_line(v_step,
               (j ->> 'declared')::int = 90 and (j ->> 'altered')::boolean and n = 1,
               coalesce(j ->> 'declared', '?') || ', altered=' || coalesce(j ->> 'altered', '?'));

    v_step := 'Ben declaring again makes it his own number again';
    perform challenge_declare(v_l, 85);
    j := challenge_mine(v_l);
    v_log := v_log || pg_temp.smoke_line(v_step,
               (j ->> 'declared')::int = 85 and not (j ->> 'altered')::boolean,
               coalesce(j ->> 'declared', '?') || ', altered=' || coalesce(j ->> 'altered', '?'));

    perform pg_temp.smoke_as(v_mod);
    perform admin_challenge_verify(e_ann);
    perform pg_temp.smoke_as(v_ann);
    v_log := v_log || pg_temp.smoke_refused('once checked, a figure is no longer the player''s to change',
      format('select challenge_declare(%L, 500)', v_l), '%already checked%');

    -- ========================================================
    -- 6. Reading the standings back from WOM
    -- ========================================================
    v_step := 'refreshing asks WOM for the Vorkath standings';
    rq := challenge_fetch(v_l);
    q := pg_temp.queued(rq);
    v_log := v_log || pg_temp.smoke_line(v_step,
               q ->> 'method' = 'GET'
               and q ->> 'url' = challenge_wom_base() || '/competitions/990001?metric=vorkath',
               coalesce(q ->> 'method', '?') || ' ' || coalesce(q ->> 'url', 'nothing queued'));

    v_step := 'a room full of browsers refreshing costs one request';
    perform pg_temp.smoke_as(v_cat);
    rq2 := challenge_fetch(v_l);
    v_log := v_log || pg_temp.smoke_line(v_step, rq2 is null and pg_temp.reqs(v_l, 'fetch') = 1,
               pg_temp.reqs(v_l, 'fetch') || ' fetch queued');

    v_step := 'the standings come back by name, spaces and capitals aside';
    perform pg_temp.wom_reply(rq, 200, jsonb_build_object(
      'id', 990001, 'metric', 'vorkath',
      'participations', jsonb_build_array(
        pg_temp.wom_part('Smoke Ann', 100, 114),
        pg_temp.wom_part('smoke benjamin', 50, 59),
        -- -1 is WOM for "not ranked on the hiscores", not a score.
        pg_temp.wom_part('smoke cat', -1, -1, false),
        pg_temp.wom_part('Somebody Else', 1, 999)))::text);
    perform challenge_reconcile(v_l);
    select string_agg(rsn || ' ' || coalesce(wom_gained::text, '-'), ', ' order by rsn) into s
      from challenge_entries where game_id = v_l;
    v_log := v_log || pg_temp.smoke_line(v_step,
               s = 'Smoke Ann 14, Smoke Benjamin 9, smoke cat 0', s);

    v_step := 'a name WOM cannot find has no start figure, and says so';
    j := challenge_mine(v_l);
    v_log := v_log || pg_temp.smoke_line(v_step,
               j ->> 'wom_start' is null and not (j ->> 'wom_found')::boolean,
               'Cat: start ' || coalesce(j ->> 'wom_start', 'none') || ', found=' || coalesce(j ->> 'wom_found', '?'));

    v_step := 'the ranking goes by the loot, with the kills beside it';
    select string_agg(place || '. ' || name || ' ' || ranked || ' (' || wom_gained || ' kills)', ', ' order by place)
      into s from challenge_standings(v_l);
    v_log := v_log || pg_temp.smoke_line(v_step,
               s = '1. Smoke Ann 120 (14 kills), 2. Smoke Ben 85 (9 kills), 3. Smoke Cat 0 (0 kills)', s);

    -- ========================================================
    -- Ending it
    -- ========================================================
    v_log := v_log || pg_temp.smoke_refused('a player cannot end it',
      format('select challenge_end(%L)', v_l), '%not your game%');

    v_step := 'End game ends a challenge like any other mode, and names the winner';
    perform pg_temp.smoke_as(v_mod);
    perform admin_end_game(v_l);
    select * into g from games where id = v_l;
    select payload into j from game_events where game_id = v_l and type = 'challenge_ended';
    v_log := v_log || pg_temp.smoke_line(v_step,
               g.status = 'finished' and g.ended_reason = 'admin' and g.winner_team_id is null
               and j ->> 'winner_name' = 'Smoke Ann' and (j ->> 'score')::int = 120,
               g.status || ', ' || coalesce(g.ended_reason, '?') || ', winner '
               || coalesce(j ->> 'winner_name', 'none') || ' on ' || coalesce(j ->> 'score', '?'));

    perform pg_temp.smoke_as(v_ben);
    v_log := v_log || pg_temp.smoke_refused('nothing can be declared after the end',
      format('select challenge_declare(%L, 999)', v_l), '%finished%nothing can be submitted%');
    v_log := v_log || pg_temp.smoke_refused('nor a shot added',
      format('select challenge_add_shot(%L, %L, %L)', v_l, 'finish',
             'challenge/' || v_l || '/' || e_ben || '/late.png'), '%finished%nothing can be submitted%');
    perform pg_temp.smoke_as(v_out);
    v_log := v_log || pg_temp.smoke_refused('nobody can join a finished event',
      format('select challenge_join(%L, %L)', v_l, 'Smoke Out'), '%has finished%');
    perform pg_temp.smoke_as(v_mod);
    v_log := v_log || pg_temp.smoke_refused('what a finished event counted is settled',
      format('select admin_challenge_set_metrics(%L, array[%L])', v_l, 'zulrah'), '%settled%');

    -- ========================================================
    -- 7. The clock: a team event that starts and ends itself
    -- ========================================================
    v_step := 'the organiser creates Zulrah: North v South, ranked on the hiscores';
    perform pg_temp.smoke_as(v_admin);
    v_h := admin_new_challenge('Smoke Zulrah', now() + interval '1 hour', now() + interval '7 days',
                               p_solo => false, p_wom_metric => 'zulrah',
                               p_teams => array['North', 'South']);
    select id into north from teams where game_id = v_h and name = 'North';
    select id into south from teams where game_id = v_h and name = 'South';
    select ranked_by into s from challenge_setup where game_id = v_h;
    v_log := v_log || pg_temp.smoke_line(v_step, north is not null and south is not null and s = 'wom',
               'ranked by ' || coalesce(s, '?'));

    perform pg_temp.smoke_as(v_ann);
    perform challenge_join(v_h);
    perform pg_temp.smoke_as(v_ben);
    perform challenge_join(v_h, 'Smoke Benjamin');
    perform pg_temp.smoke_as(v_cat);
    perform challenge_join(v_h);

    perform pg_temp.smoke_as(v_admin);
    v_log := v_log || pg_temp.smoke_refused('the button will not start a team event with people off a team',
      format('select challenge_start(%L)', v_h), '%3 entrant(s) are not on a team%');
    v_log := v_log || pg_temp.smoke_refused('a team from somewhere else',
      format('select admin_challenge_set_team(%L, %L)',
             (select id from challenge_entries where game_id = v_h and profile_id = v_ann), gen_random_uuid()),
      '%not in this event%');
    perform pg_temp.smoke_as(v_ann);
    v_log := v_log || pg_temp.smoke_refused('a player cannot pick their own team',
      format('select admin_challenge_set_team(%L, %L)',
             (select id from challenge_entries where game_id = v_h and profile_id = v_ann), north),
      '%not your game%');

    v_step := 'Ann and Ben go to North, Cat to South';
    perform pg_temp.smoke_as(v_admin);
    perform admin_challenge_set_team(id, case when profile_id = v_cat then south else north end)
       from challenge_entries where game_id = v_h;
    select count(*) filter (where team_id = north), count(*) filter (where team_id = south)
      into n, n2 from challenge_entries where game_id = v_h;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 2 and n2 = 1, n || ' North, ' || n2 || ' South');

    v_step := 'before its start time the clock does nothing';
    perform pg_temp.smoke_as(v_cat);
    s := challenge_tick(v_h);
    select status::text into s2 from games where id = v_h;
    v_log := v_log || pg_temp.smoke_line(v_step, s is null and s2 = 'setup',
               'tick said ' || coalesce(s, 'nothing') || ', ' || s2);

    v_log := v_log || pg_temp.smoke_refused('a player cannot move the start time',
      format('select admin_set_start_time(%L, now())', v_h), '%not your game%');

    -- The organiser brings it forward. now() is fixed for this whole run, so a
    -- start a minute ago is "the start time has passed".
    v_step := 'once its start time has passed, any open page''s tick starts it';
    perform pg_temp.smoke_as(v_admin);
    perform admin_set_start_time(v_h, now() - interval '1 minute');
    perform pg_temp.smoke_as(v_cat);
    s := challenge_tick(v_h);
    select payload into j from game_events where game_id = v_h and type = 'game_started';
    v_log := v_log || pg_temp.smoke_line(v_step,
               s = 'started' and (j ->> 'scheduled')::boolean and j ->> 'by' is null
               and (j ->> 'entrants')::int = 3 and pg_temp.reqs(v_h, 'create') = 1,
               'tick said ' || coalesce(s, 'nothing') || ', scheduled=' || coalesce(j ->> 'scheduled', '?')
               || ', ' || pg_temp.reqs(v_h, 'create') || ' competition asked for');

    v_step := 'the next tick, from another page, asks for nothing more';
    perform pg_temp.smoke_as(v_ann);
    s := challenge_tick(v_h);
    v_log := v_log || pg_temp.smoke_line(v_step, s is null and pg_temp.reqs(v_h, 'create') = 1,
               'tick said ' || coalesce(s, 'nothing') || ', ' || pg_temp.reqs(v_h, 'create') || ' asked for');

    perform pg_temp.smoke_as(v_admin);
    v_log := v_log || pg_temp.smoke_refused('it cannot be scored before WOM has a competition',
      format('select challenge_end(%L)', v_h), '%no Wise Old Man competition yet%');

    perform pg_temp.wom_reply(pg_temp.req(v_h, 'create'), 201,
      '{"competition": {"id": 990002}, "verificationCode": "444-555-666"}');
    perform challenge_reconcile(v_h);
    v_log := v_log || pg_temp.smoke_refused('...nor on standings nobody has fetched',
      format('select challenge_end(%L)', v_h), '%out of date%');

    -- Counting a second thing mid-event, as the console allows.
    perform pg_temp.smoke_as(v_ann);
    v_log := v_log || pg_temp.smoke_refused('a player cannot change what is counted',
      format('select admin_challenge_set_metrics(%L, array[%L])', v_h, 'vorkath'), '%not your game%');
    perform pg_temp.smoke_as(v_admin);
    v_log := v_log || pg_temp.smoke_refused('a metric that would change the URL it is sent in',
      format('select admin_challenge_set_metrics(%L, array[%L])', v_h, 'zulrah&metric=vorkath'),
      '%not a Wise Old Man metric%');
    v_log := v_log || pg_temp.smoke_refused('more than twelve things counted',
      format('select admin_challenge_set_metrics(%L, %L::text[])', v_h,
             (select array_agg('boss_' || x) from generate_series(1, 13) as x)), '%twelve at most%');

    v_step := 'the organiser counts Vorkath as well: tidied, no repeats, Zulrah first';
    j := admin_challenge_set_metrics(v_h, array[' Zulrah', 'vorkath', 'zulrah']);
    select array_to_string(wom_metrics, ',') || ' / ' || wom_metric into s
      from challenge_setup where game_id = v_h;
    v_log := v_log || pg_temp.smoke_line(v_step, j = '["zulrah", "vorkath"]' and s = 'zulrah,vorkath / zulrah',
               s);

    perform pg_temp.smoke_as(v_admin);
    v_log := v_log || pg_temp.smoke_refused('an end time cannot be moved into the past',
      format('select admin_set_end_time(%L, now() - interval %L)', v_h, '1 minute'), '%end time is in the past%');

    -- Time passes: the end time goes by. Written straight into the row, the
    -- way the passing of a week would.
    update games set ends_at = now() - interval '1 second' where id = v_h;

    v_step := 'after the end time the first tick fetches fresh standings instead of ending';
    perform pg_temp.smoke_as(v_cat);
    s := challenge_tick(v_h);
    select string_agg(metric, ',' order by metric) into s2 from challenge_fetch_log
     where game_id = v_h and purpose = 'fetch';
    select status::text into g.status from games where id = v_h;
    v_log := v_log || pg_temp.smoke_line(v_step,
               s = 'ending' and s2 = 'vorkath,zulrah' and g.status = 'active',
               'tick said ' || coalesce(s, 'nothing') || ', fetching ' || coalesce(s2, 'nothing')
               || ', still ' || g.status);

    perform pg_temp.wom_reply(
      (select request_id from challenge_fetch_log where game_id = v_h and metric = 'zulrah'), 200,
      jsonb_build_object('id', 990002, 'metric', 'zulrah', 'participations', jsonb_build_array(
        pg_temp.wom_part('Smoke Ann', 10, 13), pg_temp.wom_part('Smoke Benjamin', 20, 24),
        pg_temp.wom_part('smoke cat', 0, 5)))::text);
    perform pg_temp.wom_reply(
      (select request_id from challenge_fetch_log where game_id = v_h and metric = 'vorkath'), 200,
      jsonb_build_object('id', 990002, 'metric', 'vorkath', 'participations', jsonb_build_array(
        pg_temp.wom_part('Smoke Ann', 7, 9), pg_temp.wom_part('Smoke Benjamin', 3, 3),
        pg_temp.wom_part('smoke cat', 40, 41)))::text);

    v_step := 'the next tick reads them and ends it on time';
    perform pg_temp.smoke_as(v_ann);
    s := challenge_tick(v_h);
    select * into g from games where id = v_h;
    select payload into j from game_events where game_id = v_h and type = 'challenge_ended';
    v_log := v_log || pg_temp.smoke_line(v_step,
               s = 'ended' and g.status = 'finished' and g.ended_reason = 'time_up'
               and g.winner_team_id = north and j ->> 'winner_name' = 'North'
               and (j ->> 'score')::int = 9,
               'tick said ' || coalesce(s, 'nothing') || ', ' || g.status || ' (' || coalesce(g.ended_reason, '?')
               || '), winner ' || coalesce(j ->> 'winner_name', 'none') || ' on ' || coalesce(j ->> 'score', '?'));

    v_step := 'a team''s figure is its members'' summed, over both things counted';
    select string_agg(place || '. ' || name || ' ' || ranked || ' from ' || entrants, ', ' order by place)
      into s from challenge_standings(v_h);
    v_log := v_log || pg_temp.smoke_line(v_step, s = '1. North 9 from 2, 2. South 6 from 1', s);

    v_step := 'a tick after the end does nothing';
    s := challenge_tick(v_h);
    select count(*) into n from game_events where game_id = v_h and type = 'challenge_ended';
    v_log := v_log || pg_temp.smoke_line(v_step, s is null and n = 1,
               'tick said ' || coalesce(s, 'nothing') || ', ' || n || ' end event');

    -- ========================================================
    -- 7b. The right winner (20261225170000)
    -- ========================================================
    v_step := 'a hiscores event whose figures are nine minutes old near its end';
    perform pg_temp.smoke_as(v_admin);
    v_f := admin_new_challenge('Smoke finish', now() - interval '1 minute', now() + interval '7 days',
                               p_wom_metric => 'zulrah');
    perform pg_temp.smoke_as(v_ann);
    perform challenge_join(v_f);
    perform pg_temp.smoke_as(v_ben);
    perform challenge_join(v_f, 'Smoke Benjamin');
    perform challenge_tick(v_f);
    perform pg_temp.wom_reply(pg_temp.req(v_f, 'create'), 201,
      '{"competition": {"id": 990013}, "verificationCode": "777-888-999"}');
    perform challenge_reconcile(v_f);
    perform challenge_fetch(v_f);
    perform pg_temp.wom_reply(pg_temp.req(v_f, 'fetch'), 200,
      jsonb_build_object('id', 990013, 'metric', 'zulrah', 'participations', jsonb_build_array(
        pg_temp.wom_part('Smoke Ann', 0, 100), pg_temp.wom_part('Smoke Benjamin', 0, 95)))::text);
    perform challenge_reconcile(v_f);
    update challenge_wom set fetched_at = now() - interval '9 minutes' where game_id = v_f;
    update challenge_fetch_log set created_at = now() - interval '9 minutes' where game_id = v_f;

    v_step := 'shortly before the end WOM is asked once to read everybody again';
    update games set ends_at = now() + interval '4 minutes' where id = v_f;
    s := challenge_tick(v_f);
    perform challenge_tick(v_f);
    q := pg_temp.queued(pg_temp.req(v_f, 'update'));
    v_log := v_log || pg_temp.smoke_line(v_step,
               s is null and pg_temp.reqs(v_f, 'update') = 1 and q ->> 'method' = 'POST'
               and q ->> 'url' like '%/competitions/990013/update-all'
               and q -> 'body' ->> 'verificationCode' = '777-888-999',
               pg_temp.reqs(v_f, 'update') || ' asked: ' || coalesce(q ->> 'url', 'nothing'));

    v_step := 'figures from before the end do not settle it: fresh ones are asked for';
    update games set ends_at = now() - interval '1 second' where id = v_f;
    s := challenge_tick(v_f);
    select status::text into s2 from games where id = v_f;
    v_log := v_log || pg_temp.smoke_line(v_step,
               s = 'ending' and s2 = 'active' and pg_temp.reqs(v_f, 'fetch') = 2,
               'tick said ' || coalesce(s, 'nothing') || ', ' || s2 || ', '
               || pg_temp.reqs(v_f, 'fetch') || ' fetches');
    perform pg_temp.smoke_as(v_admin);
    v_log := v_log || pg_temp.smoke_refused('nor does the button',
      format('select challenge_end(%L)', v_f), '%final figures are on their way%');

    v_step := 'an answer that is an error does not count as figures';
    perform pg_temp.wom_reply(pg_temp.req(v_f, 'fetch'), 500, '{"message": "busy"}');
    s := challenge_tick(v_f);
    v_log := v_log || pg_temp.smoke_line(v_step, s = 'ending' and pg_temp.reqs(v_f, 'fetch') = 3,
               'tick said ' || coalesce(s, 'nothing') || ', ' || pg_temp.reqs(v_f, 'fetch') || ' fetches');

    v_step := 'the last minutes count: Ben, behind nine minutes ago, wins';
    perform pg_temp.wom_reply(pg_temp.req(v_f, 'fetch'), 200,
      jsonb_build_object('id', 990013, 'metric', 'zulrah', 'participations', jsonb_build_array(
        pg_temp.wom_part('Smoke Ann', 0, 100), pg_temp.wom_part('Smoke Benjamin', 0, 1115)))::text);
    s := challenge_tick(v_f);
    select payload into j from game_events where game_id = v_f and type = 'challenge_ended';
    select challenge_discord_line(e, null) into s2 from game_events e
     where game_id = v_f and type = 'challenge_ended';
    v_log := v_log || pg_temp.smoke_line(v_step,
               s = 'ended' and j ->> 'winner_name' = 'Smoke Ben' and not j ? 'old_figures'
               and s2 = ':trophy: **Smoke Ben** wins with **1,115**.',
               coalesce(s2, 'no line'));

    v_step := 'WOM silent for half an hour: settled on its last figures, and it says so';
    perform pg_temp.smoke_as(v_admin);
    v_g := admin_new_challenge('Smoke silent', now() - interval '1 minute', now() + interval '7 days',
                               p_wom_metric => 'zulrah');
    perform pg_temp.smoke_as(v_ann);
    perform challenge_join(v_g);
    perform challenge_tick(v_g);
    perform pg_temp.wom_reply(pg_temp.req(v_g, 'create'), 201,
      '{"competition": {"id": 990014}, "verificationCode": "777-888-999"}');
    perform challenge_reconcile(v_g);
    perform challenge_fetch(v_g);
    perform pg_temp.wom_reply(pg_temp.req(v_g, 'fetch'), 200,
      jsonb_build_object('id', 990014, 'metric', 'zulrah', 'participations', jsonb_build_array(
        pg_temp.wom_part('Smoke Ann', 0, 7)))::text);
    perform challenge_reconcile(v_g);
    update challenge_wom set fetched_at = now() - interval '45 minutes' where game_id = v_g;
    update challenge_fetch_log set created_at = now() - interval '45 minutes' where game_id = v_g;
    update games set ends_at = now() - interval '40 minutes' where id = v_g;
    s := challenge_tick(v_g);
    update challenge_fetch_log set created_at = now() - interval '31 minutes'
     where game_id = v_g and handled_at is null;
    s2 := challenge_tick(v_g);
    select payload into j from game_events where game_id = v_g and type = 'challenge_ended';
    v_log := v_log || pg_temp.smoke_line(v_step,
               s = 'ending' and s2 = 'ended' and j ->> 'winner_name' = 'Smoke Ann'
               and (j ->> 'old_figures')::boolean,
               'first ' || coalesce(s, 'nothing') || ', then ' || coalesce(s2, 'nothing'));

    v_step := 'a team loot event: the number can be handed in just after the end';
    perform pg_temp.smoke_as(v_admin);
    v_t := admin_new_challenge('Smoke hand-in', now() - interval '1 minute', now() + interval '7 days',
                               p_solo => false, p_declared_label => 'Loot value', p_declared_unit => 'gp',
                               p_teams => array['East', 'West']);
    perform pg_temp.smoke_as(v_ann);
    perform challenge_join(v_t);
    perform pg_temp.smoke_as(v_ben);
    perform challenge_join(v_t);
    perform pg_temp.smoke_as(v_admin);
    perform admin_challenge_set_team(e.id, t.id)
       from challenge_entries e
       join teams t on t.game_id = v_t and t.name = case when e.profile_id = v_ann then 'East' else 'West' end
      where e.game_id = v_t;
    select id into e_ben from challenge_entries where game_id = v_t and profile_id = v_ben;
    perform challenge_tick(v_t);
    update games set ends_at = now() - interval '5 minutes' where id = v_t;
    perform pg_temp.smoke_as(v_ann);
    perform challenge_declare(v_t, 1000);
    perform pg_temp.smoke_as(v_ben);
    perform challenge_declare(v_t, 500);
    perform challenge_add_shot(v_t, 'finish',
      pg_temp.smoke_file('challenge/' || v_t || '/' || e_ben || '/finish.png'));
    s := challenge_tick(v_t);
    select status::text into s2 from games where id = v_t;
    v_log := v_log || pg_temp.smoke_line(v_step, s is null and s2 = 'active',
               'tick said ' || coalesce(s, 'nothing') || ', ' || s2);
    v_log := v_log || pg_temp.smoke_refused('...but not a starting screenshot',
      format('select challenge_add_shot(%L, %L, %L)', v_t, 'start',
             'challenge/' || v_t || '/' || e_ben || '/start.png'), '%submissions closed%');
    perform pg_temp.smoke_as(v_cat);
    v_log := v_log || pg_temp.smoke_refused('...nor a new sign-up',
      format('select challenge_join(%L)', v_t), '%event is over%');

    v_step := 'after the hand-in time it closes by itself';
    update games set ends_at = now() - interval '16 minutes' where id = v_t;
    perform pg_temp.smoke_as(v_ben);
    v_log := v_log || pg_temp.smoke_refused('a number after the hand-in time',
      format('select challenge_declare(%L, 9999)', v_t), '%submissions closed%');
    s := challenge_tick(v_t);
    select t.name into s2 from games x join teams t on t.id = x.winner_team_id where x.id = v_t;
    v_log := v_log || pg_temp.smoke_line(v_step, s = 'ended' and s2 = 'East',
               'tick said ' || coalesce(s, 'nothing') || ', winner ' || coalesce(s2, 'none'));

    v_step := 'an organiser''s correction moves the winner, and says so once';
    perform pg_temp.smoke_as(v_admin);
    perform admin_challenge_set_figure(e_ben, 2000);
    perform admin_challenge_set_figure(e_ben, 2005);
    select t.name into s2 from games x join teams t on t.id = x.winner_team_id where x.id = v_t;
    select count(*), string_agg(challenge_discord_line(e, null), ' / ' order by e.payload ? 'corrected') into n, s
      from game_events e where game_id = v_t and type = 'challenge_ended';
    v_log := v_log || pg_temp.smoke_line(v_step,
               s2 = 'West' and n = 2
               and s like '% / :pencil: Result corrected. :trophy: **West** wins with **200m**.', s);

    v_step := 'and in a solo event, back to nobody when the only number was wrong';
    perform admin_challenge_set_figure(x.id, 0)
       from (select id from challenge_entries where game_id = v_l
              order by declared nulls first) x;  -- the winner's last
    select count(*) into n from game_events
     where game_id = v_l and type = 'challenge_ended'
       and payload ? 'corrected' and payload ->> 'winner_name' is null;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 1, n || ' correction to nobody');

    v_step := 'nobody scored: nobody wins';
    v_t := admin_new_challenge('Smoke nothing', now() - interval '1 minute', now() + interval '7 days',
                               p_solo => false, p_declared_label => 'Loot value', p_declared_unit => 'gp',
                               p_teams => array['East', 'West']);
    perform challenge_tick(v_t);
    update games set ends_at = now() - interval '16 minutes' where id = v_t;
    s := challenge_tick(v_t);
    select challenge_discord_line(e, null) into s2 from game_events e
     where game_id = v_t and type = 'challenge_ended';
    select winner_team_id is null into b from games where id = v_t;
    v_log := v_log || pg_temp.smoke_line(v_step,
               s = 'ended' and b and s2 = ':checkered_flag: The event is over. Nobody scored.',
               coalesce(s2, 'no line'));

    -- ========================================================
    -- 8. An event that opens empty
    -- ========================================================
    perform pg_temp.smoke_as(v_mod);
    v_e := admin_new_challenge('Smoke empty start', now() - interval '1 minute', now() + interval '7 days',
                               p_wom_metric => 'tombs_of_amascut');
    v_log := v_log || pg_temp.smoke_refused('the button will not start an event nobody has joined',
      format('select challenge_start(%L)', v_e), '%nobody has signed up%');

    v_step := 'the clock opens it anyway, and asks WOM for nothing yet';
    perform pg_temp.smoke_as(v_cat);
    s := challenge_tick(v_e);
    select status::text into s2 from games where id = v_e;
    v_log := v_log || pg_temp.smoke_line(v_step,
               s = 'started' and s2 = 'active' and pg_temp.reqs(v_e, 'create') = 0,
               'tick said ' || coalesce(s, 'nothing') || ', ' || s2 || ', '
               || pg_temp.reqs(v_e, 'create') || ' competition asked for');

    v_step := 'Ann joins; there is no competition to add her to yet';
    perform pg_temp.smoke_as(v_ann);
    perform challenge_join(v_e);
    select count(*) into n from challenge_fetch_log where game_id = v_e;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0, n || ' requests');

    v_step := 'the next tick asks WOM for a competition';
    s := challenge_tick(v_e);
    q := pg_temp.queued(pg_temp.req(v_e, 'create'));
    v_log := v_log || pg_temp.smoke_line(v_step,
               s = 'competition' and q -> 'body' -> 'participants' = '["Smoke Ann"]',
               'tick said ' || coalesce(s, 'nothing') || ', for ' || coalesce((q -> 'body' -> 'participants')::text, 'nobody'));

    v_step := 'while that is unanswered, no tick asks for a second one';
    perform pg_temp.smoke_as(v_cat);
    s := challenge_tick(v_e);
    v_log := v_log || pg_temp.smoke_line(v_step, s is null and pg_temp.reqs(v_e, 'create') = 1,
               'tick said ' || coalesce(s, 'nothing') || ', ' || pg_temp.reqs(v_e, 'create') || ' asked for');

    v_step := 'the organiser can see it is waiting on WOM';
    perform pg_temp.smoke_as(v_mod);
    j := admin_challenge_wom(v_e);
    v_log := v_log || pg_temp.smoke_line(v_step,
               j ->> 'competition_id' is null and (j ->> 'pending')::boolean,
               'pending=' || coalesce(j ->> 'pending', '?'));

    -- WOM made the competition but the reply never came back: the Test TFA
    -- case. The gateway answers instead, with something that is not JSON.
    perform pg_temp.wom_reply(pg_temp.req(v_e, 'create'), 504, '<html>Gateway Time-out</html>');
    perform challenge_reconcile(v_e);

    v_step := 'when the answer is lost the organiser is told, and the clock still asks nothing';
    j := admin_challenge_wom(v_e);
    perform pg_temp.smoke_as(v_cat);
    s := challenge_tick(v_e);
    v_log := v_log || pg_temp.smoke_line(v_step,
               j ->> 'competition_id' is null and not (j ->> 'pending')::boolean
               and (j ->> 'tried')::boolean and s is null and pg_temp.reqs(v_e, 'create') = 1,
               'pending=' || coalesce(j ->> 'pending', '?') || ', tried=' || coalesce(j ->> 'tried', '?')
               || ', tick said ' || coalesce(s, 'nothing'));

    perform pg_temp.smoke_as(v_ann);
    v_log := v_log || pg_temp.smoke_refused('a player cannot link a competition',
      format('select admin_challenge_wom_link(%L, 990003)', v_e), '%not your game%');
    perform pg_temp.smoke_as(v_mod);
    v_log := v_log || pg_temp.smoke_refused('a competition number has to be a number',
      format('select admin_challenge_wom_link(%L, 0)', v_e), '%not a Wise Old Man competition number%');

    v_step := 'the organiser links the competition WOM made, without its code';
    j := admin_challenge_wom_link(v_e, 990003);
    perform pg_temp.smoke_as(v_ann);
    v_log := v_log || pg_temp.smoke_line(v_step,
               (j ->> 'competition_id')::bigint = 990003 and not (j ->> 'has_code')::boolean
               and (challenge_mine(v_e) ->> 'wom_added')::boolean,
               'competition ' || coalesce(j ->> 'competition_id', '?') || ', has_code='
               || coalesce(j ->> 'has_code', '?') || ', Ann on it: ' || coalesce(challenge_mine(v_e) ->> 'wom_added', '?'));

    perform pg_temp.smoke_as(v_mod);
    v_log := v_log || pg_temp.smoke_refused('a second competition cannot be linked',
      format('select admin_challenge_wom_link(%L, 990004)', v_e), '%already has a Wise Old Man competition%');
    v_log := v_log || pg_temp.smoke_refused('...nor asked for',
      format('select admin_challenge_wom_retry(%L)', v_e), '%already has a Wise Old Man competition%');

    -- Deleting is an admin's job, even in a moderator's own mode
    -- (20261224230000).
    perform pg_temp.smoke_as(v_ann);
    v_log := v_log || pg_temp.smoke_refused('a player cannot delete an event',
      format('select admin_delete_game(%L)', v_e), '%admins only%');
    perform pg_temp.smoke_as(v_bmod);
    v_log := v_log || pg_temp.smoke_refused('nor can a bingo moderator',
      format('select admin_delete_game(%L)', v_e), '%admins only%');
    perform pg_temp.smoke_as(v_mod);
    v_log := v_log || pg_temp.smoke_refused('nor can the moderator who runs challenges',
      format('select admin_delete_game(%L)', v_e), '%admins only%');

    v_step := 'an admin deletes it, entries and all';
    perform pg_temp.smoke_as(v_admin);
    perform admin_delete_game(v_e);
    select count(*) into n from games where id = v_e;
    select count(*) into n2 from challenge_entries where game_id = v_e;
    select count(*) into n3 from challenge_wom where game_id = v_e;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0 and n2 = 0 and n3 = 0,
               n || ' game, ' || n2 || ' entries, ' || n3 || ' competition rows left');

    -- Empty's competition was linked by hand without its code, so there is
    -- nothing WOM would accept: nothing is sent, and the dialog says so.
    v_step := 'a competition linked without its code is left alone: nothing is sent';
    select count(*) into n from net.http_request_queue
     where url like '%/competitions/990003%';
    select count(*) into n2 from challenge_wom_deletions where competition_id = 990003;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0 and n2 = 0,
               n || ' requests, ' || n2 || ' deletes recorded');

    -- ========================================================
    -- 8b. Deleting takes the competition off Wise Old Man
    -- ========================================================
    perform pg_temp.smoke_as(v_ann);
    v_log := v_log || pg_temp.smoke_refused('a player cannot see what was sent to WOM to delete',
      'select admin_wom_deletions()', '%not a mode you run%');
    perform pg_temp.smoke_as(v_bmod);
    v_log := v_log || pg_temp.smoke_refused('nor can a bingo moderator',
      'select admin_wom_deletions()', '%not a mode you run%');

    v_step := 'deleting Zulrah asks WOM to delete its competition, with the code -- queued, not sent';
    perform pg_temp.smoke_as(v_admin);
    perform admin_delete_game(v_h);
    select request_id into rq from challenge_wom_deletions where competition_id = 990002;
    q := pg_temp.queued(rq);
    select count(*) into n from games where id = v_h;
    v_log := v_log || pg_temp.smoke_line(v_step,
               q ->> 'method' = 'DELETE'
               and q ->> 'url' = challenge_wom_base() || '/competitions/990002'
               and q -> 'body' = '{"verificationCode": "444-555-666"}' and n = 0,
               coalesce(q ->> 'method', '?') || ' ' || coalesce(q ->> 'url', 'nothing queued')
               || ', event rows left: ' || n);

    v_step := 'the challenge moderator sees it waiting for WOM, without the code';
    perform pg_temp.smoke_as(v_mod);
    select x into j from jsonb_array_elements(admin_wom_deletions()) as x
     where (x ->> 'competition_id')::bigint = 990002;
    v_log := v_log || pg_temp.smoke_line(v_step,
               j is not null and j ->> 'outcome' is null and j ->> 'game_name' = 'Smoke Zulrah'
               and j ->> 'requested_by' = 'Smoke Organiser' and (j ->> 'has_code')::boolean
               and j::text not like '%444-555-666%',
               coalesce(j ->> 'game_name', 'not listed') || ', outcome ' || coalesce(j ->> 'outcome', 'waiting'));

    v_step := 'WOM refusing is shown with its reason, and the code is kept for another go';
    -- WOM's real answer to a wrong code (20261221130000 has the others).
    perform pg_temp.wom_reply(rq, 403,
      '{"code": "INCORRECT_VERIFICATION_CODE", "message": "Incorrect verification code"}');
    select x into j from jsonb_array_elements(admin_wom_deletions()) as x
     where (x ->> 'competition_id')::bigint = 990002;
    v_log := v_log || pg_temp.smoke_line(v_step,
               j ->> 'outcome' = 'refused' and j ->> 'detail' = 'Incorrect verification code'
               and (j ->> 'status_code')::int = 403
               and admin_wom_deletion_code(rq) = '444-555-666',
               coalesce(j ->> 'outcome', '?') || ': ' || coalesce(j ->> 'detail', ''));

    perform pg_temp.smoke_as(v_ann);
    v_log := v_log || pg_temp.smoke_refused('a player cannot read the kept code',
      format('select admin_wom_deletion_code(%s)', rq), '%not a mode you run%');
    v_log := v_log || pg_temp.smoke_refused('nor ask WOM again',
      format('select admin_wom_deletion_retry(%s)', rq), '%not a mode you run%');

    v_step := 'trying again sends the same delete again';
    perform pg_temp.smoke_as(v_mod);
    rq2 := admin_wom_deletion_retry(rq);
    q := pg_temp.queued(rq2);
    select attempts into n from challenge_wom_deletions where request_id = rq2;
    v_log := v_log || pg_temp.smoke_line(v_step,
               rq2 <> rq and q ->> 'method' = 'DELETE'
               and q -> 'body' = '{"verificationCode": "444-555-666"}' and n = 2,
               coalesce(q ->> 'method', '?') || ', attempt ' || coalesce(n::text, '?'));

    v_log := v_log || pg_temp.smoke_refused('not again while WOM has not answered',
      format('select admin_wom_deletion_retry(%s)', rq2), '%not answered%');

    v_step := 'WOM confirming clears the code: there is nothing left for it to open';
    perform pg_temp.wom_reply(rq2, 200,
      '{"message": "Successfully deleted competition: Smoke Zulrah"}');
    select x into j from jsonb_array_elements(admin_wom_deletions()) as x
     where (x ->> 'competition_id')::bigint = 990002;
    v_log := v_log || pg_temp.smoke_line(v_step,
               j ->> 'outcome' = 'deleted' and not (j ->> 'has_code')::boolean
               and admin_wom_deletion_code(rq2) is null,
               coalesce(j ->> 'outcome', '?') || ', code kept: ' || coalesce(j ->> 'has_code', '?'));
    v_log := v_log || pg_temp.smoke_refused('a deleted competition is not deleted twice',
      format('select admin_wom_deletion_retry(%s)', rq2), '%already gone%');

    v_step := 'no answer at all is shown as such, and the code is kept';
    perform pg_temp.smoke_as(v_admin);
    perform admin_delete_game(v_l);
    perform pg_temp.smoke_as(v_mod);
    select request_id into rq from challenge_wom_deletions where competition_id = 990001;
    insert into net._http_response (id, timed_out, error_msg)
    values (rq, true, 'Timeout of 30000 ms reached');
    select x into j from jsonb_array_elements(admin_wom_deletions()) as x
     where (x ->> 'competition_id')::bigint = 990001;
    v_log := v_log || pg_temp.smoke_line(v_step,
               j ->> 'outcome' = 'no_answer' and (j ->> 'has_code')::boolean
               and j ->> 'detail' like 'Timeout%',
               coalesce(j ->> 'outcome', '?') || ': ' || coalesce(j ->> 'detail', ''));

    v_step := 'setting it aside drops the code and takes it off the list';
    perform admin_wom_deletion_set_aside(rq);
    select count(*) into n from jsonb_array_elements(admin_wom_deletions()) as x
     where (x ->> 'competition_id')::bigint = 990001;
    select count(*) into n2 from challenge_wom_deletions
     where request_id = rq and verification_code is not null;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 0 and n2 = 0,
               n || ' listed, ' || n2 || ' codes kept');

    -- ========================================================
    -- 9. The tables themselves
    -- ========================================================
    -- Everything above went through functions. A player's browser can also
    -- query tables directly, and none of these should give it anything.
    v_step := 'a player reading the challenge tables directly gets nothing';
    perform pg_temp.smoke_as(v_ann);
    select string_agg(t || ': ' || pg_temp.peek('authenticated', 'select count(*) from public.' || t), ', ')
      into s
      from unnest(array['challenge_setup', 'challenge_entries', 'challenge_entry_accounts',
                        'challenge_evidence', 'challenge_wom', 'challenge_fetch_log',
                        'challenge_wom_deletions']) as t;
    v_log := v_log || pg_temp.smoke_line(v_step, s !~ '[1-9][0-9]* rows', s);

    v_step := 'nor does a signed-out visitor, and their event list is empty';
    perform pg_temp.smoke_signed_out();
    select string_agg(t || ': ' || pg_temp.peek('anon', 'select count(*) from public.' || t), ', ')
      into s
      from unnest(array['challenge_setup', 'challenge_entries', 'challenge_wom',
                        'challenge_wom_deletions']) as t;
    v_log := v_log || pg_temp.smoke_line(v_step, s !~ '[1-9][0-9]* rows' and challenge_list() = '[]',
               s || '; list ' || challenge_list()::text);

    v_step := 'done';
  exception when others then
    v_log := v_log || E'\n\nSTOPPED at "' || v_step || '": ' || sqlerrm;
  end;

  raise exception using message =
    E'CHALLENGE SMOKE TEST -- this error is deliberate: it rolled everything back, nothing was saved.\n'
    || (select count(*) from regexp_matches(v_log, E'\nPASS', 'g')) || ' passed, '
    || (select count(*) from regexp_matches(v_log, E'\nFAIL', 'g')) || ' failed'
    || case when v_step <> 'done' then ', and it stopped early' else '' end
    || E'\n' || v_log;
end;
$smoke$;
