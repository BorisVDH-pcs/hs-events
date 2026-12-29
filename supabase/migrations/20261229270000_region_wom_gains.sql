-- ============================================================
-- Region Bingo: XP and EHB per team in the standings
-- ============================================================
--
-- What every team gained since the start, for everyone to see, next to the
-- points. It scores nothing. The numbers are those of the game's Wise Old Man
-- competition (20261229260000): one request every ten minutes brings every
-- account's gains, and they are added up here per team.
--
-- ONLY TOTAL XP AND EHB. A boss or a single skill that the organiser follows
-- over there would give away what the tasks are.

alter table region_wom
  add column gains    jsonb,        -- as regions_state sends it
  add column gains_at timestamptz;  -- when it was last asked for

-- Which account counts for which team. An account is in one team only. Taken out
-- of region_wom_want, which used to be the only one asking.
create function region_wom_accounts(p_game_id uuid) returns table (team_id uuid, k text, rsn text)
language sql stable security definer set search_path = public as $$
  select distinct on (rsn_key(n.rsn)) te.id, rsn_key(n.rsn), btrim(n.rsn)
    from teams te
    join team_members m on m.team_id = te.id
    join profiles p on p.id = m.profile_id
    cross join lateral (
      select a.rsn from profile_accounts a where a.profile_id = p.id
      union all select p.rsn) n
    join region_wom w on w.game_id = te.game_id
   where te.game_id = p_game_id
     and rsn_key(n.rsn) ~ '^[a-z0-9 -]{1,12}$'
     and not (rsn_key(n.rsn) = any (w.skipped))
   order by rsn_key(n.rsn), te.slot, m.joined_at, n.rsn;
$$;

create or replace function region_wom_want(p_game_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with acc as (
    select * from region_wom_accounts(p_game_id)
  ), named as (
    -- 30 characters at most, and no two alike.
    select te.id, te.slot, left(btrim(regexp_replace(te.name, '\s+', ' ', 'g')), 30) as name
      from teams te where te.game_id = p_game_id and exists (select 1 from acc where acc.team_id = te.id)
  ), one as (
    select n.id, n.slot,
           case when n.name = '' or row_number() over (partition by lower(n.name) order by n.slot) > 1
                then btrim(left(n.name, 25) || ' ' || n.slot) else n.name end as name
      from named n
  )
  select jsonb_build_object(
           'title', coalesce(nullif(left(btrim(g.name), 50), ''), 'Region Bingo'),
           'metrics', to_jsonb(w.metrics),
           'endsAt', coalesce(region_wom_time(g.ends_at), w.sent ->> 'endsAt'),
           'teams', coalesce((
             select jsonb_agg(jsonb_build_object('name', o.name, 'participants',
                      (select jsonb_agg(acc.rsn order by acc.k) from acc where acc.team_id = o.id)) order by o.slot)
               from one o), '[]'::jsonb))
    from games g join region_wom w on w.game_id = g.id
   where g.id = p_game_id;
$$;

-- A competition as Wise Old Man sends it -> regions_state's `gains`. Null when
-- it is not one. An account it has not read yet has gained nothing.
create function region_wom_sum(p_game_id uuid, p_body jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  with one as (
    -- Their names have a space where ours may have a hyphen.
    select a.team_id, d.value ->> 'metric' as metric,
           greatest(coalesce((d.value #>> '{values,gained}')::numeric, 0), 0) as gained
      from jsonb_array_elements(p_body -> 'participations') p
      join region_wom_accounts(p_game_id) a
        on replace(a.k, '-', ' ') = replace(rsn_key(p.value #>> '{player,username}'), '-', ' ')
      cross join lateral jsonb_array_elements(p.value -> 'deltas') d
  )
  select jsonb_build_object(
           -- When Wise Old Man last heard of any of these players.
           'read_at', (select max((p.value ->> 'updatedAt')::timestamptz) from jsonb_array_elements(p_body -> 'participations') p),
           'metrics', m.list,
           'teams', (select jsonb_agg(jsonb_build_object(
                              'team_id', te.id,
                              'overall', (select coalesce(sum(gained), 0) from one where one.team_id = te.id and metric = 'overall'),
                              'ehb', (select round(coalesce(sum(gained), 0), 2) from one where one.team_id = te.id and metric = 'ehb'))
                              order by te.slot)
                       from teams te where te.game_id = p_game_id))
    from (select jsonb_agg(x order by i) as list
            from unnest(array['overall', 'ehb']) with ordinality as t(x, i)
           where exists (select 1 from one where metric = x)) m
   where m.list is not null;
$$;

-- Every ten minutes while the game runs, and for an hour after it.
create function region_wom_read(p_game_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  g       games%rowtype;
  w       region_wom%rowtype;
  v_now   timestamptz := clock_timestamp();
  v_gains jsonb;
  r       record;
begin
  select * into g from games where id = p_game_id;
  select * into w from region_wom where game_id = p_game_id for update skip locked;
  if not found or w.competition_id is null
     or v_now < w.made_at + interval '3 minutes'   -- it starts, and reads everybody, first
     or v_now < w.gains_at + interval '10 minutes'
     or (g.status = 'finished' and w.gains_at > g.ended_at + interval '1 hour')
     or not (w.metrics && array['overall', 'ehb']) then return; end if;

  select * into r from region_wom_call('GET', '/competitions/' || w.competition_id, null);
  if r.status = 200 then
    begin
      v_gains := region_wom_sum(p_game_id, r.body);
    exception when others then
      raise warning 'region wom gains: %', sqlerrm;
    end;
  end if;
  -- No answer: the last numbers stay, with their time.
  update region_wom set gains_at = v_now, gains = coalesce(v_gains, gains) where game_id = p_game_id;
end;
$$;

create or replace function region_wom_clock() returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in
    select g.id, g.name from games g
     where g.mode = 'regions'
       and (g.status = 'active'
            or (g.status = 'finished' and g.ended_at > now() - interval '2 days'
                and exists (select 1 from region_wom w where w.game_id = g.id and w.competition_id is not null)))
  loop
    begin
      perform region_wom_tick(r.id);
    exception when others then
      raise warning 'region wom: % (%): %', r.name, r.id, sqlerrm;
    end;
    begin
      perform region_wom_read(r.id);
    exception when others then
      raise warning 'region wom gains: % (%): %', r.name, r.id, sqlerrm;
    end;
  end loop;
end;
$$;

create or replace function region_wom_clear(p_game_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform challenge_wom_destroy(p_game_id);
  update region_wom
     set competition_id = null, verification_code = null, made_at = null, sent = null, refreshed_at = null,
         skipped = '{}', problem = null, fails = 0, retry_at = null, stopped = null, gains = null, gains_at = null
   where game_id = p_game_id;
end;
$$;

do $patch$
declare
  v_def text := replace(pg_get_functiondef('regions_state(uuid,uuid)'::regprocedure), E'\r', '');
  v_old constant text := $o$from region_wom w where w.game_id = p_game_id and w.competition_id is not null),$o$;
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'nothing patched -- regions_state is not as expected';
  end if;
  execute replace(v_def, v_old, v_old || $n$
    -- What each team gained since the start: total XP and EHB, never a boss.
    'gains',       (select w.gains from region_wom w where w.game_id = p_game_id and w.competition_id is not null),$n$);
end;
$patch$;

revoke execute on function region_wom_accounts(uuid)                       from public, anon, authenticated;
revoke execute on function region_wom_want(uuid)                           from public, anon, authenticated;
revoke execute on function region_wom_sum(uuid, jsonb)                     from public, anon, authenticated;
revoke execute on function region_wom_read(uuid)                           from public, anon, authenticated;
revoke execute on function region_wom_clock()                              from public, anon, authenticated;
revoke execute on function region_wom_clear(uuid)                          from public, anon, authenticated;
