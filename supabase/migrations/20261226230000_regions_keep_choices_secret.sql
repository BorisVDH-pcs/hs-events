-- Region Bingo: which regions another team opened is its own secret.
--
-- Until now the choices were public: the standings listed every team's
-- regions (the dots on the map), and the feed and Discord named each one.
-- Agreed 2026-12-26: a team sees only its own, until the game is over. The
-- points and picks in the standings stay public.
--
-- game_events is readable by everyone, and Realtime sends the whole row to
-- every open page, so rewording a line is not enough: the facts must not be in
-- the row. They go to a table nobody reads directly, and the board hands them
-- back to whoever may know them:
--   * the team the event is about;
--   * an organiser who is not playing in the game;
--   * everyone, once the game is over.
--
-- What moves out of a public row: the region, the points scored and needed in
-- it (which also gave away how big a region is), the tile, its square, and the
-- region that paid for a pick.

-- ============================================================
-- 1. Where the secret half of an event lives
-- ============================================================
create table region_event_details (
  -- Deferred: the trigger below writes this row just before its event.
  event_id uuid primary key references game_events(id) on delete cascade
           deferrable initially deferred,
  game_id  uuid not null references games(id) on delete cascade,
  team_id  uuid references teams(id) on delete cascade,
  details  jsonb not null
);
create index region_event_details_game on region_event_details (game_id, team_id);

comment on table region_event_details is
  'Region Bingo: the part of a public feed row that only the team itself may read while the game runs. Read through regions_event_details only.';

-- No policies: nobody reads this table directly.
alter table region_event_details enable row level security;

-- The secret part of a payload, or {} when there is none.
create function regions_secret_part(p_payload jsonb)
returns jsonb
language sql immutable set search_path = public
as $$
  select coalesce(jsonb_object_agg(x.key, x.value), '{}'::jsonb)
    from jsonb_each(coalesce(p_payload, '{}'::jsonb)) x
   where x.key in ('region', 'region_name', 'region_points', 'region_need',
                   'funded_by', 'funded_by_name', 'tile_id', 'tile_name', 'position');
$$;

create function regions_hide_event_details()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_secret jsonb;
begin
  -- A team-private row is read by its own team alone already.
  if is_team_private_event(new.type)
     or not exists (select 1 from games g where g.id = new.game_id and g.mode = 'regions') then
    return new;
  end if;
  v_secret := regions_secret_part(new.payload);
  if v_secret <> '{}'::jsonb then
    insert into region_event_details (event_id, game_id, team_id, details)
    values (new.id, new.game_id, new.team_id, v_secret);
    new.payload := new.payload - array(select jsonb_object_keys(v_secret));
  end if;
  return new;
end;
$$;

create trigger trg_regions_hide_event_details
  before insert on game_events
  for each row execute function regions_hide_event_details();

-- Rows already in the feed of a game that is not over.
insert into region_event_details (event_id, game_id, team_id, details)
select e.id, e.game_id, e.team_id, regions_secret_part(e.payload)
  from game_events e
  join games g on g.id = e.game_id
 where g.mode = 'regions' and g.status <> 'finished'
   and not is_team_private_event(e.type)
   and regions_secret_part(e.payload) <> '{}'::jsonb;

update game_events e
   set payload = e.payload - array(select jsonb_object_keys(d.details))
  from region_event_details d
 where d.event_id = e.id;

-- ============================================================
-- 2. Who may know
-- ============================================================
-- p_team_id is the team whose board is drawn, or null for a visitor. An
-- organiser playing in the game sees what their team sees on the board, as
-- with the tasks; the console's standings show them everything.
create function regions_sees_all(p_game_id uuid, p_team_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce((select g.status = 'finished' from games g where g.id = p_game_id), false)
      or (p_team_id is null and may_manage_game(p_game_id));
$$;

-- Whether the caller may ask for this team's side at all; as regions_state.
create function regions_may_ask_for(p_game_id uuid, p_team_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select p_team_id is null
      or p_team_id is not distinct from my_team_in_game(p_game_id)
      or p_team_id is not distinct from acting_as_team()
      or may_manage_game(p_game_id)
      or may_spectate_game(p_game_id);
$$;

create function regions_event_details(p_game_id uuid, p_team_id uuid)
returns table(event_id uuid, details jsonb)
language sql stable security definer set search_path = public
as $$
  select d.event_id, d.details
    from region_event_details d
   where d.game_id = p_game_id
     -- Subqueries, so each is worked out once and not for every row.
     and (select regions_may_ask_for(p_game_id, p_team_id))
     and (d.team_id = p_team_id or (select regions_sees_all(p_game_id, p_team_id)));
$$;

-- ============================================================
-- 3. The standings
-- ============================================================
-- The full table, for the server's own use.
alter function regions_standings(uuid) rename to regions_standings_all;

-- The same, with the regions of the other teams left out.
create function regions_standings_for(p_game_id uuid, p_team_id uuid)
returns table(team_id uuid, team_name text, slot smallint, points int,
              tiles_completed int, last_completed_at timestamptz,
              regions_open text[], regions_complete text[], picks int,
              needs_start boolean, place int)
language sql stable security definer set search_path = public
as $$
  with me as materialized (
    select regions_sees_all(p_game_id, p_team_id) as everything,
           regions_may_ask_for(p_game_id, p_team_id) as allowed
  )
  select s.team_id, s.team_name, s.slot, s.points, s.tiles_completed, s.last_completed_at,
         case when me.everything or (me.allowed and s.team_id = p_team_id)
              then s.regions_open else '{}'::text[] end,
         case when me.everything or (me.allowed and s.team_id = p_team_id)
              then s.regions_complete else '{}'::text[] end,
         s.picks, s.needs_start, s.place
    from regions_standings_all(p_game_id) s cross join me
   order by s.place;
$$;

-- What the console calls, and anyone signed in may: an organiser gets every
-- team's regions, a player their own.
create function regions_standings(p_game_id uuid)
returns table(team_id uuid, team_name text, slot smallint, points int,
              tiles_completed int, last_completed_at timestamptz,
              regions_open text[], regions_complete text[], picks int,
              needs_start boolean, place int)
language sql stable security definer set search_path = public
as $$
  select * from regions_standings_for(p_game_id,
    case when may_manage_game(p_game_id) then null else my_team_in_game(p_game_id) end);
$$;

-- ============================================================
-- 4. The boards
-- ============================================================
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

select pg_temp.regions_patch('board_for_me(uuid)',
  'from regions_standings(p_game_id) s',
  'from regions_standings_for(p_game_id, my_team_in_game(p_game_id)) s');
select pg_temp.regions_patch('admin_board_for_team(uuid,uuid,team_role)',
  'from regions_standings(p_game_id) s',
  'from regions_standings_for(p_game_id, p_team_id) s');

-- The feed: a row gets its secret half back for whoever may read it.
select pg_temp.regions_patch('board_for_me(uuid)',
$o$                 'team_private', is_team_private_event(e.type))
               order by e.created_at desc)$o$,
$n$                 'team_private', is_team_private_event(e.type))
               || case when d.details is null then '{}'::jsonb
                       else jsonb_build_object('payload', e.payload || d.details) end
               order by e.created_at desc)$n$);
select pg_temp.regions_patch('board_for_me(uuid)',
$o$        order by created_at desc
        limit 50
      ) e$o$,
$n$        order by created_at desc
        limit 50
      ) e
      left join regions_event_details(p_game_id, my_team_in_game(p_game_id)) d
             on v_mode = 'regions' and d.event_id = e.id$n$);
select pg_temp.regions_patch('admin_board_for_team(uuid,uuid,team_role)',
$o$                 'team_private', is_team_private_event(e.type))
               order by e.created_at desc)$o$,
$n$                 'team_private', is_team_private_event(e.type))
               || case when d.details is null then '{}'::jsonb
                       else jsonb_build_object('payload', e.payload || d.details) end
               order by e.created_at desc)$n$);
select pg_temp.regions_patch('admin_board_for_team(uuid,uuid,team_role)',
$o$        order by ge.created_at desc
        limit 50
      ) e$o$,
$n$        order by ge.created_at desc
        limit 50
      ) e
      left join regions_event_details(p_game_id, p_team_id) d
             on v_mode = 'regions' and d.event_id = e.id$n$);

-- ============================================================
-- 5. Discord
-- ============================================================
-- The game's channel is read by every team, so it never names a region.
select pg_temp.regions_patch('regions_discord_line(game_events,text)',
$o$format(':round_pushpin: **%s** starts in **%s**.', p_team, v_rname)$o$,
$n$format(':round_pushpin: **%s** picked a first region.', p_team)$n$);
select pg_temp.regions_patch('regions_discord_line(game_events,text)',
$o$format(':unlock: **%s** opened **%s**.', p_team, v_rname)$o$,
$n$format(':unlock: **%s** opened a new region.', p_team)$n$);
select pg_temp.regions_patch('regions_discord_line(game_events,text)',
$o$format(':white_check_mark: **%s** reached %s%% of **%s** and can pick a new region.',
                  p_team, p ->> 'threshold', v_rname)$o$,
$n$format(':white_check_mark: **%s** reached %s%% of a region and can pick a new one.',
                  p_team, p ->> 'threshold')$n$);
select pg_temp.regions_patch('regions_discord_line(game_events,text)',
$o$format(':white_check_mark: **%s** reached %s%% of **%s**.',
                  p_team, p ->> 'threshold', v_rname)$o$,
$n$format(':white_check_mark: **%s** reached %s%% of a region.',
                  p_team, p ->> 'threshold')$n$);
select pg_temp.regions_patch('regions_discord_line(game_events,text)',
$o$format(':white_check_mark: **%s** completed a tile in **%s** (+%s) — %s points.',
                  p_team, v_rname, p ->> 'worth', p ->> 'points')$o$,
$n$format(':white_check_mark: **%s** completed a tile (+%s) — %s points.',
                  p_team, p ->> 'worth', p ->> 'points')$n$);
select pg_temp.regions_patch('regions_discord_line(game_events,text)',
$o$  p       jsonb := p_event.payload;
  v_rname text  := coalesce(p ->> 'region_name', 'a region');$o$,
$n$  p jsonb := p_event.payload;$n$);

-- ============================================================
-- 6. Who may call what
-- ============================================================
revoke execute on function regions_standings_all(uuid)           from public, anon, authenticated;
revoke execute on function regions_secret_part(jsonb)            from public, anon, authenticated;
revoke execute on function regions_hide_event_details()          from public, anon, authenticated;
revoke execute on function regions_sees_all(uuid, uuid)          from public, anon, authenticated;
revoke execute on function regions_may_ask_for(uuid, uuid)       from public, anon, authenticated;

-- board_for_me runs with the player's own rights; each checks who is asking.
revoke execute on function regions_event_details(uuid, uuid)     from public, anon;
grant  execute on function regions_event_details(uuid, uuid)     to authenticated;
revoke execute on function regions_standings_for(uuid, uuid)     from public, anon;
grant  execute on function regions_standings_for(uuid, uuid)     to authenticated;
revoke execute on function regions_standings(uuid)               from public, anon;
grant  execute on function regions_standings(uuid)               to authenticated;

notify pgrst, 'reload schema';
