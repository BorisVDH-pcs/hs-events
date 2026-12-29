-- ============================================================
-- Region Bingo: a hidden test game can count Dink's loot from 1 GP
-- ============================================================
--
-- GP is kept in tenths of a million, so a drop under 100K is nothing and a test
-- needs a real 100K drop. In a hidden game with region_loot.dink_gp set, Dink's
-- loot counts from that many GP, and each drop keeps its exact worth on its row
-- (detail 'gp'), so that small ones add up (Boris, 2026-12-29).
--
-- No screen sets it, and it does nothing in a game that is not hidden: without
-- it every figure below is what it was.
--
-- Every drop is a screenshot, so after 300 of them in a game the ordinary
-- smallest drop (dink_min) applies again.

alter table region_loot add column dink_gp int check (dink_gp between 1 and 99999);
comment on column region_loot.dink_gp is
  'For a hidden test game: Dink''s loot counts from this many GP, to the coin. Null: dink_min.';

-- The one place that asks whether the game is hidden.
create function loot_test_gp(p_game_id uuid, p_region text) returns int
language sql stable security definer set search_path = public as $$
  select l.dink_gp from region_loot l join games g on g.id = l.game_id
   where l.game_id = p_game_id and l.region = p_region and l.dink_min is not null and g.hidden;
$$;

-- ------------------------------------------------------------
-- 1. The total, to the coin
-- ------------------------------------------------------------

create function loot_row_gp(p_points int, p_detail jsonb) returns numeric
language sql immutable set search_path = public as $$
  select coalesce((p_detail ->> 'gp')::numeric, p_points * 100000::numeric);
$$;

create function loot_total_gp(p_game_id uuid, p_region text, p_team_id uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(loot_row_gp(e.points, e.detail)), 0)
    from tiles t
    join tile_claims c on c.tile_id = t.id and c.team_id = p_team_id
    join tile_evidence e on e.claim_id = c.id
   where t.game_id = p_game_id and t.completion = 'value' and regions_region_at(t.position) = p_region;
$$;

create or replace function loot_total(p_game_id uuid, p_region text, p_team_id uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select floor(loot_total_gp(p_game_id, p_region, p_team_id) / 100000)::bigint;
$$;

-- ------------------------------------------------------------
-- 2. Dink
-- ------------------------------------------------------------

drop function plugin_loot_tiles();
drop function loot_amount(jsonb, int);

-- `min_gp`: the least a stack must be worth. `exact`: kept to the coin.
create function plugin_loot_tiles()
returns table (game_id uuid, team_id uuid, tile_id uuid, min_gp numeric, exact boolean)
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
      select distinct on (l.region) v_game, v_team, t.id,
             case when x.gp is not null and s.n < 300 then x.gp::numeric
                  else l.dink_min * 100000::numeric end,
             x.gp is not null
        from tiles_for_team(v_game, v_team) t
        join region_loot l on l.game_id = v_game and l.dink_min is not null
                          and l.region = regions_region_at(t."position"::int)
        cross join lateral (select loot_test_gp(v_game, l.region) as gp) x
        cross join lateral (
          select count(*) as n from tile_evidence e
            join tile_claims c on c.id = e.claim_id
            join tiles o on o.id = c.tile_id
           where x.gp is not null and o.game_id = v_game and e.detail ? 'gp') s
       where t.revealed and t.completion::text = 'value'
         and t.claim_status is distinct from 'completed'
       order by l.region, t.required_evidence desc, t."position";
  end loop;
end;
$$;

-- What a drop adds, in GP: every stack worth at least `p_min`, and never more
-- than one screenshot may count for. Whole tenths of a million unless `p_exact`.
create function loot_worth(p_items jsonb, p_min numeric, p_exact boolean) returns numeric
language sql immutable set search_path = public as $$
  select case when p_exact then floor(w) else floor(w / 100000) * 100000 end
    from (select least(1000000000, coalesce(sum(v) filter (where v >= p_min), 0)) as w
            from (select case when jsonb_typeof(i -> 'value') = 'number' then (i ->> 'value')::numeric end as v
                    from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end) i) x) y;
$$;

create or replace function plugin_loot_match(p_token text, p_rsn text, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me uuid := plugin_as(p_token);
begin
  if not plugin_rsn_ok(p_rsn) then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('tile_id', w.tile_id, 'amount', floor(a.gp / 100000)::int, 'gp', a.gp))
      from plugin_loot_tiles() w
      cross join lateral (select loot_worth(p_items, w.min_gp, w.exact) as gp) a
     where a.gp > 0), '[]'::jsonb);
end;
$$;

create or replace function plugin_loot_submit(p_token text, p_rsn text, p_tile_id uuid, p_items jsonb,
                                              p_storage_path text, p_detail jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me     uuid := plugin_as(p_token);
  v_dedupe text := nullif(btrim(coalesce(p_detail ->> 'dedupe', '')), '');
  v        record;
  v_gp     numeric;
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
  v_gp := loot_worth(p_items, v.min_gp, v.exact);
  if v.tile_id is null or coalesce(v_gp, 0) <= 0 or not plugin_rsn_ok(p_rsn) then
    raise exception 'That drop does not count for an open tile';
  end if;
  v_claim := regions_open_tile(p_tile_id);

  perform set_config('hs.evidence_source', 'dink', true);
  perform set_config('hs.evidence_detail',
    ((coalesce(p_detail, '{}'::jsonb) - 'dedupe' - 'gp')
      || case when v.exact then jsonb_build_object('gp', v_gp) else '{}'::jsonb end)::text, true);
  -- A row counts for a tenth of a million at least; its 'gp' is what is added up.
  v_result := add_evidence(v_claim, p_storage_path, null, null, greatest(1, floor(v_gp / 100000))::int);
  perform set_config('hs.evidence_source', '', true);
  perform set_config('hs.evidence_detail', '', true);

  select e.id into v_ev from tile_evidence e where e.claim_id = v_claim and e.storage_path = p_storage_path;
  insert into plugin_intake_log (profile_id, source, dedupe_key, tile_id, evidence_id, result)
  values (v_me, 'dink', v_dedupe, p_tile_id, v_ev, v_result);
  return v_result || jsonb_build_object('duplicate', false);
end;
$$;

-- ------------------------------------------------------------
-- 3. What is shown
-- ------------------------------------------------------------

create or replace function loot_counters(p_game_id uuid, p_team_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'tile_id', t.id, 'metric', 'gp', 'region', l.region,
           'dink_min', coalesce(loot_test_gp(p_game_id, l.region)::bigint, l.dink_min * 100000::bigint),
           'target', coalesce(t.required_evidence, 1) * 100000::bigint,
           'gained', loot_total_gp(p_game_id, l.region, p_team_id), 'waiting', 0,
           'players', coalesce((
             select jsonb_agg(jsonb_build_object('name', p.name, 'gained', p.gp) order by p.gp desc, p.name)
               from (select e.uploaded_by_name as name, sum(loot_row_gp(e.points, e.detail)) as gp
                       from tiles s
                       join tile_claims c on c.tile_id = s.id and c.team_id = p_team_id
                       join tile_evidence e on e.claim_id = c.id
                      where s.game_id = p_game_id and s.completion = 'value'
                        and regions_region_at(s.position) = l.region
                      group by 1) p), '[]'::jsonb)) order by t.position), '[]'::jsonb)
    from region_loot l
    join region_unlocks u on u.game_id = l.game_id and u.region = l.region and u.team_id = p_team_id
    join tiles t on t.game_id = l.game_id and t.completion = 'value' and regions_region_at(t.position) = l.region
   where l.game_id = p_game_id;
$$;

create function pg_temp.loot_test_patch(p_fn text, p_old text, p_new text) returns void
language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r', '');
  v_n   int  := (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old);
begin
  if v_n <> 1 then
    raise exception 'loot_test_patch: % matched % times, expected once: %', p_fn, v_n, left(p_old, 60);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- The intake asks about loot under 100K only for a player in such a game.
select pg_temp.loot_test_patch('plugin_match(text,text,jsonb)',
$o$  return jsonb_build_object('account_ok', true, 'items'$o$,
$n$  return jsonb_build_object('account_ok', true,
    'small_loot', exists (
      select 1 from region_loot l join games g on g.id = l.game_id
       where l.dink_gp is not null and g.status = 'active' and loot_test_gp(g.id, l.region) is not null
         and my_team_in_game(g.id) is not null),
    'items'$n$);

select pg_temp.loot_test_patch('add_evidence(uuid,text,text,uuid,integer)',
$o$            'points_awarded', v_award,
            'points_total', v_points,
            'completion', v_tile.completion::text,$o$,
$n$            'points_awarded', v_award,
            'points_total', v_points,
            'worth_gp', (v_row.detail ->> 'gp')::bigint,
            'completion', v_tile.completion::text,$n$);

select pg_temp.loot_test_patch('admin_xp_tiles(uuid)',
$o$'region', l.region, 'dink_min', l.dink_min,$o$,
$n$'region', l.region, 'dink_min', l.dink_min, 'dink_gp', l.dink_gp,$n$);

revoke execute on function loot_test_gp(uuid, text)              from public, anon, authenticated, service_role;
revoke execute on function loot_row_gp(int, jsonb)               from public, anon, authenticated, service_role;
revoke execute on function loot_total_gp(uuid, text, uuid)       from public, anon, authenticated, service_role;
revoke execute on function loot_worth(jsonb, numeric, boolean)   from public, anon, authenticated, service_role;
revoke execute on function plugin_loot_tiles()                   from public, anon, authenticated, service_role;
