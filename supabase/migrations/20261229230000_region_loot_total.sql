-- HS_Battleships -- Region Bingo: the GP tiles of a region share one total
--
-- "20M in loot", "50M in loot", "90M in loot" are steps on one ladder: what a
-- team gained for the last has done the ones below it. Where the organiser
-- turns this on for a region (region_loot):
--
--   * every GP tile there (completion 'value') is measured against everything
--     the team handed in on any of them, so it does not matter on which;
--   * a tile finishes the moment the total reaches it;
--   * with `dink_min` set, Dink's loot counts too: every stack in a drop worth
--     at least that much, at the price Dink sends. One screenshot is one row,
--     and an organiser takes it back like any other.
--
-- Money is in tenths of a million, as in 20260913040000_value_in_tenths.sql.
--
-- A drop goes to the GP tile with the highest target that is still open: that
-- one closes last, so two drops at once never find it closed between them.

create table region_loot (
  game_id  uuid not null references games(id) on delete cascade,
  region   text not null references territory_regions(key),
  -- The least a stack must be worth for Dink's report to count. Null: by hand only.
  dink_min int check (dink_min between 1 and 10000),
  primary key (game_id, region)
);
comment on table region_loot is
  'Region Bingo: regions whose GP tiles share one total per team, and whether Dink adds to it.';
alter table region_loot enable row level security;

-- ============================================================
-- 1. The total
-- ============================================================

create function loot_total(p_game_id uuid, p_region text, p_team_id uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(sum(e.points), 0)
    from tiles t
    join tile_claims c on c.tile_id = t.id and c.team_id = p_team_id
    join tile_evidence e on e.claim_id = c.id
   where t.game_id = p_game_id and t.completion = 'value' and regions_region_at(t.position) = p_region;
$$;

-- The shared total a claim is measured against, or null when its tile stands alone.
create function loot_claim_total(p_claim_id uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select loot_total(l.game_id, l.region, c.team_id)
    from tile_claims c
    join tiles t on t.id = c.tile_id and t.completion = 'value'
    join region_loot l on l.game_id = t.game_id and l.region = regions_region_at(t.position)
   where c.id = p_claim_id;
$$;

-- One team's total at a time. Taken before any claim is locked, so that two
-- screenshots on two tiles of one total wait for each other, and neither is
-- added up without the other.
create function loot_lock(p_claim_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('loot:' || c.team_id || ':' || l.region, 0))
     from tile_claims c
     join tiles t on t.id = c.tile_id and t.completion = 'value'
     join region_loot l on l.game_id = t.game_id and l.region = regions_region_at(t.position)
    where c.id = p_claim_id;
end;
$$;

-- Finishes every tile the total has reached, the smallest first.
create function loot_complete(p_game_id uuid, p_region text, p_team_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  r       record;
  v_claim uuid;
  v_total bigint := loot_total(p_game_id, p_region, p_team_id);
  v_n     int := 0;
begin
  for r in
    select t.id from tiles t
     where t.game_id = p_game_id and t.completion = 'value' and regions_region_at(t.position) = p_region
       and v_total >= coalesce(t.required_evidence, 1)
       and not exists (select 1 from tile_claims c
                        where c.team_id = p_team_id and c.tile_id = t.id and c.status = 'completed')
     order by t.required_evidence, t.position
  loop
    insert into tile_claims (team_id, tile_id) values (p_team_id, r.id)
    on conflict (team_id, tile_id) do nothing;
    select id into v_claim from tile_claims where team_id = p_team_id and tile_id = r.id;
    perform complete_regions_tile(v_claim);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

create function loot_complete_with(p_claim_id uuid) returns void
language sql security definer set search_path = public as $$
  select loot_complete(l.game_id, l.region, c.team_id)
    from tile_claims c
    join tiles t on t.id = c.tile_id and t.completion = 'value'
    join region_loot l on l.game_id = t.game_id and l.region = regions_region_at(t.position)
   where c.id = p_claim_id;
$$;

-- A screenshot was taken back: the other tiles of the same total that no
-- longer reach their target are open again. Answers how many.
create function loot_reopen_others(p_claim_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  update tile_claims o
     set status = 'active', fired_by = null, fired_at = null
    from tile_claims c
    join tiles t on t.id = c.tile_id and t.completion = 'value'
    join region_loot l on l.game_id = t.game_id and l.region = regions_region_at(t.position)
    join tiles s on s.game_id = t.game_id and s.completion = 'value'
                and regions_region_at(s.position) = l.region and s.id <> t.id
   where c.id = p_claim_id and o.team_id = c.team_id and o.tile_id = s.id
     and o.status = 'completed' and not o.completed_early
     and not claim_is_complete(o.id);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- ============================================================
-- 2. Handing in and taking back
-- ============================================================

create function pg_temp.loot_patch(p_fn text, p_old text, p_new text) returns void
language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r', '');
  v_n   int  := (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old);
begin
  if v_n <> 1 then
    raise exception 'loot_patch: % matched % times, expected once: %', p_fn, v_n, left(p_old, 60);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

select pg_temp.loot_patch('claim_is_complete(uuid)',
$o$  v_required := coalesce(v_tile.required_evidence, 1);$o$,
$n$  v_required := coalesce(v_tile.required_evidence, 1);

  -- GP tiles that share one total (region_loot).
  if v_tile.completion = 'value' then
    v_points := loot_claim_total(p_claim_id);
    if v_points is not null then return v_points >= v_required; end if;
  end if;$n$);

select pg_temp.loot_patch('claim_progress(uuid)',
$o$    from tile_evidence where claim_id = p_claim_id;

  return jsonb_build_object($o$,
$n$    from tile_evidence where claim_id = p_claim_id;
  if v_rule = 'value' then
    v_have := coalesce(loot_claim_total(p_claim_id), v_have);
  end if;

  return jsonb_build_object($n$);

select pg_temp.loot_patch('add_evidence(uuid,text,text,uuid,integer)',
$o$  select * into v_claim from tile_claims where id = p_claim_id for update;$o$,
$n$  perform loot_lock(p_claim_id);
  select * into v_claim from tile_claims where id = p_claim_id for update;$n$);
select pg_temp.loot_patch('add_evidence(uuid,text,text,uuid,integer)',
$o$  v_will_fire := claim_is_complete(p_claim_id);$o$,
$n$  v_points    := coalesce(loot_claim_total(p_claim_id), v_points);
  v_will_fire := claim_is_complete(p_claim_id);$n$);
select pg_temp.loot_patch('add_evidence(uuid,text,text,uuid,integer)',
$o$  if v_will_fire then
    if v_snakes then$o$,
$n$  if v_game.mode = 'regions' then
    perform loot_complete_with(p_claim_id);
  end if;

  if v_will_fire then
    if v_snakes then$n$);

select pg_temp.loot_patch('admin_revoke_evidence(uuid,boolean)',
$o$  v_effect    text;
begin$o$,
$n$  v_effect    text;
  v_also      int := 0;
begin$n$);
select pg_temp.loot_patch('admin_revoke_evidence(uuid,boolean)',
$o$  select * into v_claim from tile_claims where id = v_ev.claim_id for update;$o$,
$n$  perform loot_lock(v_ev.claim_id);
  select * into v_claim from tile_claims where id = v_ev.claim_id for update;$n$);
select pg_temp.loot_patch('admin_revoke_evidence(uuid,boolean)',
$o$      if v_was_done and not v_still then
        v_undone := true;$o$,
$n$      if v_game.mode = 'regions' then
        v_points := coalesce(loot_claim_total(v_claim.id), v_points);
        v_also   := loot_reopen_others(v_claim.id);
        -- Otherwise the check below does it, for all of them at once.
        if v_also > 0 and (v_still or not v_was_done) then
          v_win_moved := coalesce(regions_after_uncomplete(v_game.id) = 'winner_changed', false);
        end if;
      end if;

      if v_was_done and not v_still then
        v_undone := true;$n$);
select pg_temp.loot_patch('admin_revoke_evidence(uuid,boolean)',
$o$        'uncompleted',       v_undone,
        'was_fired',         false,$o$,
$n$        'uncompleted',       v_undone,
        'also_uncompleted',  v_also,
        'was_fired',         false,$n$);
select pg_temp.loot_patch('admin_revoke_evidence(uuid,boolean)',
$o$                'uncompleted',       v_undone,
                'unfired',           false,$o$,
$n$                'uncompleted',       v_undone,
                'also_uncompleted',  v_also,
                'unfired',           false,$n$);

-- ============================================================
-- 3. Dink
-- ============================================================
-- Called by the intake function with the player's token, like plugin_match,
-- plugin_open and plugin_submit (20261121120100_plugin_drops.sql).

-- Where the caller's loot goes now: one tile for each total Dink may add to.
create function plugin_loot_tiles()
returns table (game_id uuid, team_id uuid, tile_id uuid, dink_min int)
language plpgsql stable security definer set search_path = public as $$
declare
  v_game uuid;
  v_team uuid;
begin
  -- What a team may work on comes from tiles_for_team, as in plugin_wanted, so
  -- the rules on opened regions stay in one place. The clock is add_evidence's.
  for v_game in
    select g.id from games g
     where g.status = 'active' and g.plugin_drops and g.mode = 'regions'
       and exists (select 1 from region_loot l where l.game_id = g.id and l.dink_min is not null)
  loop
    v_team := my_team_in_game(v_game);
    continue when v_team is null;
    return query
      select distinct on (l.region) v_game, v_team, t.id, l.dink_min
        from tiles_for_team(v_game, v_team) t
        join region_loot l on l.game_id = v_game and l.dink_min is not null
                          and l.region = regions_region_at(t."position"::int)
       where t.revealed and t.completion::text = 'value'
         and t.claim_status is distinct from 'completed'
       order by l.region, t.required_evidence desc, t."position";
  end loop;
end;
$$;

-- What a drop adds: every stack worth at least `p_min`, in tenths of a million,
-- and never more than one screenshot may count for. `value` is in GP.
create function loot_amount(p_items jsonb, p_min int) returns int
language sql immutable set search_path = public as $$
  select least(10000, floor(coalesce(sum(v) filter (where v >= p_min * 100000::numeric), 0) / 100000))::int
    from (select case when jsonb_typeof(i -> 'value') = 'number' then (i ->> 'value')::numeric end as v
            from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end) i) x;
$$;

create function plugin_loot_match(p_token text, p_rsn text, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me uuid := plugin_as(p_token);
begin
  if not plugin_rsn_ok(p_rsn) then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('tile_id', w.tile_id, 'amount', loot_amount(p_items, w.dink_min)))
      from plugin_loot_tiles() w where loot_amount(p_items, w.dink_min) > 0), '[]'::jsonb);
end;
$$;

create function plugin_loot_open(p_token text, p_rsn text, p_tile_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me    uuid := plugin_as(p_token);
  v       record;
  v_claim uuid;
begin
  select * into v from plugin_loot_tiles() w where w.tile_id = p_tile_id;
  if v.tile_id is null or not plugin_rsn_ok(p_rsn) then
    raise exception 'That drop does not count for an open tile';
  end if;
  v_claim := regions_open_tile(p_tile_id);
  return jsonb_build_object('claim_id', v_claim,
    'path_prefix', v.game_id || '/' || v.team_id || '/' || v_claim || '/');
end;
$$;

create function plugin_loot_submit(p_token text, p_rsn text, p_tile_id uuid, p_items jsonb,
                                   p_storage_path text, p_detail jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me     uuid := plugin_as(p_token);
  v_dedupe text := nullif(btrim(coalesce(p_detail ->> 'dedupe', '')), '');
  v        record;
  v_amount int;
  v_claim  uuid;
  v_result jsonb;
  v_ev     uuid;
begin
  if v_dedupe is null then raise exception 'A submission needs a dedupe key'; end if;

  -- Sent twice: counted once. As in plugin_submit.
  perform pg_advisory_xact_lock(hashtextextended(v_me::text || ':' || v_dedupe, 0));
  select l.result into v_result
    from plugin_intake_log l where l.profile_id = v_me and l.dedupe_key = v_dedupe;
  if found then
    return coalesce(v_result, '{}'::jsonb) || jsonb_build_object('duplicate', true);
  end if;

  select * into v from plugin_loot_tiles() w where w.tile_id = p_tile_id;
  v_amount := loot_amount(p_items, v.dink_min);
  if v.tile_id is null or coalesce(v_amount, 0) < 1 or not plugin_rsn_ok(p_rsn) then
    raise exception 'That drop does not count for an open tile';
  end if;
  v_claim := regions_open_tile(p_tile_id);

  perform set_config('hs.evidence_source', 'dink', true);
  perform set_config('hs.evidence_detail', (coalesce(p_detail, '{}'::jsonb) - 'dedupe')::text, true);
  v_result := add_evidence(v_claim, p_storage_path, null, null, v_amount);
  perform set_config('hs.evidence_source', '', true);
  perform set_config('hs.evidence_detail', '', true);

  select e.id into v_ev from tile_evidence e where e.claim_id = v_claim and e.storage_path = p_storage_path;
  insert into plugin_intake_log (profile_id, source, dedupe_key, tile_id, evidence_id, result)
  values (v_me, 'dink', v_dedupe, p_tile_id, v_ev, v_result);
  return v_result || jsonb_build_object('duplicate', false);
end;
$$;

-- ============================================================
-- 4. What the players see: beside the XP and EHB tiles, in GP
-- ============================================================

create function loot_counters(p_game_id uuid, p_team_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'tile_id', t.id, 'metric', 'gp', 'region', l.region, 'dink_min', l.dink_min * 100000::bigint,
           'target', coalesce(t.required_evidence, 1) * 100000::bigint,
           'gained', loot_total(p_game_id, l.region, p_team_id) * 100000, 'waiting', 0,
           'players', coalesce((
             select jsonb_agg(jsonb_build_object('name', g.name, 'gained', g.points * 100000::bigint)
                              order by g.points desc, g.name)
               from (select e.uploaded_by_name as name, sum(e.points) as points
                       from tiles s
                       join tile_claims c on c.tile_id = s.id and c.team_id = p_team_id
                       join tile_evidence e on e.claim_id = c.id
                      where s.game_id = p_game_id and s.completion = 'value'
                        and regions_region_at(s.position) = l.region
                      group by 1) g), '[]'::jsonb)) order by t.position), '[]'::jsonb)
    from region_loot l
    join region_unlocks u on u.game_id = l.game_id and u.region = l.region and u.team_id = p_team_id
    join tiles t on t.game_id = l.game_id and t.completion = 'value' and regions_region_at(t.position) = l.region
   where l.game_id = p_game_id;
$$;

select pg_temp.loot_patch('regions_xp(uuid)',
$o$       where x.team_id = v_team), '[]'::jsonb),$o$,
$n$       where x.team_id = v_team), '[]'::jsonb) || loot_counters(p_game_id, v_team),$n$);

-- ============================================================
-- 5. What the organiser sees and sets
-- ============================================================

-- `p_dink_min` in tenths of a million; null is by hand only.
create function admin_set_region_loot(p_game_id uuid, p_region text, p_shared boolean, p_dink_min int)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_game games%rowtype;
  r      record;
begin
  if not may_manage_game(p_game_id) then raise exception 'Not your game'; end if;
  select * into v_game from games where id = p_game_id;
  if v_game.mode <> 'regions' then raise exception 'Only Region Bingo has regions'; end if;
  if v_game.status = 'finished' then raise exception 'The game is over'; end if;
  if not p_shared then
    -- Tiles are finished on the shared total by now.
    if v_game.status = 'active' and exists (select 1 from region_loot where game_id = p_game_id and region = p_region) then
      raise exception 'The game is running, so these tiles keep their shared total';
    end if;
    delete from region_loot where game_id = p_game_id and region = p_region;
    return;
  end if;
  if not exists (select 1 from tiles t where t.game_id = p_game_id and t.completion = 'value'
                    and regions_region_at(t.position) = p_region) then
    raise exception 'That region has no GP tiles';
  end if;
  if p_dink_min is not null and p_dink_min not between 1 and 10000 then
    raise exception 'The smallest drop must be between 0.1m and 1000m';
  end if;
  insert into region_loot (game_id, region, dink_min) values (p_game_id, p_region, p_dink_min)
  on conflict (game_id, region) do update set dink_min = excluded.dink_min;
  if v_game.status = 'active' then
    for r in select u.team_id from region_unlocks u where u.game_id = p_game_id and u.region = p_region loop
      perform loot_complete(p_game_id, p_region, r.team_id);
    end loop;
  end if;
end;
$$;

select pg_temp.loot_patch('admin_xp_tiles(uuid)',
$o$  return jsonb_build_object($o$,
$n$  return jsonb_build_object(
    'loot', coalesce((
      select jsonb_agg(jsonb_build_object('region', l.region, 'dink_min', l.dink_min,
               'teams', coalesce((
                 select jsonb_agg(jsonb_build_object('team_id', u.team_id,
                                                     'total', loot_total(p_game_id, l.region, u.team_id)))
                   from region_unlocks u where u.game_id = p_game_id and u.region = l.region), '[]'::jsonb))
             order by l.region)
        from region_loot l where l.game_id = p_game_id), '[]'::jsonb),$n$);

-- ============================================================
-- 6. Who may call what
-- ============================================================

revoke execute on function loot_total(uuid, text, uuid)     from public, anon, authenticated, service_role;
revoke execute on function loot_claim_total(uuid)           from public, anon, authenticated, service_role;
revoke execute on function loot_lock(uuid)                  from public, anon, authenticated, service_role;
revoke execute on function loot_complete(uuid, text, uuid)  from public, anon, authenticated, service_role;
revoke execute on function loot_complete_with(uuid)         from public, anon, authenticated, service_role;
revoke execute on function loot_reopen_others(uuid)         from public, anon, authenticated, service_role;
revoke execute on function loot_amount(jsonb, int)          from public, anon, authenticated, service_role;
revoke execute on function loot_counters(uuid, uuid)        from public, anon, authenticated, service_role;
revoke execute on function plugin_loot_tiles()              from public, anon, authenticated, service_role;

revoke execute on function plugin_loot_match(text, text, jsonb) from public, anon, authenticated;
revoke execute on function plugin_loot_open(text, text, uuid)   from public, anon, authenticated;
revoke execute on function plugin_loot_submit(text, text, uuid, jsonb, text, jsonb) from public, anon, authenticated;
grant  execute on function plugin_loot_match(text, text, jsonb) to service_role;
grant  execute on function plugin_loot_open(text, text, uuid)   to service_role;
grant  execute on function plugin_loot_submit(text, text, uuid, jsonb, text, jsonb) to service_role;

revoke execute on function admin_set_region_loot(uuid, text, boolean, int) from public, anon;
grant  execute on function admin_set_region_loot(uuid, text, boolean, int) to authenticated;
