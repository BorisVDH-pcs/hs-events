-- Challenge: count several Wise Old Man metrics at once, and change them while
-- the event runs.
--
-- 2026-12-07: Raid of the Week ran on Theatre of Blood alone, and the organiser
-- wanted Theatre of Blood and its Hard Mode counted together -- or simply every
-- raid. An event could name one metric, chosen at creation and fixed from then.
--
-- ONE COMPETITION STILL DOES IT. A Wise Old Man competition has one metric of
-- its own, but GET /competitions/:id?metric=X reads the same competition by any
-- other: the same participants, the same start and end snapshots, that metric's
-- start, end and gain. Checked on 2026-12-07 against a running Theatre of Blood
-- competition: ?metric=theatre_of_blood_hard_mode and ?metric=tombs_of_amascut
-- each answered with their own figures, in `progress` and in `deltas[0]` alike,
-- with `deltas[0].metric` naming the metric asked for. So nothing new is made on
-- WOM: the pulse reads the competition once per metric and the figure is the
-- sum. The competition's own metric no longer matters, and WOM's page for it
-- shows only that one.
--
-- CHANGING THE LIST RECOUNTS FROM THE START. WOM keeps every participant's
-- start snapshot, so a raid added on Thursday counts the raids done since the
-- event began, not since Thursday. That is the only reading WOM can give, and it
-- is the fair one: everybody is counted over the same window.
--
-- Additive for every event that exists: the one metric becomes a list of one,
-- the figures already fetched are kept as that metric's share, and nothing a
-- running event shows moves until the next pulse brings the same numbers back.

-- ============================================================
-- 1. The list
-- ============================================================
-- `wom_metric` stays, as the FIRST of the list. Every function that asks
-- "does this event count anything on WOM" asks it of that column, and the
-- competition is still created with it. A trigger keeps the two in step, so
-- admin_new_challenge, which writes only `wom_metric`, needs no change.

alter table challenge_setup add column wom_metrics text[];

update challenge_setup
   set wom_metrics = array[wom_metric]
 where wom_metric is not null;

create or replace function challenge_setup_sync_metrics()
returns trigger
language plpgsql
set search_path = public as $fn$
begin
  if new.wom_metrics is not null and cardinality(new.wom_metrics) = 0 then
    new.wom_metrics := null;
  end if;

  if new.wom_metrics is null then
    new.wom_metrics := case when new.wom_metric is null then null
                            else array[new.wom_metric] end;
  else
    new.wom_metric := new.wom_metrics[1];
  end if;
  return new;
end;
$fn$;

revoke execute on function challenge_setup_sync_metrics() from public, anon, authenticated;

create trigger challenge_setup_sync_metrics
  before insert or update on challenge_setup
  for each row execute function challenge_setup_sync_metrics();

alter table challenge_setup add constraint challenge_setup_wom_metrics_check
  check ((wom_metric is null) = (wom_metrics is null)
         and (wom_metrics is null
              or (cardinality(wom_metrics) between 1 and 12
                  and wom_metrics[1] = wom_metric)));

comment on column challenge_setup.wom_metrics is
  'Every WOM metric the event counts, summed. The first is wom_metric, which the competition was made with.';

-- ============================================================
-- 2. Each metric's share, kept apart
-- ============================================================
-- The replies arrive one metric at a time, so each one is written to its own
-- key and the figure is summed from them -- never added to, so a reply read
-- twice lands on the same number, and a metric taken off the list simply stops
-- being summed.

alter table challenge_entries
  add column wom_parts jsonb not null default '{}'::jsonb;
alter table challenge_entry_accounts
  add column wom_parts jsonb not null default '{}'::jsonb;

comment on column challenge_entries.wom_parts is
  '{metric: {start, end, gained}} as WOM last answered each one. wom_gained is their sum over the setup''s list.';

-- What has already been fetched becomes the share of the one metric it was.
update challenge_entries e
   set wom_parts = jsonb_build_object(s.wom_metric, jsonb_build_object(
                     'start', e.wom_start, 'end', e.wom_end, 'gained', e.wom_gained))
  from challenge_setup s
 where s.game_id = e.game_id
   and s.wom_metric is not null
   and e.wom_gained is not null;

update challenge_entry_accounts a
   set wom_parts = jsonb_build_object(s.wom_metric, jsonb_build_object(
                     'start', a.wom_start, 'end', a.wom_end, 'gained', a.wom_gained))
  from challenge_entries e
  join challenge_setup s on s.game_id = e.game_id
 where e.id = a.entry_id
   and s.wom_metric is not null
   and a.wom_gained is not null;

-- Which metric a fetch asked for. Null on the rows from before this, which
-- were all the competition's own metric.
alter table challenge_fetch_log add column metric text;

-- ============================================================
-- 3. Summing
-- ============================================================

create or replace function challenge_wom_sum(p_parts jsonb, p_metrics text[], p_key text)
returns bigint
language sql immutable
set search_path = public as $fn$
  select sum((p_parts -> m ->> p_key)::bigint) from unnest(p_metrics) as m;
$fn$;

-- The figures every screen reads, from the shares, over the list as it stands.
-- Run after every reply and after every change to the list.
create or replace function challenge_wom_roll(p_game_id uuid)
returns void
language plpgsql
security definer set search_path = public as $fn$
declare
  v_metrics text[];
begin
  select wom_metrics into v_metrics from challenge_setup where game_id = p_game_id;
  if v_metrics is null then return; end if;

  -- Only rows WOM has answered for. An entry with no shares yet keeps its
  -- null, which every screen already reads as "nothing yet".
  update challenge_entries e
     set wom_start  = challenge_wom_sum(e.wom_parts, v_metrics, 'start'),
         wom_end    = challenge_wom_sum(e.wom_parts, v_metrics, 'end'),
         wom_gained = challenge_wom_sum(e.wom_parts, v_metrics, 'gained')
   where e.game_id = p_game_id
     and e.wom_parts <> '{}'::jsonb;

  update challenge_entry_accounts a
     set wom_start  = challenge_wom_sum(a.wom_parts, v_metrics, 'start'),
         wom_end    = challenge_wom_sum(a.wom_parts, v_metrics, 'end'),
         wom_gained = challenge_wom_sum(a.wom_parts, v_metrics, 'gained')
    from challenge_entries e
   where e.id = a.entry_id
     and e.game_id = p_game_id
     and a.wom_parts <> '{}'::jsonb;

  -- The all_accounts roll-up, moved here from challenge_reconcile unchanged:
  -- REPLACED by the sum of the accounts, never added to.
  update challenge_entries e
     set wom_gained = coalesce((select sum(a.wom_gained)
                                  from challenge_entry_accounts a
                                 where a.entry_id = e.id), e.wom_gained),
         wom_found  = coalesce((select bool_or(a.wom_found)
                                  from challenge_entry_accounts a
                                 where a.entry_id = e.id), e.wom_found)
   where e.game_id = p_game_id
     and exists (select 1 from challenge_setup c
                  where c.game_id = p_game_id and c.all_accounts);
end;
$fn$;

revoke execute on function challenge_wom_sum(jsonb, text[], text) from public, anon, authenticated;
revoke execute on function challenge_wom_roll(uuid)               from public, anon, authenticated;

-- ============================================================
-- 4. The pulse: one read per metric
-- ============================================================
-- As 20261026130200 had it, but for the loop. Seven raids is seven requests a
-- minute at most, inside the twenty WOM allows without a key, and the in-flight
-- check below covers the whole batch.

create or replace function challenge_fetch(p_game_id uuid)
returns bigint
language plpgsql
security definer set search_path = public as $fn$
declare
  v_setup  challenge_setup%rowtype;
  v_wom    challenge_wom%rowtype;
  v_metric text;
  v_req    bigint;
begin
  v_setup := challenge_setup_for(p_game_id);

  select * into v_wom from challenge_wom where game_id = p_game_id;
  if not found then return null; end if;   -- no competition yet, nothing to ask

  -- Anyone the competition does not have yet. Rate-limited in its own right,
  -- and a no-op when there is nobody, so this costs a cheap count on the
  -- common pass.
  perform challenge_wom_add(p_game_id);

  -- The rate limit. A fetch already in flight, or standings written less than
  -- a minute ago, means somebody else has just done this.
  if exists (select 1 from challenge_fetch_log
              where game_id = p_game_id and purpose = 'fetch'
                and handled_at is null and created_at > now() - interval '2 minutes') then
    return null;
  end if;
  if v_wom.fetched_at is not null and v_wom.fetched_at > now() - interval '1 minute' then
    return null;
  end if;

  foreach v_metric in array coalesce(v_setup.wom_metrics, array[v_setup.wom_metric]) loop
    select net.http_get(
      url := challenge_wom_base() || '/competitions/' || v_wom.competition_id
             || '?metric=' || v_metric,
      -- See 130200: pg_net defaults to five seconds, and WOM needs more.
      timeout_milliseconds := challenge_wom_timeout()
    ) into v_req;

    insert into challenge_fetch_log (request_id, game_id, purpose, metric)
    values (v_req, p_game_id, 'fetch', v_metric);
  end loop;

  return v_req;
end;
$fn$;

-- ============================================================
-- 5. Reading the replies
-- ============================================================
-- Re-emitted whole from 20261026130100, as every change to it has been. Only
-- the 'fetch' branch differs: it writes the reply into that metric's share
-- rather than over the figure, and the figure is summed once the pass is done.
--
-- `fetched_at` now means "a whole batch is in": it is written only when no
-- read of the latest batch is still out. challenge_tick ends an event on
-- figures younger than fifteen minutes, and one raid of seven is not that.

create or replace function challenge_reconcile(p_game_id uuid)
returns int
language plpgsql
security definer set search_path = public as $fn$
declare
  r         record;
  v_res     record;
  v_body    jsonb;
  v_ok      boolean;
  v_n       int := 0;
  v_setup   challenge_setup%rowtype;
  v_metric  text;
  v_fetched boolean := false;
begin
  v_setup := challenge_setup_for(p_game_id);

  for r in
    select request_id, purpose, entry_ids, account_ids, metric from challenge_fetch_log
     where game_id = p_game_id and handled_at is null
     order by created_at
  loop
    select status_code, content into v_res
      from net._http_response where id = r.request_id;

    -- Still in flight. Leave it; the next pass will find it.
    if not found then continue; end if;

    v_ok := v_res.status_code between 200 and 299;
    begin
      v_body := v_res.content::jsonb;
    exception when others then
      v_body := null;   -- answered with something that is not JSON
    end;

    -- ALREADY COMPETING IS NOT A FAILURE. WOM says it when every name sent is
    -- already on the competition, which is what a retry after a dropped reply
    -- looks like, and what correcting a name back to the old one looks like.
    if r.purpose = 'add' and not v_ok
       and (v_body ->> 'code') = 'ALL_PLAYERS_ALREADY_COMPETING' then
      v_ok := true;
      v_body := coalesce(v_body, '{}'::jsonb);
    end if;

    if not v_ok or v_body is null then
      update challenge_fetch_log set handled_at = now() where request_id = r.request_id;
      continue;
    end if;

    if r.purpose = 'create' then
      insert into challenge_wom (game_id, competition_id, verification_code)
      select p_game_id,
             coalesce((v_body -> 'competition' ->> 'id')::bigint, (v_body ->> 'id')::bigint),
             coalesce(v_body ->> 'verificationCode', '')
       where coalesce((v_body -> 'competition' ->> 'id')::bigint, (v_body ->> 'id')::bigint) is not null
      on conflict (game_id) do nothing;

      update challenge_entries e
         set wom_added_at = now()
       where e.game_id = p_game_id
         and e.rsn is not null
         and e.wom_added_at is null
         and exists (select 1 from challenge_wom w where w.game_id = p_game_id);

      -- The competition is created from the entries that exist at the start,
      -- and challenge_wom_create sends their account names too, so the rows
      -- behind them are on it just the same.
      update challenge_entry_accounts a
         set wom_added_at = now()
        from challenge_entries e
       where e.id = a.entry_id
         and e.game_id = p_game_id
         and a.wom_added_at is null
         and exists (select 1 from challenge_wom w where w.game_id = p_game_id);

    elsif r.purpose = 'add' then
      -- Exactly the rows whose names went in this request. Anyone who joined
      -- while it was in flight was not in it and stays unadded, so the next
      -- pulse picks them up.
      update challenge_entries
         set wom_added_at = now()
       where id = any (coalesce(r.entry_ids, '{}'::uuid[]));

      update challenge_entry_accounts
         set wom_added_at = now()
       where id = any (coalesce(r.account_ids, '{}'::uuid[]));

    elsif r.purpose = 'drop' then
      null;   -- nothing to record; a name that would not come off is harmless

    else
      -- Which metric this reply is. A row from before 20261207120000 has none
      -- and was a read of the competition's own metric. `deltas[0].metric`
      -- says it too, and is trusted over the log when the two disagree.
      v_metric := coalesce(v_body -> 'participations' -> 0 -> 'deltas' -> 0 ->> 'metric',
                           r.metric, v_setup.wom_metric);

      -- MINUS ONE IS NOT A SCORE. It is WOM for "this player is not ranked on
      -- the hiscores for this metric". Null is what the screen already reads
      -- as "nothing yet".
      update challenge_entries e
         set wom_parts  = e.wom_parts || jsonb_build_object(v_metric, jsonb_build_object(
               'start',  nullif(coalesce((p.v -> 'deltas' -> 0 -> 'values' ->> 'start')::bigint,
                                         (p.v -> 'progress' ->> 'start')::bigint), -1),
               'end',    nullif(coalesce((p.v -> 'deltas' -> 0 -> 'values' ->> 'end')::bigint,
                                         (p.v -> 'progress' ->> 'end')::bigint), -1),
               'gained', greatest(coalesce((p.v -> 'deltas' -> 0 -> 'values' ->> 'gained')::bigint,
                                           (p.v -> 'progress' ->> 'gained')::bigint), 0))),
             wom_found  = ((p.v -> 'player' ->> 'updatedAt') is not null
                           and coalesce(p.v -> 'player' ->> 'status', 'active') = 'active')
        from jsonb_array_elements(coalesce(v_body -> 'participations', '[]'::jsonb)) as p(v)
       where e.game_id = p_game_id
         and challenge_rsn_key(e.rsn) is not null
         and challenge_rsn_key(e.rsn) = any (array[
               challenge_rsn_key(p.v -> 'player' ->> 'username'),
               challenge_rsn_key(p.v -> 'player' ->> 'displayName')]);

      -- The same reply, read again for the account rows, with the same rules.
      update challenge_entry_accounts a
         set wom_parts  = a.wom_parts || jsonb_build_object(v_metric, jsonb_build_object(
               'start',  nullif(coalesce((p.v -> 'deltas' -> 0 -> 'values' ->> 'start')::bigint,
                                         (p.v -> 'progress' ->> 'start')::bigint), -1),
               'end',    nullif(coalesce((p.v -> 'deltas' -> 0 -> 'values' ->> 'end')::bigint,
                                         (p.v -> 'progress' ->> 'end')::bigint), -1),
               'gained', greatest(coalesce((p.v -> 'deltas' -> 0 -> 'values' ->> 'gained')::bigint,
                                           (p.v -> 'progress' ->> 'gained')::bigint), 0))),
             wom_found  = ((p.v -> 'player' ->> 'updatedAt') is not null
                           and coalesce(p.v -> 'player' ->> 'status', 'active') = 'active')
        from jsonb_array_elements(coalesce(v_body -> 'participations', '[]'::jsonb)) as p(v),
             challenge_entries e
       where e.id = a.entry_id
         and e.game_id = p_game_id
         and rsn_key(a.rsn) = any (array[
               rsn_key(p.v -> 'player' ->> 'username'),
               rsn_key(p.v -> 'player' ->> 'displayName')]);

      v_fetched := true;
    end if;

    update challenge_fetch_log set handled_at = now() where request_id = r.request_id;
    v_n := v_n + 1;
  end loop;

  if v_fetched then
    perform challenge_wom_roll(p_game_id);

    update challenge_wom
       set fetched_at = now()
     where game_id = p_game_id
       and not exists (select 1 from challenge_fetch_log
                        where game_id = p_game_id and purpose = 'fetch'
                          and handled_at is null
                          and created_at > now() - interval '2 minutes');
  end if;

  return v_n;
end;
$fn$;

-- ============================================================
-- 6. Changing the list
-- ============================================================
-- Before the start or while it runs; not once it has finished, when the ladder
-- is the result. The figures are re-summed at once from the shares already
-- fetched, and the pulse is told to fetch now rather than wait out its minute,
-- so a metric just added shows within a pulse.
--
-- An event that counts nothing on WOM stays that way: putting a WOM figure on
-- one that is running would need a competition made mid-week, which is not
-- this button's job.

create or replace function admin_challenge_set_metrics(p_game_id uuid, p_metrics text[])
returns jsonb
language plpgsql
security definer set search_path = public as $fn$
declare
  v_setup  challenge_setup%rowtype;
  v_status text;
  v_list   text[];
begin
  v_setup := challenge_setup_for(p_game_id);
  if not may_manage_game(p_game_id) then raise exception 'Not your game'; end if;

  select status::text into v_status from games where id = p_game_id;
  if v_status = 'finished' then
    raise exception 'This event has finished, so what it counted is settled';
  end if;
  if v_setup.wom_metric is null then
    raise exception 'This event does not count anything on Wise Old Man';
  end if;

  -- Tidied, deduplicated, in the order given.
  select array_agg(m order by first_at)
    into v_list
    from (select lower(btrim(x)) as m, min(i) as first_at
            from unnest(p_metrics) with ordinality as t(x, i)
           where coalesce(btrim(x), '') <> ''
           group by lower(btrim(x))) as d;

  if v_list is null then
    raise exception 'Pick at least one thing to count';
  end if;
  if cardinality(v_list) > 12 then
    raise exception 'Twelve at most';
  end if;
  -- WOM's spellings are lower case and underscores. Anything else would go
  -- into a URL, so it is refused here rather than sent.
  if exists (select 1 from unnest(v_list) as m where m !~ '^[a-z][a-z0-9_]*$') then
    raise exception 'That is not a Wise Old Man metric';
  end if;

  update challenge_setup set wom_metrics = v_list where game_id = p_game_id;

  perform challenge_wom_roll(p_game_id);
  update challenge_wom set fetched_at = null where game_id = p_game_id;

  return to_jsonb(v_list);
end;
$fn$;

revoke execute on function admin_challenge_set_metrics(uuid, text[]) from public, anon;
grant  execute on function admin_challenge_set_metrics(uuid, text[]) to authenticated;

-- ============================================================
-- 7. Telling the screens about it
-- ============================================================
-- challenge_list as 20261026130100 left it, plus `wom_metrics`.

create or replace function challenge_list()
returns jsonb
language plpgsql stable
security definer set search_path = public as $fn$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then return '[]'::jsonb; end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'game_id',        g.id,
             'name',           g.name,
             'status',         g.status,
             'starts_at',      g.starts_at,
             'ends_at',        g.ends_at,
             'created_at',     g.created_at,
             'solo',           s.solo,
             'wom_metric',     s.wom_metric,
             'wom_metrics',    s.wom_metrics,
             'declared_label', s.declared_label,
             'declared_unit',  s.declared_unit,
             'ranked_by',      s.ranked_by,
             'all_accounts',   s.all_accounts,
             -- A count, never a list. Who has signed up stays the organiser's
             -- business until the event starts (challenge_standings says so
             -- and returns nothing before then); how many have is what makes
             -- a player join, and it gives nobody away.
             'entrants',       (select count(*) from challenge_entries e
                                 where e.game_id = g.id),
             'joined',         exists (select 1 from challenge_entries e
                                        where e.game_id = g.id and e.profile_id = v_uid))
           -- Open for sign-ups first, then running, then the ones just gone.
           order by case g.status when 'setup' then 0 when 'active' then 1 else 2 end,
                    g.ends_at desc nulls last, g.created_at desc)
      from games g
      join challenge_setup s on s.game_id = g.id
     where g.mode = 'challenge'
       and (
         -- Everything open or running, to everyone: a weekly event the clan
         -- cannot see is a weekly event nobody enters.
         g.status in ('setup', 'placement', 'active')
         -- Plus the recent ones this player was actually in, so a ladder can
         -- be looked at the morning after. Two weeks, then it leaves the list
         -- rather than growing it forever.
         or (exists (select 1 from challenge_entries e
                      where e.game_id = g.id and e.profile_id = v_uid)
             and coalesce(g.ended_at, g.created_at) > now() - interval '14 days')
         -- And every one an organiser runs, however old. The console needs the
         -- setup row to draw a finished event at all, and this is the only
         -- call that carries it; may_manage_game is the same gate every
         -- admin_challenge_* function uses.
         or may_manage_game(g.id)
       )), '[]'::jsonb);
end;
$fn$;

revoke execute on function challenge_list() from public, anon;
grant  execute on function challenge_list() to authenticated;

-- ============================================================
-- 8. The winner's line names everything that was counted
-- ============================================================
-- challenge_do_end as 20261026150000 left it, but for `label`. It was
-- coalesce(declared_label, wom_metric), which on an event ranked on WOM with a
-- loot value beside it named the loot value under a kill count. Now it is
-- whatever ranked: the metrics, comma-separated, or the declared label.

create or replace function challenge_do_end(p_game_id uuid)
returns uuid
language plpgsql
security definer set search_path = public as $fn$
declare
  v_game   games%rowtype;
  v_setup  challenge_setup%rowtype;
  v_top    record;
  v_reason text;
begin
  v_setup := challenge_setup_for(p_game_id);
  select * into v_game from games where id = p_game_id;

  v_reason := case when v_game.ends_at is not null and now() >= v_game.ends_at
                   then 'time_up' else 'admin' end;

  select * into v_top from challenge_standings(p_game_id) where place = 1;

  update games
     set status = 'finished', ended_at = now(), ended_reason = v_reason,
         winner_team_id = case when v_setup.solo then null else v_top.team_id end
   where id = p_game_id;

  insert into game_events (game_id, team_id, type, payload)
  values (p_game_id, case when v_setup.solo then null else v_top.team_id end,
          'challenge_ended',
          jsonb_build_object(
            'reason', v_reason,
            'solo', v_setup.solo,
            'winner_name', v_top.name,
            'winner_profile_id', v_top.profile_id,
            'score', v_top.ranked,
            'ranked_by', v_setup.ranked_by,
            'label', case when v_setup.ranked_by = 'wom'
                          then array_to_string(v_setup.wom_metrics, ',')
                          else v_setup.declared_label end,
            'unit', v_setup.declared_unit));

  return case when v_setup.solo then null else v_top.team_id end;
end;
$fn$;

revoke execute on function challenge_do_end(uuid) from public, anon, authenticated;
