-- HS_Battleships -- XP and EHB tiles smoke test that leaves nothing behind
--
-- Paste the whole file into the Supabase SQL editor and press Run. Like the
-- other smoke tests it ALWAYS ends in an error, which rolls everything back;
-- the error text is the report. Nothing commits, so pg_net sends nothing to
-- Wise Old Man: its answers are written by hand below.
--
-- The full set of cases is in runelite-plugin/server/test/xptiles.test.mjs.
-- This one proves the same path on a real Supabase database, with the real
-- pg_net tables: a region opens, the start is read, the gains are counted,
-- and the tile finishes.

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

-- Wise Old Man answers every open request with this much Cooking XP.
create function pg_temp.smoke_answer(p_xp bigint) returns void
language sql as $$
  insert into net._http_response (id, status_code, content)
  select request_id, 200, jsonb_build_object('latestSnapshot', jsonb_build_object('data', jsonb_build_object(
           'skills', jsonb_build_object('cooking', jsonb_build_object('experience', p_xp)),
           'computed', jsonb_build_object('ehb', jsonb_build_object('value', 12.5)))))::text
    from xp_requests where handled_at is null;
$$;

do $smoke$
declare
  v_log   text := '';
  v_step  text := 'creating the throwaway accounts';
  v_admin uuid := gen_random_uuid();
  v_red   uuid := gen_random_uuid();
  g1 uuid; red uuid; t1 uuid;
  res jsonb; n int; k int; s text;
begin
  begin
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
           u.email, '', '{}'::jsonb, jsonb_build_object('display_name', u.name), now(), now()
      from (values (v_admin, 'smoke-xp-admin@players.hs-battleships.invalid', 'Smoke Organiser'),
                   (v_red,   'smoke-xp-red@players.hs-battleships.invalid',   'Smoke Red')) as u(id, email, name);
    update profiles set is_admin = true where id = v_admin;
    insert into profile_accounts (profile_id, rsn, is_primary) values (v_red, 'Smoke Xp', true);

    v_step := 'a tile is told to count 1M Cooking XP';
    perform pg_temp.smoke_as(v_admin);
    g1 := admin_new_game('Smoke XP', 'regions', array['Red'], 3::smallint, now() + interval '1 day');
    select id into red from teams where game_id = g1;
    for k in 1 .. 11 loop
      perform admin_set_tile(g1, ((k - 1) * 10 + 1)::smallint, 1::smallint, jsonb_build_object('name', 'Smoke ' || k, 'amount', 2));
    end loop;
    select id into t1 from tiles where game_id = g1 and position = 1;
    perform admin_set_tile_counter(g1, t1, 'cooking', 1000000);
    perform admin_set_member(red, v_red, 'captain');
    perform start_game(g1);
    v_log := v_log || pg_temp.smoke_line(v_step, (select wom_target from tiles where id = t1) = 1000000, null);

    v_step := 'opening the region asks for the player''s figures';
    perform pg_temp.smoke_as(v_red);
    perform regions_pick(g1, 'misthalin');
    select count(*) into n from xp_requests where team_id = red and handled_at is null;
    v_log := v_log || pg_temp.smoke_line(v_step, n = 1, n || ' asked');

    v_step := 'the first answer is the start';
    perform pg_temp.smoke_answer(5000000);
    res := regions_xp(g1);
    v_log := v_log || pg_temp.smoke_line(v_step, (res #>> '{tiles,0,gained}')::numeric = 0
               and (res #>> '{tiles,0,waiting}')::int = 0, res::text);

    v_step := 'and the next one a gain, which finishes the tile';
    update xp_accounts set read_at = now() - interval '3 hours' where team_id = red;
    perform xp_clock();
    perform pg_temp.smoke_answer(6000000);
    perform xp_clock();
    select status::text into s from tile_claims where tile_id = t1 and team_id = red;
    v_log := v_log || pg_temp.smoke_line(v_step, s = 'completed', coalesce(s, 'not opened'));

    v_step := 'the organiser''s list';
    perform pg_temp.smoke_as(v_admin);
    res := admin_xp_tiles(g1);
    v_log := v_log || pg_temp.smoke_line(v_step, (res #>> '{tiles,0,teams,0,done}')::boolean
               and jsonb_array_length(res -> 'problems') = 0, res::text);

    v_step := 'done';
  exception when others then
    v_log := v_log || E'\n\nSTOPPED at "' || v_step || '": ' || sqlerrm;
  end;

  raise exception using message =
    E'XP TILES SMOKE TEST -- this error is deliberate: it rolled everything back, nothing was saved.\n'
    || (select count(*) from regexp_matches(v_log, E'\nPASS', 'g')) || ' passed, '
    || (select count(*) from regexp_matches(v_log, E'\nFAIL', 'g')) || ' failed'
    || case when v_step <> 'done' then ', and it stopped early' else '' end
    || E'\n' || v_log;
end;
$smoke$;
