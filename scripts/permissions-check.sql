-- HS Events -- permission check: who can call and read what
--
-- READ-ONLY. It looks at the database's own catalogue and changes nothing.
--
-- CI runs it on a throwaway database after every migration
-- (.github/workflows/db-test.yml). It can also be pasted into the Supabase SQL
-- editor to check the LIVE database, which is the only place something made
-- there by hand would show up -- like the backup table of tile answers in
-- 20260906200000_lock_down_stray_tables.sql.
--
-- It passes with a NOTICE that says how much it looked at. It fails with ONE
-- error that lists every problem and the statement that fixes it.
--
-- The rules, and the incident each one comes from:
--
--   1. No organiser function (admin_*) can be called by signed-out visitors.
--      20260913104751_drop_tile_tags dropped and recreated two of them without
--      `revoke ... from public, anon`, and Supabase's defaults let anon call a
--      new function. Fixed on 1 October by 20261001200000. Only the
--      `is_admin()` check inside them stood in the way for 18 days.
--   2. Nothing that runs with full database rights (security definer) can be
--      called by signed-out visitors, unless it is a trigger function, which
--      Postgres never lets anyone call directly. The same mistake on a
--      function not named admin_*.
--   3. Every security definer function pins its search_path. Without it, a
--      caller who can create a function earlier on the path gets theirs run
--      with full rights instead. (20260910064435_harden_internal_functions)
--   4. Every table in `public` has row-level security on. With it off, the
--      API hands the whole table to anyone. (20260906200000)
--   5. Every view in `public` that players can read applies the READER's
--      permissions (security_invoker). A view that does not reads as its
--      owner and walks straight past row-level security. (0011)
--   6. No storage bucket is public: screenshots are for an organiser and the
--      player's own team only.

do $check$
declare
  -- Security definer functions that signed-out visitors ARE meant to call.
  -- There are none. Add one only on purpose, as it appears in the error
  -- (e.g. 'public_scoreboard(uuid)'), with a comment saying why.
  v_anon_definer_allowed text[] := array[]::text[];

  v_problems text[] := '{}';
  r record;
  n_admin int;
  n_definer int;
  n_tables int;
  n_views int;
  n_buckets int := 0;
begin
  -- 1. admin_* closed to signed-out visitors
  for r in
    select p.oid::regprocedure::text as fn
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname like 'admin\_%'
       and has_function_privilege('anon', p.oid, 'EXECUTE')
     order by 1
  loop
    v_problems := v_problems || format(
      '[1] Organiser function %s can be called by signed-out visitors. Fix: revoke execute on function %s from public, anon;',
      r.fn, r.fn);
  end loop;

  -- 2. no security definer function callable by signed-out visitors
  for r in
    select p.oid::regprocedure::text as fn
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prosecdef
       and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
       and p.proname not like 'admin\_%'          -- already reported by rule 1
       and has_function_privilege('anon', p.oid, 'EXECUTE')
       and not (p.oid::regprocedure::text = any (v_anon_definer_allowed))
     order by 1
  loop
    v_problems := v_problems || format(
      '[2] %s runs with full database rights and can be called by signed-out visitors. Fix: revoke execute on function %s from public, anon; (or, if visitors are meant to call it, add it to v_anon_definer_allowed in scripts/permissions-check.sql)',
      r.fn, r.fn);
  end loop;

  -- 3. every security definer function pins its search_path
  for r in
    select p.oid::regprocedure::text as fn
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prosecdef
       and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c
                        where c like 'search\_path=%')
     order by 1
  loop
    v_problems := v_problems || format(
      '[3] %s runs with full database rights but does not pin its search_path. Fix: add "set search_path = public" to the function (or alter function %s set search_path = public;)',
      r.fn, r.fn);
  end loop;

  -- 4. row-level security on every table
  for r in
    select c.relname
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind in ('r', 'p')
       and not c.relrowsecurity
     order by 1
  loop
    v_problems := v_problems || format(
      '[4] Table public.%I has row-level security OFF, so the API serves every row to anyone. Fix: alter table public.%I enable row level security;',
      r.relname, r.relname);
  end loop;

  -- 5. views read with the reader's permissions; no readable materialized views
  for r in
    select c.relname, c.relkind
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind in ('v', 'm')
       and (has_table_privilege('anon', c.oid, 'SELECT')
            or has_table_privilege('authenticated', c.oid, 'SELECT'))
       and (c.relkind = 'm'
            or not exists (select 1 from unnest(coalesce(c.reloptions, '{}')) o
                            where lower(o) in ('security_invoker=true',
                                               'security_invoker=on',
                                               'security_invoker=1')))
     order by 1
  loop
    if r.relkind = 'm' then
      v_problems := v_problems || format(
        '[5] Materialized view public.%I can be read by players, and a materialized view cannot have row-level security. Fix: revoke select on public.%I from anon, authenticated;',
        r.relname, r.relname);
    else
      v_problems := v_problems || format(
        '[5] View public.%I reads with its owner''s rights, past row-level security. Fix: alter view public.%I set (security_invoker = true);',
        r.relname, r.relname);
    end if;
  end loop;

  -- 6. no public storage bucket
  if to_regclass('storage.buckets') is not null then
    execute 'select count(*) from storage.buckets' into n_buckets;
    for r in execute 'select id from storage.buckets where public order by id' loop
      v_problems := v_problems || format(
        '[6] Storage bucket %L is public: anyone with a file''s path can open it. Fix: update storage.buckets set public = false where id = %L;',
        r.id, r.id);
    end loop;
  end if;

  if cardinality(v_problems) > 0 then
    raise exception using message =
      format(E'PERMISSION CHECK FAILED -- %s problem(s):\n\n%s',
             cardinality(v_problems), array_to_string(v_problems, E'\n\n'));
  end if;

  select count(*) filter (where p.proname like 'admin\_%'),
         count(*) filter (where p.prosecdef)
    into n_admin, n_definer
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public';
  select count(*) filter (where c.relkind in ('r', 'p')),
         count(*) filter (where c.relkind in ('v', 'm'))
    into n_tables, n_views
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public';

  raise notice 'PERMISSION CHECK PASSED: % organiser functions closed to signed-out visitors; % full-rights functions with a pinned search_path, none callable by signed-out visitors but triggers; % tables with row-level security; % view(s) checked; % storage bucket(s), none public.',
    n_admin, n_definer, n_tables, n_views, n_buckets;
end;
$check$;
