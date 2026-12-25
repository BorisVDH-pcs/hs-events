-- ============================================================
-- Challenge: the right winner at the end
-- ============================================================
--
-- Four things that could put the wrong name on a result:
--
--   1. The clock settled a hiscores event on any figures younger than fifteen
--      minutes. That was right when only an open page fetched them; since
--      20261225130000 the database fetches every ten minutes, so at the end
--      they were nearly always "fresh" and the last minutes were not counted.
--      Settling now takes figures ASKED FOR after the end time, one good
--      answer for every metric the event counts. If Wise Old Man has not
--      given them half an hour after the first ask, the event settles on the
--      last ones it did give, and the feed says so.
--   2. Wise Old Man only knows what it last read off the hiscores, so it is
--      asked once, a few minutes before the end, to read everybody again
--      (update-all). It does not promise to; nothing here waits for it.
--   3. An event nobody scored in crowned whoever sorted first. Nobody wins it
--      now, as in every board mode. The Discord line also read the score from
--      the wrong field and said "wins with ?" for everybody.
--   4. An organiser's correction after the end moved the ranking and not the
--      winner. It moves both now, and says so once.
--
-- And one deadline that could not be met: a loot event is won on a number the
-- player types from a screenshot of their loot AT THE END, and both were
-- refused from the second it ended. Fifteen minutes to hand them in now, in
-- events ranked on that number only. The event stays running until then, and
-- an organiser can still end it sooner with the button.

-- ============================================================
-- 1. The deadlines
-- ============================================================

create function challenge_hand_in_time()
returns interval language sql immutable as $$ select interval '15 minutes' $$;

-- When handing in closes, which is also when the clock may settle the event:
-- the end time, plus the hand-in time where the players' own number decides.
create function challenge_closes_at(p_ends_at timestamptz, p_ranked_by text)
returns timestamptz
language sql immutable as $$
  select p_ends_at + case when p_ranked_by = 'declared'
                          then challenge_hand_in_time() else interval '0' end
$$;

revoke execute on function challenge_hand_in_time() from public, anon, authenticated;
revoke execute on function challenge_closes_at(timestamptz, text) from public, anon, authenticated;

-- ============================================================
-- 2. Whether the final figures are in
-- ============================================================

-- Null: not answered, or refused. The rows from before this say nothing, and
-- are only ever asked about for events that ended before it.
alter table challenge_fetch_log add column ok boolean;
comment on column challenge_fetch_log.ok is
  'True once Wise Old Man answered this request with something usable.';

alter table challenge_fetch_log drop constraint challenge_fetch_log_purpose_check;
alter table challenge_fetch_log add constraint challenge_fetch_log_purpose_check
  check (purpose in ('create', 'fetch', 'add', 'drop', 'update'));

create function challenge_final_figures(p_game_id uuid)
returns boolean
language sql
stable security definer set search_path = public as $fn$
  select not exists (
    select 1
      from challenge_setup s
      join games g on g.id = s.game_id
     cross join unnest(coalesce(s.wom_metrics, array[s.wom_metric])) as m(metric)
     where s.game_id = p_game_id
       and not exists (select 1 from challenge_fetch_log l
                        where l.game_id = p_game_id and l.purpose = 'fetch' and l.ok
                          and l.metric = m.metric and l.created_at >= g.ends_at));
$fn$;

-- Half an hour of asking without a full answer. Counted from the first ask,
-- not from the end time: an event found late by the clock still gets asked.
create function challenge_gave_up_waiting(p_game_id uuid)
returns boolean
language sql
stable security definer set search_path = public as $fn$
  select exists (
    select 1 from challenge_fetch_log l
      join games g on g.id = l.game_id
     where l.game_id = p_game_id and l.purpose = 'fetch'
       and l.created_at >= g.ends_at
       and l.created_at < now() - interval '30 minutes');
$fn$;

-- Ask Wise Old Man to read every participant again, once, shortly before the
-- end. After it would be no use: what is read then falls outside the event.
create function challenge_wom_update_all(p_game_id uuid)
returns bigint
language plpgsql
security definer set search_path = public as $fn$
declare
  v_wom challenge_wom%rowtype;
  v_req bigint;
begin
  select * into v_wom from challenge_wom where game_id = p_game_id;
  if not found or coalesce(v_wom.verification_code, '') = '' then return null; end if;
  if exists (select 1 from challenge_fetch_log
              where game_id = p_game_id and purpose = 'update'
                and created_at > now() - interval '10 minutes') then
    return null;
  end if;

  select net.http_post(
    url     := challenge_wom_base() || '/competitions/' || v_wom.competition_id || '/update-all',
    body    := jsonb_build_object('verificationCode', v_wom.verification_code),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := challenge_wom_timeout()
  ) into v_req;

  insert into challenge_fetch_log (request_id, game_id, purpose)
  values (v_req, p_game_id, 'update');
  return v_req;
end;
$fn$;

revoke execute on function challenge_final_figures(uuid)   from public, anon, authenticated;
revoke execute on function challenge_gave_up_waiting(uuid) from public, anon, authenticated;
revoke execute on function challenge_wom_update_all(uuid)  from public, anon, authenticated;

-- ============================================================
-- 3. The result
-- ============================================================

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

  -- First place on nothing is not a win.
  select * into v_top from challenge_standings(p_game_id) where place = 1 and ranked > 0;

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
            'unit', v_setup.declared_unit)
          || case when v_setup.ranked_by = 'wom' and v_reason = 'time_up'
                       and not challenge_final_figures(p_game_id)
                  then '{"old_figures": true}'::jsonb else '{}'::jsonb end);

  return case when v_setup.solo then null else v_top.team_id end;
end;
$fn$;

revoke execute on function challenge_do_end(uuid) from public, anon, authenticated;

-- After a correction to a finished event: the winner is whoever is first now.
-- Says something only when that is somebody else.
create function challenge_resettle(p_game_id uuid)
returns void
language plpgsql
security definer set search_path = public as $fn$
declare
  v_game  games%rowtype;
  v_setup challenge_setup%rowtype;
  v_top   record;
  v_was   uuid;
begin
  select * into v_game from games where id = p_game_id for update;
  if v_game.status <> 'finished' then return; end if;
  v_setup := challenge_setup_for(p_game_id);

  select * into v_top from challenge_standings(p_game_id) where place = 1 and ranked > 0;

  if v_setup.solo then
    -- A solo winner is on no row of `games`; the last result says who it was.
    select (e.payload ->> 'winner_profile_id')::uuid into v_was
      from game_events e
     where e.game_id = p_game_id and e.type = 'challenge_ended'
     order by e.created_at desc limit 1;
    if v_was is not distinct from v_top.profile_id then return; end if;
  else
    if v_game.winner_team_id is not distinct from v_top.team_id then return; end if;
    update games set winner_team_id = v_top.team_id where id = p_game_id;
  end if;

  insert into game_events (game_id, team_id, type, payload)
  values (p_game_id, case when v_setup.solo then null else v_top.team_id end,
          'challenge_ended',
          jsonb_build_object(
            'corrected', true,
            'reason', v_game.ended_reason,
            'solo', v_setup.solo,
            'winner_name', v_top.name,
            'winner_profile_id', v_top.profile_id,
            'score', v_top.ranked,
            'ranked_by', v_setup.ranked_by,
            'label', case when v_setup.ranked_by = 'wom'
                          then array_to_string(v_setup.wom_metrics, ',')
                          else v_setup.declared_label end,
            'unit', v_setup.declared_unit));
end;
$fn$;

revoke execute on function challenge_resettle(uuid) from public, anon, authenticated;

-- ============================================================
-- 4. The functions that ask, changed where they stand
-- ============================================================
-- From what the database holds now, a piece at a time (docs/challenge-mode.md,
-- "The shared functions are patched, not rewritten"). A piece that is not
-- there exactly once stops the migration.

do $patch$
declare
  r     record;
  v_def text;
begin
  for r in
    select * from (values
      -- Which requests got a usable answer.
      ('public.challenge_reconcile(uuid)',
       $a$    update challenge_fetch_log set handled_at = now() where request_id = r.request_id;
    v_n := v_n + 1;$a$,
       $b$    update challenge_fetch_log set handled_at = now(), ok = true where request_id = r.request_id;
    v_n := v_n + 1;$b$),
      -- An answer to update-all carries no standings.
      ('public.challenge_reconcile(uuid)',
       $a$elsif r.purpose = 'drop' then$a$,
       $b$elsif r.purpose in ('drop', 'update') then$b$),

      -- The clock, before the end and after it.
      ('public.challenge_tick(uuid)',
       $a$  if v_game.ends_at is null or now() < v_game.ends_at then return null; end if;$a$,
       $b$  if v_setup.wom_metric is not null
     and now() between v_game.ends_at - interval '5 minutes' and v_game.ends_at then
    perform challenge_wom_update_all(p_game_id);
  end if;

  -- An event won on the players' own numbers waits for them (20261225170000).
  if v_game.ends_at is null
     or now() < challenge_closes_at(v_game.ends_at, v_setup.ranked_by) then return null; end if;$b$),
      ('public.challenge_tick(uuid)',
       $a$    if v_wom.fetched_at is null or v_wom.fetched_at < now() - interval '15 minutes' then$a$,
       $b$    -- Only figures asked for after the end hold the last minutes. The ones
    -- already here may be ten minutes old, and settling on them can crown the
    -- wrong player. Without any figures at all there is nothing to fall back on.
    if v_wom.fetched_at is null
       or not (challenge_final_figures(p_game_id) or challenge_gave_up_waiting(p_game_id)) then$b$),

      -- The button.
      ('public.challenge_end(uuid)',
       $a$    if v_wom.fetched_at is null or v_wom.fetched_at < now() - interval '15 minutes' then$a$,
       $b$    if now() >= v_game.ends_at and v_wom.fetched_at is not null
       and not (challenge_final_figures(p_game_id) or challenge_gave_up_waiting(p_game_id)) then
      raise exception 'The final figures are on their way — the event ends by itself in a few minutes';
    end if;
    if v_wom.fetched_at is null
       or ((v_game.ends_at is null or now() < v_game.ends_at)
           and v_wom.fetched_at < now() - interval '5 minutes') then$b$),

      -- Handing in. The finish only: a first picture taken after the end
      -- proves nothing about the start.
      ('public.challenge_declare(uuid, bigint)',
       $a$  if v_game.ends_at is not null and now() >= v_game.ends_at then$a$,
       $b$  if v_game.ends_at is not null
     and now() >= challenge_closes_at(v_game.ends_at, v_setup.ranked_by) then$b$),
      ('public.challenge_add_shot(uuid, text, text, text)',
       $a$  if v_game.ends_at is not null and now() >= v_game.ends_at then$a$,
       $b$  if v_game.ends_at is not null
     and now() >= (case when p_phase = 'finish'
                        then challenge_closes_at(v_game.ends_at, v_setup.ranked_by)
                        else v_game.ends_at end) then$b$),
      -- The event still says active while the last numbers come in; signing up
      -- closed with the clock.
      ('public.challenge_join(uuid, text)',
       $a$    raise exception 'This event has finished — the next one will be along';
  end if;$a$,
       $b$    raise exception 'This event has finished — the next one will be along';
  end if;
  if v_game.ends_at is not null and now() >= v_game.ends_at
     and not exists (select 1 from challenge_entries
                      where game_id = p_game_id and profile_id = auth.uid()) then
    raise exception 'This event is over — the next one will be along';
  end if;$b$),

      -- Corrections.
      ('public.admin_challenge_set_figure(uuid, bigint)',
       $a$            'altered_by_name', (select display_name from profiles where id = auth.uid())));$a$,
       $b$            'altered_by_name', (select display_name from profiles where id = auth.uid())));

  perform challenge_resettle(v_entry.game_id);$b$),
      ('public.admin_challenge_set_team(uuid, uuid)',
       $a$  update challenge_entries set team_id = p_team_id where id = p_entry_id;$a$,
       $b$  update challenge_entries set team_id = p_team_id where id = p_entry_id;

  perform challenge_resettle(v_game_id);$b$),

      -- Discord. `amount` is a declared number's field; a result has `score`,
      -- and its unit counts only where the declared number is what ranked.
      ('public.challenge_discord_line(game_events, text)',
       $a$(p_event.payload ->> 'amount')::bigint;$a$,
       $b$coalesce(p_event.payload ->> 'amount', p_event.payload ->> 'score')::bigint;$b$),
      ('public.challenge_discord_line(game_events, text)',
       $a$  v_unit   text   := p_event.payload ->> 'unit';$a$,
       $b$  v_unit   text   := case when p_event.payload ->> 'ranked_by' = 'wom' then null
                               else p_event.payload ->> 'unit' end;$b$),
      ('public.challenge_discord_line(game_events, text)',
       $a$      format(':trophy: **%s** wins with **%s**.',
             coalesce(p_event.payload ->> 'winner_name', 'Nobody'), v_fig)$a$,
       $b$      case when p_event.payload ? 'corrected' then ':pencil: Result corrected. ' else '' end
      || case when p_event.payload ->> 'winner_name' is null
              then ':checkered_flag: The event is over. Nobody scored.'
              else format(':trophy: **%s** wins with **%s**.',
                          p_event.payload ->> 'winner_name', v_fig) end$b$)
    ) as t(fn, old, new)
  loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if (length(v_def) - length(replace(v_def, r.old, ''))) / length(r.old) <> 1 then
      raise exception '% does not hold this exactly once: %', r.fn, r.old;
    end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end;
$patch$;
