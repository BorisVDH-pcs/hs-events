-- ============================================================
-- Region Bingo: a team competition on Wise Old Man
-- ============================================================
--
-- One public competition per game, so that every player can follow boss kills
-- and XP, not only the organiser. To look at only: tiles are still counted by
-- the site's own readings (20261229220000), from a region's opening.
--
--   * Made when the game starts, with every account of everybody on a team,
--     and the tabs the organiser picked. On unless switched off.
--   * Kept in step: once a minute what it should say (region_wom_want) is
--     compared with what was last sent, and only a difference is sent.
--   * Ends with the game. Deleted with the game, by a reset, and when the
--     organiser switches it off.
--
-- WHY THE http EXTENSION, NEXT TO pg_net. Wise Old Man changes a competition
-- with a PUT, and pg_net has no PUT. http also waits for the answer, so a
-- create cannot lose the verification code between two transactions, which is
-- what happened to a challenge on 2026-10-25. Because it waits, it is called
-- from the clock only, never while a player or an organiser is waiting.
--
-- Deleting stays with pg_net and challenge_wom_deletions (20261221130000).

create extension if not exists http with schema extensions;

-- CREDENTIALS: verification_code, issued once. RLS on, no policies.
create table region_wom (
  game_id           uuid        primary key references games(id) on delete cascade,
  enabled           boolean     not null default true,
  metrics           text[]      not null default array['overall', 'ehb'],
  competition_id    bigint,
  verification_code text,
  made_at           timestamptz,
  -- What Wise Old Man last accepted, in region_wom_want's shape.
  sent              jsonb,
  -- When it was last asked to read everybody again.
  refreshed_at      timestamptz,
  -- rsn_keys it refused: not a name, or a player who opted out over there.
  skipped           text[]      not null default '{}',
  problem           text,
  fails             int         not null default 0,
  retry_at          timestamptz,
  -- Waits for the organiser: 'lost', a create without an answer (there may be
  -- a competition), or 'gone', deleted over there.
  stopped           text        check (stopped in ('lost', 'gone'))
);
comment on table region_wom is
  'Region Bingo: the game''s team competition on Wise Old Man. CREDENTIALS: RLS on with no policies, so no client can read this.';
alter table region_wom enable row level security;
revoke all on region_wom from public, anon, authenticated;

-- ============================================================
-- 1. Talking to Wise Old Man
-- ============================================================

-- One request, and its answer. status is null when there was none.
create function region_wom_call(p_method text, p_path text, p_body jsonb, out status int, out body jsonb)
language plpgsql security definer set search_path = public as $$
declare v_res extensions.http_response;
begin
  perform extensions.http_set_curlopt('CURLOPT_CONNECTTIMEOUT_MS', '5000');
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '20000');
  v_res := extensions.http(row(p_method, challenge_wom_base() || p_path, array[]::extensions.http_header[],
                               'application/json', p_body::text)::extensions.http_request);
  status := v_res.status;
  begin
    body := v_res.content::jsonb;
  exception when others then
    body := null;   -- a gateway's page, say
  end;
exception when others then
  raise warning 'Wise Old Man, % %: %', p_method, p_path, sqlerrm;
  status := null; body := null;
end;
$$;

create function region_wom_time(p_at timestamptz) returns text
language sql immutable set search_path = public as $$
  select to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
$$;

-- What the competition should say now. An account is in one team only, and a
-- team without a single account is left out: Wise Old Man refuses both.
create function region_wom_want(p_game_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with acc as (
    select distinct on (rsn_key(n.rsn)) te.id as team_id, rsn_key(n.rsn) as k, btrim(n.rsn) as rsn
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
     order by rsn_key(n.rsn), te.slot, m.joined_at, n.rsn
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

-- A request that did not work: what to tell the organiser, and when to try again.
create function region_wom_failed(p_game_id uuid, p_status int, p_body jsonb, p_creating boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  w      region_wom%rowtype;
  v_code text := p_body ->> 'code';
  v_new  text[];
  v_more text[];
begin
  select * into w from region_wom where game_id = p_game_id;

  -- Names it will not have are left out, and everybody else goes in.
  if v_code in ('OPTED_OUT_PARTICIPANTS_FOUND', 'INVALID_USERNAMES_FOUND')
     and jsonb_typeof(p_body -> 'data') = 'array' then
    select array_agg(distinct rsn_key(x)) into v_more
      from jsonb_array_elements_text(p_body -> 'data') x
     where rsn_key(x) is not null and not (rsn_key(x) = any (w.skipped));
    if v_more is not null then
      update region_wom set skipped = w.skipped || v_more, problem = null, retry_at = null where game_id = p_game_id;
      return;
    end if;
  end if;

  if not p_creating and p_status = 404 then
    update region_wom
       set stopped = 'gone', competition_id = null, verification_code = null, sent = null,
           problem = 'The competition was deleted on Wise Old Man.'
     where game_id = p_game_id;
  -- No answer, or one that is not theirs. It may have been made all the same,
  -- so it is not asked for again by itself.
  elsif p_creating and (p_status is null or v_code is null) and p_status is distinct from 429 then
    update region_wom
       set stopped = 'lost',
           problem = 'Wise Old Man did not answer. It may have made the competition: look for the game there by name.'
     where game_id = p_game_id;
  else
    update region_wom
       set fails = w.fails + 1,
           retry_at = clock_timestamp() + least(w.fails + 1, 6) * interval '5 minutes',
           problem = case when p_status is null or p_status >= 500 or p_status = 429
                          then 'Wise Old Man is not answering. The site keeps trying.'
                          else 'Wise Old Man said: ' || coalesce(nullif(left(p_body ->> 'message', 200), ''), 'no') end
     where game_id = p_game_id;
  end if;
end;
$$;

-- ============================================================
-- 2. The clock
-- ============================================================

create function region_wom_tick(p_game_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  g      games%rowtype;
  w      region_wom%rowtype;
  v_now  timestamptz := clock_timestamp();
  v_want jsonb;
  v_end  timestamptz;
  r      record;
begin
  select * into g from games where id = p_game_id;
  if not found or g.mode <> 'regions' or g.status not in ('active', 'finished') then return; end if;
  if g.status = 'active' then
    insert into region_wom (game_id) values (p_game_id) on conflict do nothing;
  end if;
  select * into w from region_wom where game_id = p_game_id for update skip locked;
  if not found or not w.enabled or w.stopped is not null or w.retry_at > v_now then return; end if;

  -- Over, and earlier than the competition thinks.
  if g.status = 'finished' then
    if w.competition_id is null then return; end if;
    v_end := greatest(g.ended_at, w.made_at + interval '2 minutes');   -- never before its start
    if v_end is null or (w.sent ->> 'endsAt')::timestamptz <= v_end then return; end if;
    v_want := jsonb_build_object('endsAt', region_wom_time(v_end));
    select * into r from region_wom_call('PUT', '/competitions/' || w.competition_id,
                                         v_want || jsonb_build_object('verificationCode', w.verification_code));
    if r.status between 200 and 299 then
      update region_wom set sent = sent || v_want, problem = null, fails = 0, retry_at = null where game_id = p_game_id;
    else
      perform region_wom_failed(p_game_id, r.status, r.body, false);
    end if;
    return;
  end if;

  v_want := region_wom_want(p_game_id);
  if v_want -> 'teams' = '[]'::jsonb then
    update region_wom set problem = 'Nobody on a team has a RuneScape name on the site.' where game_id = p_game_id;
    return;
  end if;

  if w.competition_id is null then
    if g.ends_at is null or g.ends_at < v_now + interval '5 minutes' then
      update region_wom set problem = 'Wise Old Man needs an end time. Set one for this game.' where game_id = p_game_id;
      return;
    end if;
    -- A little in the future: it refuses a start that has passed.
    select * into r from region_wom_call('POST', '/competitions',
      v_want || jsonb_build_object('startsAt', region_wom_time(v_now + interval '90 seconds')));
    if r.status between 200 and 299 and coalesce(r.body #>> '{competition,id}', '') ~ '^\d{1,15}$'
       and coalesce(r.body ->> 'verificationCode', '') <> '' then
      update region_wom
         set competition_id = (r.body #>> '{competition,id}')::bigint, verification_code = r.body ->> 'verificationCode',
             made_at = v_now, refreshed_at = v_now, sent = v_want, problem = null, fails = 0, retry_at = null
       where game_id = p_game_id;
    else
      perform region_wom_failed(p_game_id, r.status, r.body, true);
    end if;

  elsif v_want is distinct from w.sent then
    select * into r from region_wom_call('PUT', '/competitions/' || w.competition_id,
                                         v_want || jsonb_build_object('verificationCode', w.verification_code));
    if r.status between 200 and 299 then
      update region_wom set sent = v_want, problem = null, fails = 0, retry_at = null where game_id = p_game_id;
    else
      perform region_wom_failed(p_game_id, r.status, r.body, false);
    end if;

  -- Once a day, and once in the last half hour, everybody it has not read for
  -- a while. Their own button, one request.
  elsif w.refreshed_at < v_now - interval '24 hours'
     or (g.ends_at > v_now and v_now >= g.ends_at - interval '30 minutes'
         and w.refreshed_at < g.ends_at - interval '30 minutes') then
    select * into r from region_wom_call('POST', '/competitions/' || w.competition_id || '/update-all',
                                         jsonb_build_object('verificationCode', w.verification_code));
    update region_wom set refreshed_at = v_now, problem = null where game_id = p_game_id;
    if r.status = 404 then perform region_wom_failed(p_game_id, r.status, r.body, false); end if;

  elsif w.problem is not null then
    update region_wom set problem = null, fails = 0 where game_id = p_game_id;
  end if;
end;
$$;

create function region_wom_clock() returns void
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
  end loop;
end;
$$;
comment on function region_wom_clock() is
  'Makes and updates the Wise Old Man competitions of Region Bingo games. Run every minute by pg_cron.';

do $do$
begin
  if to_regnamespace('cron') is null then return; end if;
  perform cron.schedule('hs-region-wom', '* * * * *', 'select public.region_wom_clock()');
end;
$do$;

-- ============================================================
-- 3. Taking it down
-- ============================================================

-- Called by admin_delete_game before the game goes (20261221130000), and below.
-- Now for a Region Bingo's competition as well as a challenge's.
create or replace function challenge_wom_destroy(p_game_id uuid)
returns bigint
language plpgsql
security definer set search_path = public as $fn$
declare
  v_id   bigint;
  v_code text;
  v_req  bigint;
begin
  select competition_id, verification_code into v_id, v_code from challenge_wom where game_id = p_game_id;
  if not found then
    select competition_id, verification_code into v_id, v_code from region_wom where game_id = p_game_id for update;
  end if;
  -- No competition: the other board modes, and a game that never made one.
  if v_id is null then return null; end if;
  -- Linked by hand without its code: WOM would only refuse.
  if coalesce(btrim(v_code), '') = '' then return null; end if;

  v_req := challenge_wom_send_delete(v_id, v_code);

  insert into challenge_wom_deletions
    (request_id, competition_id, verification_code, game_id, game_name, requested_by)
  values (v_req, v_id, v_code, p_game_id,
          (select name from games where id = p_game_id), auth.uid());

  return v_req;
end;
$fn$;

create function region_wom_clear(p_game_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform challenge_wom_destroy(p_game_id);
  update region_wom
     set competition_id = null, verification_code = null, made_at = null, sent = null, refreshed_at = null,
         skipped = '{}', problem = null, fails = 0, retry_at = null, stopped = null
   where game_id = p_game_id;
end;
$$;

-- Back to preparation: the next start makes a new one, from the new start.
create function games_region_wom_reset() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform region_wom_clear(new.id);
  return null;
end;
$$;
create trigger games_region_wom_reset after update of status on games
  for each row when (new.mode = 'regions' and old.status in ('active', 'finished') and new.status in ('setup', 'placement'))
  execute function games_region_wom_reset();

-- ============================================================
-- 4. What the players and the organiser see
-- ============================================================

do $patch$
declare
  v_def text := replace(pg_get_functiondef('regions_state(uuid,uuid)'::regprocedure), E'\r', '');
  v_old constant text := $o$    'passive',     v_game.region_passive,$o$;
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'nothing patched -- regions_state is not as expected';
  end if;
  execute replace(v_def, v_old, v_old || $n$
    -- The Wise Old Man competition, and the tab to open it on.
    'wom',         (select jsonb_build_object('id', w.competition_id, 'metric', w.metrics[1])
                      from region_wom w where w.game_id = p_game_id and w.competition_id is not null),$n$);
end;
$patch$;

-- Never the code.
create function admin_region_wom(p_game_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare w region_wom%rowtype;
begin
  if not may_manage_game(p_game_id) then raise exception 'Not your game'; end if;
  select * into w from region_wom where game_id = p_game_id;
  return jsonb_build_object(
    'enabled',        coalesce(w.enabled, true),
    'metrics',        to_jsonb(coalesce(w.metrics, array['overall', 'ehb'])),
    'competition_id', w.competition_id,
    'has_code',       w.verification_code is not null,
    'tried',          coalesce(w.stopped = 'lost', false),
    'stopped',        w.stopped,
    'problem',        w.problem,
    'skipped',        to_jsonb(coalesce(w.skipped, '{}')));
end;
$$;

create function admin_set_region_wom(p_game_id uuid, p_enabled boolean, p_metrics text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_game games%rowtype;
  v_list text[];
begin
  if not may_manage_game(p_game_id) then raise exception 'Not your game'; end if;
  select * into v_game from games where id = p_game_id;
  if v_game.mode <> 'regions' then raise exception 'Only Region Bingo has a team competition'; end if;
  if v_game.status = 'finished' then raise exception 'The game is over'; end if;

  select array_agg(m order by first_at) into v_list
    from (select lower(btrim(x)) as m, min(i) as first_at
            from unnest(p_metrics) with ordinality as t(x, i)
           where btrim(x) <> '' group by 1) d;
  if v_list is null then raise exception 'Pick at least one boss or skill'; end if;
  if cardinality(v_list) > 40 then raise exception 'Forty at most'; end if;
  if exists (select 1 from unnest(v_list) m where m !~ '^[a-z][a-z0-9_]*$') then
    raise exception 'That is not a Wise Old Man metric';
  end if;

  insert into region_wom (game_id, enabled, metrics) values (p_game_id, coalesce(p_enabled, true), v_list)
  on conflict (game_id) do update set enabled = excluded.enabled, metrics = excluded.metrics, retry_at = null;
  if not coalesce(p_enabled, true) then perform region_wom_clear(p_game_id); end if;
  return admin_region_wom(p_game_id);
end;
$$;

-- "Try again": after a lost or deleted competition, or names that were refused.
create function admin_region_wom_retry(p_game_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not may_manage_game(p_game_id) then raise exception 'Not your game'; end if;
  update region_wom set stopped = null, problem = null, fails = 0, retry_at = null, skipped = '{}'
   where game_id = p_game_id;
  return admin_region_wom(p_game_id);
end;
$$;

revoke execute on function region_wom_call(text, text, jsonb)              from public, anon, authenticated;
revoke execute on function region_wom_time(timestamptz)                    from public, anon, authenticated;
revoke execute on function region_wom_want(uuid)                           from public, anon, authenticated;
revoke execute on function region_wom_failed(uuid, int, jsonb, boolean)    from public, anon, authenticated;
revoke execute on function region_wom_tick(uuid)                           from public, anon, authenticated;
revoke execute on function region_wom_clock()                              from public, anon, authenticated;
revoke execute on function region_wom_clear(uuid)                          from public, anon, authenticated;
revoke execute on function games_region_wom_reset()                        from public, anon, authenticated;
revoke execute on function challenge_wom_destroy(uuid)                     from public, anon, authenticated;
revoke execute on function admin_region_wom(uuid)                          from public, anon;
revoke execute on function admin_set_region_wom(uuid, boolean, text[])     from public, anon;
revoke execute on function admin_region_wom_retry(uuid)                    from public, anon;
grant  execute on function admin_region_wom(uuid)                          to authenticated;
grant  execute on function admin_set_region_wom(uuid, boolean, text[])     to authenticated;
grant  execute on function admin_region_wom_retry(uuid)                    to authenticated;
