-- ============================================================
-- Discord: no faster than Discord allows, and refused messages again
-- ============================================================
--
-- Every move posted to Discord the moment it was saved, a message of its own.
-- Discord takes about thirty messages a minute per channel and refuses the
-- rest, and a refused message was gone: the feed row had been marked as sent
-- when the request was queued, and relay_reconcile(), which puts that right,
-- was only ever run by hand. In a rehearsal with 60 players on a local copy
-- that lost 101 lines, "Time's up, … wins" among them.
--
-- So now:
--   * a channel gets a message at most every 2.5 seconds. The first move after
--     a quiet moment still goes out at once; what follows on its heels waits;
--   * hs-relay, a pg_cron job, sends what is waiting every ten seconds, up to
--     twenty lines in one message;
--   * what Discord refused (429), or could not take just then (5xx, no
--     answer), goes back in the queue by itself.
--
-- A database without the scheduler goes on exactly as before: with nobody to
-- send what waits, nothing may be made to wait.

-- Which channel a request was for (null: the game's shared one), and whether
-- its answer has been looked at.
alter table discord_relay_log add column if not exists team_id uuid references teams(id) on delete cascade;
alter table discord_relay_log add column if not exists checked_at timestamptz;
create index if not exists discord_relay_log_channel_idx on discord_relay_log (game_id, created_at desc);
create index if not exists discord_relay_log_unchecked_idx on discord_relay_log (request_id) where checked_at is null;
-- History is settled: without this the first run would send old refusals again.
update discord_relay_log set checked_at = now() where checked_at is null;

create or replace function relay_scheduled()
returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_ok boolean := false;
begin
  if to_regclass('cron.job') is null then return false; end if;
  execute 'select exists (select 1 from cron.job where jobname = ''hs-relay'' and active)' into v_ok;
  return v_ok;
end;
$$;

create or replace function relay_flush(
  p_game_id uuid, p_team_id uuid, p_url text, p_limit int, p_team_channel boolean
) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_paced boolean := relay_scheduled();
  v_ids   uuid[];
  v_body  text;
  v_req   bigint;
begin
  if v_paced and exists (
       select 1 from discord_relay_log l
        where l.game_id = p_game_id
          and l.team_id is not distinct from (case when p_team_channel then p_team_id end)
          and l.created_at > clock_timestamp() - interval '2.5 seconds') then
    return 0;
  end if;

  with pending as (
    select e.id, e.created_at, discord_line(e.*) as line
      from (select * from game_events
             where game_id = p_game_id and relayed_at is null
               -- What waited longer than this is history, not news. It matters
               -- when a channel is added halfway through a game.
               and (not v_paced or created_at > now() - interval '1 hour')
               and (case when p_team_channel
                         then is_team_private_event(type) and team_id = p_team_id
                         else not is_team_private_event(type) end)
             order by created_at
             limit p_limit) e
  ), sized as (
    select p.*, sum(char_length(coalesce(p.line, '')) + 1) over (order by p.created_at, p.id) as upto,
           row_number() over (order by p.created_at, p.id) as n
      from pending p
  )
  -- Discord refuses a message over 2000 characters.
  select array_agg(id order by created_at, id), string_agg(line, E'\n' order by created_at, id)
    into v_ids, v_body
    from sized where upto <= 1900 or n = 1;

  if v_ids is null then return 0; end if;

  -- Fire-and-forget by design: pg_net queues the request and the transaction
  -- does not wait on Discord. A shot must not be slower, or fail, because a
  -- chat service is having a bad day.
  select net.http_post(
    url     := p_url,
    body    := jsonb_build_object('content', v_body, 'username', 'HS Battleships'),
    headers := '{"Content-Type": "application/json"}'::jsonb
  ) into v_req;

  insert into discord_relay_log (request_id, game_id, team_id, event_ids, created_at)
  values (v_req, p_game_id, case when p_team_channel then p_team_id end, v_ids, clock_timestamp());

  update game_events set relayed_at = now() where id = any(v_ids);
  return array_length(v_ids, 1);
end;
$$;

create or replace function relay_pending(p_game_id uuid, p_limit integer default 20)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_url   text;
  v_total int := 0;
  v_team  record;
begin
  -- One sender per game at a time. Two at once would both pick up the same
  -- waiting lines and send them twice. Never waited for: a player's move must
  -- not queue behind Discord, and hs-relay sends whatever is left here.
  if relay_scheduled()
     and not pg_try_advisory_xact_lock(hashtextextended('hs-relay:' || p_game_id, 0)) then
    return 0;
  end if;

  -- The shared channel for this game, and only this game.
  select url into v_url from discord_webhooks
   where enabled and team_id is null and game_id = p_game_id
   limit 1;
  if v_url is not null then
    v_total := v_total + relay_flush(p_game_id, null, v_url, p_limit, false);
  end if;

  -- Each team's own channel, if it has one configured for this game.
  for v_team in select id from teams where game_id = p_game_id loop
    select url into v_url from discord_webhooks
     where enabled and team_id = v_team.id and game_id = p_game_id
     limit 1;
    if v_url is not null then
      v_total := v_total + relay_flush(p_game_id, v_team.id, v_url, p_limit, true);
    end if;
  end loop;

  -- Team-private events with no configured team webhook are left pending —
  -- the same "no webhook, nothing marked" behaviour the general channel has
  -- always had when unconfigured. They will not spam anywhere; they just wait.
  return v_total;
end;
$$;

-- What hs-relay runs. Returns how many lines it sent.
create or replace function relay_sweep()
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_game uuid;
  v_n    int := 0;
begin
  -- Answers that have come in since the last look. A 429 is Discord asking to
  -- try later, so later it is. A 5xx or no answer at all may still have been
  -- posted, so those get three tries and not an hour of them. Anything else
  -- (a deleted webhook, say) will not get better by asking again.
  with answered as (
    update discord_relay_log l set checked_at = now()
      from net._http_response r
     where l.checked_at is null and r.id = l.request_id
    returning l.event_ids, r.status_code
  ), again as (
    select unnest(a.event_ids) as id, a.status_code from answered a
     where a.status_code is null or a.status_code = 429 or a.status_code >= 500
  )
  update game_events e set relayed_at = null
    from again
   where e.id = again.id
     and e.created_at > now() - interval '1 hour'
     and (again.status_code = 429
          or (select count(*) from discord_relay_log l
               where l.game_id = e.game_id and e.id = any(l.event_ids)) < 3);

  for v_game in
    select distinct w.game_id
      from discord_webhooks w
      join game_events e on e.game_id = w.game_id and e.relayed_at is null
                        and e.created_at > now() - interval '1 hour'
     where w.enabled
       and case when w.team_id is null then not is_team_private_event(e.type)
                else is_team_private_event(e.type) and e.team_id = w.team_id end
  loop
    begin
      v_n := v_n + relay_pending(v_game);
    exception when others then
      raise warning 'discord relay failed: %', sqlerrm;
    end;
  end loop;
  return v_n;
end;
$$;

revoke execute on function relay_scheduled() from public, anon, authenticated;
revoke execute on function relay_sweep() from public, anon, authenticated;
revoke execute on function relay_pending(uuid, integer) from public, anon, authenticated;
revoke execute on function relay_flush(uuid, uuid, text, integer, boolean) from public, anon, authenticated;

do $do$
begin
  if to_regnamespace('cron') is null then return; end if;
  perform cron.schedule('hs-relay', '10 seconds', 'select public.relay_sweep()');
  -- One row a run would be sixty thousand a week, so its own go after a day.
  perform cron.schedule('hs-reminders-tidy', '17 4 * * *',
    $c$delete from cron.job_run_details d
        where d.end_time < now() - interval '7 days'
           or (d.end_time < now() - interval '1 day'
               and d.jobid in (select j.jobid from cron.job j where j.jobname = 'hs-relay'))$c$);
exception when others then
  -- An older pg_cron knows only whole minutes. Then nothing is paced.
  raise warning 'hs-relay is not scheduled, Discord messages go out one by one: %', sqlerrm;
end;
$do$;
