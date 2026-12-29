-- Region Bingo: one region that is open to every team from the start.
--
-- Agreed 2026-12-29: the organiser may name one region that every team has from
-- the moment the game starts, next to the first region its captain picks. Its
-- tiles are worked on along the way: their points count for the score, but
-- reaching the line there earns no pick.
--
-- games.region_passive names it, null for a game without one. Starting the game
-- writes a real region_unlocks row for every team, marked `passive`, so
-- everything that asks "has this team opened it" needs no special case. What
-- does have to know:
--   * "the first region" and "needs a first region" look past passive rows;
--   * a passive region has no line (regions_totals.need is null), so it is
--     never complete and never pays for a pick.

alter table games add column region_passive text references territory_regions(key);
comment on column games.region_passive is
  'Region Bingo: the region every team has open from the start, or null. Its points count, but it earns no pick. Unused by every other mode.';

alter table region_unlocks add column passive boolean not null default false;
alter table region_unlocks add constraint region_unlocks_passive_is_free
  check (not passive or funded_by is null);
comment on column region_unlocks.passive is
  'Open to every team from the start (games.region_passive), not picked.';

-- Still one first region per team, beside the passive one.
drop index region_unlocks_one_first;
create unique index region_unlocks_one_first on region_unlocks (team_id)
  where funded_by is null and not passive;

create or replace function pg_temp.regions_patch(p_fn text, p_old text, p_new text)
returns void
language plpgsql as $$
declare
  v_def text;
  v_n   int;
begin
  v_def := replace(pg_get_functiondef(p_fn::regprocedure), E'\r', '');
  v_n   := (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old);
  if v_n <> 1 then
    raise exception 'regions patch: % matched % times, expected exactly once: %',
      p_fn, v_n, left(p_old, 120);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- ============================================================
-- 1. No line in it
-- ============================================================
-- The grouping first: each patch must leave a function that is valid by itself.
select pg_temp.regions_patch('regions_totals(uuid)',
  'group by r.key, r.name, r.sort, g.region_threshold',
  'group by r.key, r.name, r.sort, g.region_threshold, g.region_passive');
select pg_temp.regions_patch('regions_totals(uuid)',
$o$         ((coalesce(sum(t.worth), 0) * g.region_threshold + 99) / 100)::int$o$,
$n$         -- None in the region everybody has: it earns no pick.
         case when r.key is distinct from g.region_passive
              then ((coalesce(sum(t.worth), 0) * g.region_threshold + 99) / 100)::int end$n$);

select pg_temp.regions_patch('regions_team_regions(uuid)',
  'tt.total > 0 and coalesce(p.points, 0) >= tt.need,',
  'tt.need is not null and tt.total > 0 and coalesce(p.points, 0) >= tt.need,');

-- ============================================================
-- 2. The first region is still to be picked
-- ============================================================
select pg_temp.regions_patch('regions_pick(uuid,text)',
  'v_first := not exists (select 1 from region_unlocks where team_id = v_team);',
  'v_first := not exists (select 1 from region_unlocks where team_id = v_team and not passive);');

select pg_temp.regions_patch('regions_state(uuid,uuid)',
  'and not exists (select 1 from region_unlocks u where u.team_id = p_team_id),',
  'and not exists (select 1 from region_unlocks u where u.team_id = p_team_id and not u.passive),');
-- Which region it is, is no secret: every team has it.
select pg_temp.regions_patch('regions_state(uuid,uuid)',
$o$    'threshold',   v_game.region_threshold,$o$,
$n$    'threshold',   v_game.region_threshold,
    'passive',     v_game.region_passive,$n$);

select pg_temp.regions_patch('regions_standings_all(uuid)',
  'not exists (select 1 from tr where tr.team_id = sc.id and tr.opened),',
  'not exists (select 1 from region_unlocks u where u.team_id = sc.id and not u.passive),');

-- ============================================================
-- 3. Opened as the game starts
-- ============================================================
select pg_temp.regions_patch('start_game(uuid)',
$o$    values (p_game_id, 'game_started',
            jsonb_build_object('by', auth.uid(), 'mode', v_game.mode));$o$,
$n$    values (p_game_id, 'game_started',
            jsonb_build_object('by', auth.uid(), 'mode', v_game.mode)
            || case when v_game.mode = 'regions' and v_game.region_passive is not null
                    then jsonb_build_object('passive_name',
                           (select r.name from territory_regions r where r.key = v_game.region_passive))
                    else '{}'::jsonb end);

    -- Region Bingo: the region everybody has. No feed line per team: the
    -- start says it once.
    if v_game.mode = 'regions' and v_game.region_passive is not null then
      insert into region_unlocks (game_id, team_id, region, passive, opened_by, opened_by_name, opened_at)
      select p_game_id, te.id, v_game.region_passive, true, auth.uid(),
             coalesce((select p.display_name from profiles p where p.id = auth.uid()), 'unknown'), now()
        from teams te where te.game_id = p_game_id;
    end if;$n$);

select pg_temp.regions_patch('regions_discord_line(game_events,text)',
$o$    return ':world_map: **Region Bingo has begun!** Captains, pick your team''s first region.';$o$,
$n$    return ':world_map: **Region Bingo has begun!** Captains, pick your team''s first region.'
           || coalesce(' **' || (p ->> 'passive_name') || '** is open to every team.', '');$n$);

-- The replay tells of regions teams chose. This one everybody had.
select pg_temp.regions_patch('regions_replay(uuid)',
  'where u.game_id = p_game_id',
  'where u.game_id = p_game_id and not u.passive');

-- ============================================================
-- 4. The organiser's setting
-- ============================================================
create function admin_set_region_passive(p_game_id uuid, p_region text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_game games%rowtype;
begin
  if not may_manage_game(p_game_id) then raise exception 'Not your game'; end if;
  -- Locked: a start at the same moment must not open one region and keep another.
  select * into v_game from games where id = p_game_id for update;
  if not found then raise exception 'No such game'; end if;
  if v_game.mode <> 'regions' then
    raise exception 'Only a Region Bingo has a region open to everyone';
  end if;
  if v_game.status not in ('setup', 'placement') then
    raise exception 'The region open to everyone is fixed once the game has started';
  end if;
  if p_region is not null and not exists (select 1 from territory_regions where key = p_region) then
    raise exception 'No such region';
  end if;
  update games set region_passive = p_region where id = p_game_id;
end;
$$;

revoke execute on function admin_set_region_passive(uuid, text) from public, anon;
grant  execute on function admin_set_region_passive(uuid, text) to authenticated;

notify pgrst, 'reload schema';
