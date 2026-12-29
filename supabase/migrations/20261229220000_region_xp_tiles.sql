-- ============================================================
-- Region Bingo: XP and EHB tiles count themselves
-- ============================================================
--
-- A tile can ask for XP in a skill, or for EHB, gained by the whole team since
-- it opened the tile's region. An organiser says what such a tile counts and
-- the target (admin_set_tile_counter); from then on the site counts it:
--
--   1. A team opens a region. Every account of everybody on the team is read
--      from the hiscores, through Wise Old Man, and those figures are kept as
--      that region's start (xp_starts).
--   2. While the team has such a tile unfinished, its accounts are read again
--      about every two hours, whenever a player presses "Update me", and once
--      more in the last twenty minutes of the game.
--   3. The gains since the start are added up over the team. At the target the
--      tile is completed exactly as a last screenshot would complete it.
--
-- Screenshots still work on these tiles, as the way out when Wise Old Man is
-- down.
--
-- ONE REQUEST PER ACCOUNT, AND NO COMPETITION. `POST /players/:name` makes
-- Wise Old Man read the hiscores and answers with every figure the account
-- has. A competition, as a challenge uses, would be public there, and one made
-- when a region opens would tell the other teams which region it was.
--
-- ITS LIMITS (docs.wiseoldman.net): 20 requests a minute and 3,000 a day
-- without a key, and 1 to 6 hours between automatic reads of one player. So at
-- most 15 a minute go out from here, over all games together.
--
-- WHAT THE HISCORES CANNOT SAY. They change when a player logs out, so XP from
-- a session that was already running when the region opened counts too. A skill
-- the hiscores do not rank reads as 0 (Boris, 2026-12-29).

-- ============================================================
-- 1. What a tile counts
-- ============================================================

alter table tiles add column wom_metric text;
alter table tiles add column wom_target bigint;
alter table tiles add constraint tiles_wom_counter_check check (
  (wom_metric is null) = (wom_target is null) and (wom_target is null or wom_target > 0));

comment on column tiles.wom_metric is
  'Region Bingo: the Wise Old Man metric this tile counts by itself (a skill, or ehb). Null: screenshots only.';
comment on column tiles.wom_target is
  'Region Bingo: what the team must gain together of wom_metric: XP, or hours for ehb.';

-- The skills Wise Old Man reports, and EHB. WOM_COUNTERS in
-- web/src/lib/xpTiles.js is the same list.
create function xp_metrics() returns text[]
language sql immutable set search_path = public as $$
  select array['overall','attack','defence','strength','hitpoints','ranged','prayer','magic',
               'cooking','woodcutting','fletching','fishing','firemaking','crafting','smithing',
               'mining','herblore','agility','thieving','slayer','farming','runecrafting',
               'hunter','construction','sailing','ehb'];
$$;

-- A square given another task keeps its row, so the old task's counter would
-- quietly finish the new one.
create function tiles_drop_counter() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.name is distinct from old.name and old.wom_metric is not null
     and new.wom_metric is not distinct from old.wom_metric
     and new.wom_target is not distinct from old.wom_target then
    new.wom_metric := null;
    new.wom_target := null;
  end if;
  return new;
end;
$$;
create trigger tiles_drop_counter before update of name on tiles
  for each row execute function tiles_drop_counter();

-- ============================================================
-- 2. The figures
-- ============================================================
-- No policies on any of these: read through the functions below only.

create table xp_accounts (
  team_id    uuid not null references teams(id) on delete cascade,
  rsn_key    text not null,
  game_id    uuid not null references games(id) on delete cascade,
  profile_id uuid references profiles(id) on delete set null,
  rsn        text not null,
  -- Off the roster, or renamed: not read again, but what it gained still counts.
  active     boolean not null default true,
  figures    jsonb,
  -- When the reading in `figures` was asked for.
  read_at    timestamptz,
  -- "Update me".
  wanted_at  timestamptz,
  retry_at   timestamptz,
  fails      int not null default 0,
  -- Why the account cannot be read, for the organiser and its player.
  problem    text,
  primary key (team_id, rsn_key)
);
create index xp_accounts_game on xp_accounts (game_id);
comment on table xp_accounts is
  'Region Bingo: every account of every team, with the last figures Wise Old Man gave.';

create table xp_starts (
  team_id uuid not null references teams(id) on delete cascade,
  region  text not null references territory_regions(key),
  rsn_key text not null,
  figures jsonb not null,
  read_at timestamptz not null,
  primary key (team_id, region, rsn_key)
);
comment on table xp_starts is
  'Region Bingo: each account''s figures at the first reading after its team opened a region.';

create table xp_requests (
  request_id bigint primary key,
  team_id    uuid not null references teams(id) on delete cascade,
  rsn_key    text not null,
  asked_at   timestamptz not null,
  handled_at timestamptz,
  status     int,
  code       text
);
create index xp_requests_open on xp_requests (team_id, rsn_key) where handled_at is null;
create index xp_requests_asked on xp_requests (asked_at);
comment on table xp_requests is
  'Region Bingo: the readings asked of Wise Old Man. pg_net answers later; this is how the answer is found.';

alter table xp_accounts enable row level security;
alter table xp_starts   enable row level security;
alter table xp_requests enable row level security;

-- ============================================================
-- 3. Counting
-- ============================================================

-- Every figure in a player's answer, or null when it holds none. Below zero is
-- "not ranked", which counts as nothing.
create function xp_figures(p_body jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select case when jsonb_typeof(p_body #> '{latestSnapshot,data,skills}') = 'object' then
    (select jsonb_object_agg(m, greatest(0, coalesce(
              case when m = 'ehb' then (p_body #>> '{latestSnapshot,data,computed,ehb,value}')::numeric
                   else (p_body #>> array['latestSnapshot','data','skills',m,'experience'])::numeric end, 0)))
       from unnest(xp_metrics()) m)
  end;
$$;

-- What each team gained for each tile that counts itself, in regions it opened.
create function xp_counts(p_game_id uuid)
returns table (team_id uuid, tile_id uuid, metric text, target bigint, gained numeric)
language sql stable security definer set search_path = public as $$
  select u.team_id, t.id, t.wom_metric, t.wom_target,
         coalesce(sum(greatest(0, (a.figures ->> t.wom_metric)::numeric
                                  - (s.figures ->> t.wom_metric)::numeric)), 0)
    from tiles t
    join region_unlocks u on u.game_id = t.game_id and u.region = regions_region_at(t.position)
    left join xp_starts s on s.team_id = u.team_id and s.region = u.region
    left join xp_accounts a on a.team_id = s.team_id and a.rsn_key = s.rsn_key
   where t.game_id = p_game_id and t.wom_metric is not null
   group by u.team_id, t.id, t.wom_metric, t.wom_target;
$$;

-- Whether a claim's tile is done on its count. claim_is_complete asks it, so
-- everything that re-checks a finished tile (the trigger on tile_claims, a
-- screenshot taken back) agrees.
create function xp_claim_done(p_claim_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from tile_claims c
      join tiles t on t.id = c.tile_id and t.wom_metric is not null
      cross join lateral xp_counts(t.game_id) x
     where c.id = p_claim_id and x.team_id = c.team_id and x.tile_id = t.id and x.gained >= x.target);
$$;

create function pg_temp.xp_patch(p_fn text, p_old text, p_new text) returns void
language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r', '');
  v_n   int  := (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old);
begin
  if v_n <> 1 then
    raise exception 'xp_patch: % matched % times, expected once', p_fn, v_n;
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

select pg_temp.xp_patch('claim_is_complete(uuid)',
$o$  v_required := coalesce(v_tile.required_evidence, 1);$o$,
$n$  -- An XP or EHB tile is done on its count, whatever its screenshots say.
  if v_tile.wom_metric is not null and xp_claim_done(p_claim_id) then
    return true;
  end if;

  v_required := coalesce(v_tile.required_evidence, 1);$n$);

create function xp_complete(p_game_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  r        record;
  v_claim  uuid;
  v_n      int := 0;
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub    text := current_setting('request.jwt.claim.sub', true);
begin
  -- The team did this together. Whoever's page happened to be asking did not,
  -- and complete_regions_tile puts the caller's name on it.
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
  for r in
    select x.team_id, x.tile_id from xp_counts(p_game_id) x
      join tiles t on t.id = x.tile_id
     where x.gained >= x.target
       and not exists (select 1 from tile_claims c
                        where c.team_id = x.team_id and c.tile_id = x.tile_id and c.status = 'completed')
     order by x.target, t.position
  loop
    insert into tile_claims (team_id, tile_id) values (r.team_id, r.tile_id)
    on conflict (team_id, tile_id) do nothing;
    select id into v_claim from tile_claims where team_id = r.team_id and tile_id = r.tile_id;
    perform complete_regions_tile(v_claim);
    v_n := v_n + 1;
  end loop;
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true),
          set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
  return v_n;
end;
$$;

-- ============================================================
-- 4. Reading Wise Old Man
-- ============================================================

-- The roster's accounts. One that is gone stays, switched off.
create function xp_sync_accounts(p_game_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  with want as (
    select distinct on (te.id, rsn_key(n.rsn)) te.id as team_id, rsn_key(n.rsn) as k, m.profile_id, btrim(n.rsn) as rsn
      from teams te
      join team_members m on m.team_id = te.id
      join profiles p on p.id = m.profile_id
      cross join lateral (
        select a.rsn from profile_accounts a where a.profile_id = p.id
        union all select p.rsn) n
     where te.game_id = p_game_id and rsn_key(n.rsn) is not null
     order by te.id, rsn_key(n.rsn), m.joined_at
  ), off as (
    update xp_accounts a set active = false
     where a.game_id = p_game_id and a.active
       and not exists (select 1 from want w where w.team_id = a.team_id and w.k = a.rsn_key)
  )
  insert into xp_accounts as a (team_id, rsn_key, game_id, profile_id, rsn)
  select w.team_id, w.k, p_game_id, w.profile_id, w.rsn from want w
  on conflict (team_id, rsn_key) do update
     set active = true, profile_id = excluded.profile_id, rsn = excluded.rsn
   where not a.active or a.profile_id is distinct from excluded.profile_id or a.rsn <> excluded.rsn;
end;
$$;

-- The answers that are in. Each good one is the account's newest figures, and
-- the start of every region its team had opened when it was asked for.
create function xp_read_replies(p_game_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  r      record;
  v_res  record;
  v_body jsonb;
  v_new  jsonb;
  v_code text;
  v_n    int := 0;
begin
  for r in
    select q.*, a.figures as had, a.fails
      from xp_requests q
      join xp_accounts a on a.team_id = q.team_id and a.rsn_key = q.rsn_key
     where a.game_id = p_game_id and q.handled_at is null
     order by q.asked_at
       for update of q
  loop
    select status_code, content into v_res from net._http_response where id = r.request_id;
    if not found then
      -- Lost: pg_net gives up long before this.
      if r.asked_at < clock_timestamp() - interval '3 minutes' then
        update xp_requests set handled_at = clock_timestamp() where request_id = r.request_id;
      end if;
      continue;
    end if;

    v_body := null; v_new := null;
    begin
      v_body := v_res.content::jsonb;
      if v_res.status_code between 200 and 299 then v_new := xp_figures(v_body); end if;
    exception when others then
      null;   -- not JSON, or not the JSON expected
    end;
    v_code := v_body ->> 'code';
    update xp_requests set handled_at = clock_timestamp(), status = v_res.status_code, code = v_code
     where request_id = r.request_id;

    if v_new is not null then
      -- XP never goes down, so a figure that does is a gap in the hiscores.
      select jsonb_object_agg(k, greatest((v_new ->> k)::numeric, coalesce((r.had ->> k)::numeric, 0)))
        into v_new from jsonb_object_keys(v_new) k;
      update xp_accounts set figures = v_new, read_at = r.asked_at, fails = 0, problem = null, retry_at = null
       where team_id = r.team_id and rsn_key = r.rsn_key;
      insert into xp_starts (team_id, region, rsn_key, figures, read_at)
      select u.team_id, u.region, r.rsn_key, v_new, r.asked_at
        from region_unlocks u where u.team_id = r.team_id and u.opened_at <= r.asked_at
      on conflict do nothing;
      v_n := v_n + 1;
    elsif v_res.status_code = 429 then
      -- Read by somebody else a moment ago, or this site asks too much. Not
      -- the account's fault either way.
      update xp_accounts set retry_at = clock_timestamp() + interval '90 seconds'
       where team_id = r.team_id and rsn_key = r.rsn_key;
    elsif v_res.status_code between 400 and 499 then
      update xp_accounts
         set fails = r.fails + 1,
             retry_at = clock_timestamp() + least(r.fails + 1, 6) * interval '10 minutes',
             problem = case v_code
               when 'HISCORES_USERNAME_NOT_FOUND' then 'Not on the hiscores. Check the spelling.'
               when 'INVALID_USERNAME' then 'Not a RuneScape name. Check the spelling.'
               else coalesce(nullif(left(v_body ->> 'message', 200), ''), 'Wise Old Man refused this name.') end
       where team_id = r.team_id and rsn_key = r.rsn_key;
    else
      update xp_accounts
         set fails = r.fails + 1,
             retry_at = clock_timestamp() + least(r.fails + 1, 5) * interval '2 minutes',
             problem = case when r.fails >= 2 then 'Wise Old Man is not answering. The site keeps trying.' else problem end
       where team_id = r.team_id and rsn_key = r.rsn_key;
    end if;
  end loop;
  return v_n;
end;
$$;

-- Asks for the accounts that are due, the ones without a start first.
create function xp_ask(p_game_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_now    timestamptz := clock_timestamp();
  v_ends   timestamptz;
  v_budget int;
  v_n      int := 0;
  r        record;
begin
  -- One count for every game: the limit is on the site, not on the game.
  perform pg_advisory_xact_lock(hashtext('xp_ask'));
  select ends_at into v_ends from games where id = p_game_id;
  select 15 - count(*) into v_budget from xp_requests where asked_at > v_now - interval '1 minute';
  if v_budget <= 0 then return 0; end if;
  if exists (select 1 from xp_requests
              where handled_at > v_now - interval '2 minutes' and asked_at > v_now - interval '10 minutes'
                and status = 429 and code is distinct from 'PLAYER_IS_RATE_LIMITED') then
    return 0;
  end if;

  for r in
    with busy as (
      -- The regions a team still has a counting tile to finish in.
      select distinct u.team_id, u.region
        from region_unlocks u
        join tiles t on t.game_id = u.game_id and t.wom_metric is not null
                    and regions_region_at(t.position) = u.region
       where u.game_id = p_game_id
         and not exists (select 1 from tile_claims c
                          where c.team_id = u.team_id and c.tile_id = t.id and c.status = 'completed')
    ), due as (
      select a.*,
             exists (select 1 from busy b where b.team_id = a.team_id
                        and not exists (select 1 from xp_starts s where s.team_id = a.team_id
                                           and s.region = b.region and s.rsn_key = a.rsn_key)) as no_start,
             a.wanted_at is not null and (a.read_at is null or a.wanted_at > a.read_at) as asked_for
        from xp_accounts a
       where a.game_id = p_game_id and a.active
         and exists (select 1 from busy b where b.team_id = a.team_id)
         and (a.retry_at is null or a.retry_at <= v_now)
         and not exists (select 1 from xp_requests q where q.team_id = a.team_id
                            and q.rsn_key = a.rsn_key and q.handled_at is null)
    )
    select d.* from due d
     where d.no_start or d.asked_for or d.read_at is null
        or d.read_at < v_now - interval '2 hours'
        or (v_ends is not null and v_now >= v_ends - interval '20 minutes'
            and d.read_at < v_ends - interval '20 minutes')
     order by d.no_start desc, d.asked_for desc, d.read_at nulls first, d.rsn_key
     limit v_budget
  loop
    -- The name goes into a web address, so nothing but a name may be in it.
    if r.rsn_key !~ '^[a-z0-9 -]{1,12}$' then
      update xp_accounts set problem = 'Not a RuneScape name. Check the spelling.', retry_at = 'infinity'
       where team_id = r.team_id and rsn_key = r.rsn_key;
      continue;
    end if;
    insert into xp_requests (request_id, team_id, rsn_key, asked_at)
    values (net.http_post(
              url     := challenge_wom_base() || '/players/' || replace(r.rsn_key, ' ', '%20'),
              body    := '{}'::jsonb,
              headers := '{"Content-Type": "application/json"}'::jsonb,
              timeout_milliseconds := challenge_wom_timeout()),
            r.team_id, r.rsn_key, v_now);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- One pass over a game: what came in, what that finishes, what to ask next.
-- Safe to call at any time and by anybody at once; a second caller goes home.
create function xp_tick(p_game_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from games g
                  where g.id = p_game_id and g.mode = 'regions' and g.status = 'active'
                    and (g.ends_at is null or g.ends_at > now()))
     or not exists (select 1 from tiles t where t.game_id = p_game_id and t.wom_metric is not null)
     or not pg_try_advisory_xact_lock(hashtextextended('xp:' || p_game_id, 0)) then
    return;
  end if;
  perform xp_read_replies(p_game_id);
  perform xp_complete(p_game_id);
  perform xp_sync_accounts(p_game_id);
  perform xp_ask(p_game_id);
end;
$$;

create function xp_clock() returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select g.id, g.name from games g where g.mode = 'regions' and g.status = 'active' loop
    begin
      perform xp_tick(r.id);
    exception when others then
      raise warning 'xp clock: % (%): %', r.name, r.id, sqlerrm;
    end;
  end loop;
  delete from xp_requests where asked_at < now() - interval '2 days';
end;
$$;
comment on function xp_clock() is
  'Counts the XP and EHB tiles of running Region Bingo games. Run every minute by pg_cron.';

-- The start is read the moment a region opens, not at the next minute. Nothing
-- here may stop a team opening a region.
create function region_unlocks_xp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    delete from xp_starts where team_id = old.team_id and region = old.region;
    return null;
  end if;
  begin
    perform xp_tick(new.game_id);
  exception when others then
    raise warning 'xp start of %: %', new.region, sqlerrm;
  end;
  return null;
end;
$$;
create trigger region_unlocks_xp after insert or delete on region_unlocks
  for each row execute function region_unlocks_xp();

do $do$
begin
  if to_regnamespace('cron') is null then return; end if;
  perform cron.schedule('hs-xp-tiles', '* * * * *', 'select public.xp_clock()');
end;
$do$;

-- ============================================================
-- 5. What the players see
-- ============================================================

-- My team's counting tiles in its opened regions, who gained what, and my own
-- accounts. Null for anybody on no team.
create function regions_xp(p_game_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_team uuid := my_team_in_game(p_game_id);
begin
  if v_team is null then return null; end if;
  -- An answer that is already in is worth reading now, for whoever is waiting.
  if exists (select 1 from xp_requests q join net._http_response h on h.id = q.request_id
              where q.team_id = v_team and q.handled_at is null) then
    perform xp_tick(p_game_id);
  end if;

  return jsonb_build_object(
    'tiles', coalesce((
      select jsonb_agg(jsonb_build_object(
               'tile_id', x.tile_id, 'metric', x.metric, 'target', x.target, 'gained', x.gained,
               -- Accounts whose start is not read yet.
               'waiting', (select count(*) from xp_accounts a
                            where a.team_id = v_team and a.active and a.problem is null
                              and not exists (select 1 from xp_starts s where s.team_id = v_team
                                                 and s.rsn_key = a.rsn_key
                                                 and s.region = regions_region_at(t.position))),
               'players', coalesce((
                 select jsonb_agg(jsonb_build_object('name', g.name, 'gained', g.gained) order by g.gained desc, g.name)
                   from (select coalesce(p.display_name, a.rsn) as name,
                                sum(greatest(0, (a.figures ->> x.metric)::numeric - (s.figures ->> x.metric)::numeric)) as gained
                           from xp_starts s
                           join xp_accounts a on a.team_id = s.team_id and a.rsn_key = s.rsn_key
                           left join profiles p on p.id = a.profile_id
                          where s.team_id = v_team and s.region = regions_region_at(t.position)
                          group by 1) g
                  where g.gained > 0), '[]'::jsonb))
             order by t.position)
        from xp_counts(p_game_id) x join tiles t on t.id = x.tile_id
       where x.team_id = v_team), '[]'::jsonb),
    'me', coalesce((
      select jsonb_agg(jsonb_build_object(
               'rsn', a.rsn, 'read_at', a.read_at, 'problem', a.problem,
               'asking', a.problem is null and a.wanted_at is not null
                         and a.wanted_at > coalesce(a.read_at, '-infinity')
                         and a.wanted_at > now() - interval '5 minutes')
             order by a.rsn)
        from xp_accounts a
       where a.team_id = v_team and a.active and a.profile_id = auth.uid()), '[]'::jsonb));
end;
$$;

-- "Update me": read my accounts now. Once in five minutes for each.
create function regions_xp_update_me(p_game_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_team uuid := my_team_in_game(p_game_id);
  v_n    int;
begin
  if v_team is null then raise exception 'You are not a member of a team in this game'; end if;
  perform xp_sync_accounts(p_game_id);
  update xp_accounts
     set wanted_at = clock_timestamp(), retry_at = null
   where team_id = v_team and profile_id = auth.uid() and active
     and coalesce(read_at, '-infinity')   < now() - interval '5 minutes'
     and coalesce(wanted_at, '-infinity') < now() - interval '5 minutes';
  get diagnostics v_n = row_count;
  if v_n > 0 then perform xp_tick(p_game_id); end if;
  return v_n;
end;
$$;

-- ============================================================
-- 6. What the organiser sees and sets
-- ============================================================

create function admin_set_tile_counter(p_game_id uuid, p_tile_id uuid, p_metric text, p_target bigint)
returns void
language plpgsql security definer set search_path = public as $$
declare v_game games%rowtype;
begin
  if not may_manage_game(p_game_id) then raise exception 'Not your game'; end if;
  select * into v_game from games where id = p_game_id;
  if v_game.mode <> 'regions' then raise exception 'Only Region Bingo tiles can count XP'; end if;
  if v_game.status = 'finished' then raise exception 'The game is over'; end if;
  if p_metric is not null then
    if not (p_metric = any (xp_metrics())) then raise exception 'The site cannot count "%"', p_metric; end if;
    if coalesce(p_target, 0) < 1 then raise exception 'Say how much the team has to gain'; end if;
  end if;
  update tiles set wom_metric = p_metric, wom_target = case when p_metric is not null then p_target end
   where id = p_tile_id and game_id = p_game_id;
  if not found then raise exception 'No such tile in this game'; end if;
end;
$$;

create function admin_xp_tiles(p_game_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not may_manage_game(p_game_id) then raise exception 'Not your game'; end if;
  return jsonb_build_object(
    'tiles', coalesce((
      select jsonb_agg(jsonb_build_object('tile_id', t.id, 'metric', t.wom_metric, 'target', t.wom_target,
               'teams', coalesce((
                 select jsonb_agg(jsonb_build_object('team_id', x.team_id, 'gained', x.gained,
                          'done', exists (select 1 from tile_claims c where c.team_id = x.team_id
                                             and c.tile_id = t.id and c.status = 'completed')))
                   from xp_counts(p_game_id) x where x.tile_id = t.id), '[]'::jsonb))
             order by t.position)
        from tiles t where t.game_id = p_game_id and t.wom_metric is not null), '[]'::jsonb),
    'problems', coalesce((
      select jsonb_agg(jsonb_build_object('team_id', a.team_id, 'rsn', a.rsn, 'problem', a.problem,
                         'player', (select display_name from profiles where id = a.profile_id)) order by a.rsn)
        from xp_accounts a where a.game_id = p_game_id and a.active and a.problem is not null), '[]'::jsonb),
    'no_name', coalesce((
      select jsonb_agg(jsonb_build_object('team_id', te.id, 'player', p.display_name) order by p.display_name)
        from teams te join team_members m on m.team_id = te.id join profiles p on p.id = m.profile_id
       where te.game_id = p_game_id and rsn_key(p.rsn) is null
         and not exists (select 1 from profile_accounts a where a.profile_id = p.id)), '[]'::jsonb));
end;
$$;

-- ============================================================
-- 7. Who may call what
-- ============================================================

revoke execute on function xp_metrics()              from public, anon, authenticated;
revoke execute on function tiles_drop_counter()      from public, anon, authenticated;
revoke execute on function xp_figures(jsonb)         from public, anon, authenticated;
revoke execute on function xp_counts(uuid)           from public, anon, authenticated;
revoke execute on function xp_claim_done(uuid)       from public, anon, authenticated;
revoke execute on function xp_complete(uuid)         from public, anon, authenticated;
revoke execute on function xp_sync_accounts(uuid)    from public, anon, authenticated;
revoke execute on function xp_read_replies(uuid)     from public, anon, authenticated;
revoke execute on function xp_ask(uuid)              from public, anon, authenticated;
revoke execute on function xp_tick(uuid)             from public, anon, authenticated;
revoke execute on function xp_clock()                from public, anon, authenticated;
revoke execute on function region_unlocks_xp()       from public, anon, authenticated;

revoke execute on function regions_xp(uuid)                                from public, anon;
revoke execute on function regions_xp_update_me(uuid)                      from public, anon;
revoke execute on function admin_set_tile_counter(uuid, uuid, text, bigint) from public, anon;
revoke execute on function admin_xp_tiles(uuid)                            from public, anon;
grant  execute on function regions_xp(uuid)                                to authenticated;
grant  execute on function regions_xp_update_me(uuid)                      to authenticated;
grant  execute on function admin_set_tile_counter(uuid, uuid, text, bigint) to authenticated;
grant  execute on function admin_xp_tiles(uuid)                            to authenticated;
