-- Moderators off and on again: scripts/moderators-off.sql and moderators-on.sql.
--
-- Runs both files for real between checks, all in one transaction that is
-- never committed: the last statement raises an error on purpose, and the text
-- of that error is the report. Needs psql (it includes the two files), so run
-- it with scripts/run-smoke-tests.sh rather than in the SQL editor.
--
-- What it covers:
--   1. a moderator of every mode can run each mode and manage a game of it;
--   2. off: they can do neither, for any mode, and an organiser function
--      refuses them; an admin still can; running it twice loses nothing;
--   3. on: every grant is back exactly as it was;
--   4. nothing but the known gates reads moderator_modes. If this fails, a new
--      function takes a moderator's rights straight from the table: use
--      may_manage_game() or may_run_mode() in it instead.

begin;

create temp table smoke_log (n serial, ok boolean, line text) on commit drop;
create temp table smoke_who (admin uuid, mod uuid) on commit drop;
create temp table smoke_games (id uuid, mode game_mode) on commit drop;
create temp table smoke_before on commit drop as select * from moderator_modes where false;

create function pg_temp.smoke_as(p_id uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
                     json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_id::text, true);
end;
$$;

create function pg_temp.check_that(p_step text, p_ok boolean, p_detail text default null)
returns void language sql as $$
  insert into smoke_log (ok, line)
  values (coalesce(p_ok, false),
          case when p_ok then 'PASS  ' else 'FAIL  ' end || p_step
          || coalesce(' -- ' || p_detail, ''));
$$;

-- How many modes and games the account in smoke_as may run, as 'modes/games'.
create function pg_temp.reach() returns text language sql as $$
  select (select count(*) from unnest(enum_range(null::game_mode)) m where may_run_mode(m))
         || '/' || (select count(*) from smoke_games where may_manage_game(id));
$$;

do $$
declare
  v_admin uuid := gen_random_uuid();
  v_mod   uuid := gen_random_uuid();
  v_all   int  := cardinality(enum_range(null::game_mode));
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         u.email, '', '{}'::jsonb, jsonb_build_object('display_name', u.name), now(), now()
    from (values (v_admin, 'smoke-off-admin@players.hs-events.invalid', 'Smoke Off Admin'),
                 (v_mod,   'smoke-off-mod@players.hs-events.invalid',   'Smoke Off Mod')
         ) as u(id, email, name);
  update profiles set is_admin = true where id = v_admin;
  insert into smoke_who values (v_admin, v_mod);

  with made as (
    insert into games (name, mode, grid_size)
    select 'Smoke off ' || m, m, case m when 'territory' then 8 else 10 end
      from unnest(enum_range(null::game_mode)) m
    returning id, mode)
  insert into smoke_games select id, mode from made;

  perform pg_temp.smoke_as(v_admin);
  perform admin_set_moderator_modes(v_mod, enum_range(null::game_mode));
  insert into smoke_before select * from moderator_modes;

  perform pg_temp.smoke_as(v_mod);
  perform pg_temp.check_that('a moderator of every mode runs every mode and game',
    pg_temp.reach() = v_all || '/' || v_all and is_moderator()
    and cardinality(my_moderator_modes()) = v_all, pg_temp.reach());
end $$;

\ir moderators-off.sql
\ir moderators-off.sql

do $$
declare
  w     smoke_who%rowtype;
  v_all int := cardinality(enum_range(null::game_mode));
  v_err text;
  v_txt text;
  n     int;
begin
  select * into w from smoke_who;

  perform pg_temp.smoke_as(w.mod);
  perform pg_temp.check_that('switched off, they run no mode and no game', pg_temp.reach() = '0/0', pg_temp.reach());
  perform pg_temp.check_that('...and get no console',
    not is_moderator() and cardinality(my_moderator_modes()) = 0);
  begin
    perform admin_set_game_hidden((select id from smoke_games where mode = 'bingo'), true);
    v_err := 'it was allowed';
  exception when others then v_err := sqlerrm;
  end;
  perform pg_temp.check_that('...and an organiser function refuses them', v_err ilike '%not your game%', v_err);

  perform pg_temp.smoke_as(w.admin);
  perform pg_temp.check_that('an admin still runs everything', pg_temp.reach() = v_all || '/' || v_all, pg_temp.reach());

  select count(*) into n from moderator_modes_off;
  perform pg_temp.check_that('running it twice keeps every grant set aside',
    n = (select count(*) from smoke_before), n || ' kept');
  perform pg_temp.check_that('the browser cannot read what was set aside',
    not has_table_privilege('anon', 'moderator_modes_off', 'select')
    and not has_table_privilege('authenticated', 'moderator_modes_off', 'select')
    and (select relrowsecurity from pg_class where oid = 'moderator_modes_off'::regclass));

  select string_agg(p.proname, ', ' order by p.proname) into v_txt
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosrc ~ 'moderator_modes\M'
     and p.proname not in ('is_moderator', 'may_run_mode', 'may_manage_game',
                           'my_moderator_modes', 'admin_set_moderator_modes', 'admin_list_moderators');
  perform pg_temp.check_that('only the known gates read moderator_modes', v_txt is null, v_txt);
  select string_agg(policyname, ', ') into v_txt from pg_policies
   where coalesce(qual, '') || ' ' || coalesce(with_check, '') ~ '\mmoderator_modes\M';
  perform pg_temp.check_that('...and no table rule does', v_txt is null, v_txt);
end $$;

\ir moderators-on.sql

do $$
declare
  w      smoke_who%rowtype;
  v_all  int := cardinality(enum_range(null::game_mode));
  n      int;
  v_log  text;
  v_pass int;
  v_fail int;
begin
  select * into w from smoke_who;
  perform pg_temp.smoke_as(w.mod);
  perform pg_temp.check_that('switched on again, they run everything they did',
    pg_temp.reach() = v_all || '/' || v_all, pg_temp.reach());
  select count(*) into n from (
    (select * from moderator_modes except select * from smoke_before)
    union all
    (select * from smoke_before except select * from moderator_modes)) d;
  perform pg_temp.check_that('every grant is back exactly as it was', n = 0, n || ' differences');
  perform pg_temp.check_that('nothing is left set aside', to_regclass('public.moderator_modes_off') is null);

  select string_agg(line, E'\n' order by smoke_log.n), count(*) filter (where ok), count(*) filter (where not ok)
    into v_log, v_pass, v_fail from smoke_log;
  raise exception E'\n%\n\nEverything was rolled back; this error is deliberate.\n%',
    v_pass || ' passed, ' || v_fail || ' failed', v_log;
end $$;
