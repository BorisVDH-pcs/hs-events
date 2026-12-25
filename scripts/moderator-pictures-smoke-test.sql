-- Who may open a screenshot (20261225170100_moderators_see_screenshots.sql).
--
-- Asks the storage policies themselves, as the signed-in role, with a file in
-- every kind of folder. All in one transaction that is never committed: the
-- last statement raises an error on purpose, and its text is the report. Run
-- it with scripts/run-smoke-tests.sh.

begin;

create temp table smoke_log (n serial, ok boolean, line text) on commit drop;
create temp table smoke_ids (k text primary key, id uuid) on commit drop;
grant select on smoke_ids to authenticated;

create function pg_temp.id_of(p_k text) returns uuid language sql as $$
  select id from smoke_ids where k = p_k;
$$;

create function pg_temp.check_that(p_step text, p_ok boolean, p_detail text default null)
returns void language sql as $$
  insert into smoke_log (ok, line)
  values (coalesce(p_ok, false),
          case when p_ok then 'PASS  ' else 'FAIL  ' end || p_step
          || coalesce(' -- ' || p_detail, ''));
$$;

-- The kinds of file the account may open, in order.
create function pg_temp.sees(p_who text) returns text language plpgsql as $$
declare v_out text;
begin
  perform set_config('request.jwt.claims',
                     json_build_object('sub', pg_temp.id_of(p_who), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pg_temp.id_of(p_who)::text, true);
  set local role authenticated;
  select coalesce(string_agg(split_part(name, '/smoke-', 2), ' ' order by split_part(name, '/smoke-', 2)), 'nothing')
    into v_out from storage.objects where name like '%/smoke-%';
  reset role;
  return v_out;
end;
$$;

-- Whether the account may put a file there.
create function pg_temp.puts(p_who text, p_bucket text, p_name text) returns boolean language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
                     json_build_object('sub', pg_temp.id_of(p_who), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pg_temp.id_of(p_who)::text, true);
  begin
    set local role authenticated;
    insert into storage.objects (bucket_id, name) values (p_bucket, p_name);
    reset role;
    return true;
  exception when insufficient_privilege then
    reset role;
    return false;
  end;
end;
$$;

do $$
declare
  k text;
  g text; ga text; gb text; c text;
begin
  foreach k in array array['admin', 'mod_bingo', 'mod_challenge', 'mod_snakes', 'red', 'blue', 'game', 'other_game', 'challenge', 'red_team', 'blue_team'] loop
    insert into smoke_ids values (k, gen_random_uuid());
  end loop;

  insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select i.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'smoke-pic-' || i.k || '@players.hs-events.invalid', '', '{}'::jsonb,
         jsonb_build_object('display_name', 'Smoke Pic ' || i.k), now(), now()
    from smoke_ids i where i.k in ('admin', 'mod_bingo', 'mod_challenge', 'mod_snakes', 'red', 'blue');
  update profiles set is_admin = true where id = pg_temp.id_of('admin');

  insert into games (id, name, mode, grid_size)
  values (pg_temp.id_of('game'), 'Smoke pictures', 'bingo', 5),
         (pg_temp.id_of('other_game'), 'Smoke pictures snakes', 'snakes', 10),
         (pg_temp.id_of('challenge'), 'Smoke pictures challenge', 'challenge', 10);
  insert into teams (id, game_id, name, slot) values
    (pg_temp.id_of('red_team'), pg_temp.id_of('game'), 'Smoke Red', 1),
    (pg_temp.id_of('blue_team'), pg_temp.id_of('game'), 'Smoke Blue', 2);
  insert into team_members (team_id, profile_id) values
    (pg_temp.id_of('red_team'), pg_temp.id_of('red')),
    (pg_temp.id_of('blue_team'), pg_temp.id_of('blue'));

  perform set_config('request.jwt.claims',
                     json_build_object('sub', pg_temp.id_of('admin'), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pg_temp.id_of('admin')::text, true);
  perform admin_set_moderator_modes(pg_temp.id_of('mod_bingo'), array['bingo']::game_mode[]);
  perform admin_set_moderator_modes(pg_temp.id_of('mod_challenge'), array['challenge']::game_mode[]);
  perform admin_set_moderator_modes(pg_temp.id_of('mod_snakes'), array['snakes']::game_mode[]);

  g := pg_temp.id_of('game')::text; c := pg_temp.id_of('challenge')::text;
  ga := pg_temp.id_of('red_team')::text; gb := pg_temp.id_of('blue_team')::text;
  insert into storage.objects (bucket_id, name) values
    ('evidence', g || '/' || ga || '/' || gen_random_uuid() || '/smoke-tile'),
    ('evidence', 'challenge/' || c || '/' || gen_random_uuid() || '/smoke-challenge'),
    ('pet-jar',  g || '/' || ga || '/smoke-pet'),
    ('evidence', 'not-a-game/not-a-team/smoke-odd');

  perform pg_temp.check_that('a moderator of the mode opens the tile and pet pictures, not the challenge''s',
    pg_temp.sees('mod_bingo') = 'pet tile', pg_temp.sees('mod_bingo'));
  perform pg_temp.check_that('a challenge moderator opens the challenge pictures only',
    pg_temp.sees('mod_challenge') = 'challenge', pg_temp.sees('mod_challenge'));
  perform pg_temp.check_that('a moderator of another mode opens nothing',
    pg_temp.sees('mod_snakes') = 'nothing', pg_temp.sees('mod_snakes'));
  perform pg_temp.check_that('the team opens its own',
    pg_temp.sees('red') = 'pet tile', pg_temp.sees('red'));
  perform pg_temp.check_that('the other team opens nothing',
    pg_temp.sees('blue') = 'nothing', pg_temp.sees('blue'));
  perform pg_temp.check_that('an admin opens everything',
    pg_temp.sees('admin') = 'challenge odd pet tile', pg_temp.sees('admin'));

  perform pg_temp.check_that('a moderator hands in for a team of the game',
    pg_temp.puts('mod_bingo', 'evidence', g || '/' || gb || '/x/put-1')
    and pg_temp.puts('mod_bingo', 'pet-jar', g || '/' || gb || '/put-2'));
  perform pg_temp.check_that('not in a folder that is no team of that game',
    not pg_temp.puts('mod_bingo', 'evidence', g || '/' || gen_random_uuid() || '/x/put-3')
    and not pg_temp.puts('mod_snakes', 'evidence',
                         pg_temp.id_of('other_game') || '/' || gb || '/x/put-4'));
  perform pg_temp.check_that('a moderator of another mode hands in nothing',
    not pg_temp.puts('mod_snakes', 'evidence', g || '/' || gb || '/x/put-5'));
  perform pg_temp.check_that('a player still hands in only for the own team',
    pg_temp.puts('blue', 'evidence', g || '/' || gb || '/x/put-6')
    and not pg_temp.puts('blue', 'evidence', g || '/' || ga || '/x/put-7'));
end $$;

do $$
declare v_pass int; v_fail int; v_lines text;
begin
  select count(*) filter (where ok), count(*) filter (where not ok), string_agg(line, E'\n' order by n)
    into v_pass, v_fail, v_lines from smoke_log;
  raise exception E'\n% passed, % failed\n%\n\n(this error is deliberate: it rolls everything back)',
    v_pass, v_fail, v_lines;
end $$;

rollback;
