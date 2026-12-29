-- ============================================================
-- Region Bingo: one press reads the whole team's XP
-- ============================================================
--
-- The button on an XP or EHB tile read only the accounts of whoever pressed it.
-- The tile counts the team, so a press now reads the team (Boris, 2026-12-29).
--
-- Wise Old Man allows 20 requests a minute, 500 an hour and 3,000 a day, and a
-- team can have thirty accounts. So:
--   * a teammate's account is read by a press once in fifteen minutes, one's
--     own still once in five;
--   * after 2,400 readings in a day a press reads one's own accounts only: the
--     rest of the day's room is for openings, the two-hour round and the last
--     twenty minutes;
--   * nothing goes out after 400 in an hour, over all games together.
--
-- regions_xp_update_me keeps its name: a page still open from before calls it.

create or replace function regions_xp_update_me(p_game_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_team uuid := my_team_in_game(p_game_id);
  v_all  boolean;
  v_n    int;
begin
  if v_team is null then raise exception 'You are not a member of a team in this game'; end if;
  perform xp_sync_accounts(p_game_id);
  select count(*) < 2400 into v_all from xp_requests where asked_at > now() - interval '1 day';
  update xp_accounts a
     set wanted_at = clock_timestamp(),
         -- Pressing again is how a player says that their own name is right now.
         -- A teammate's account waits out its pause.
         retry_at = case when a.profile_id = auth.uid() then null else a.retry_at end
   where a.team_id = v_team and a.active
     and (a.profile_id = auth.uid()
          or (v_all and coalesce(a.retry_at, '-infinity') <= now()))
     and greatest(coalesce(a.read_at, '-infinity'), coalesce(a.wanted_at, '-infinity'))
         < now() - case when a.profile_id = auth.uid() then interval '5 minutes' else interval '15 minutes' end;
  get diagnostics v_n = row_count;
  if v_n > 0 then perform xp_tick(p_game_id); end if;
  return v_n;
end;
$$;

create function pg_temp.xp_team_patch(p_fn text, p_old text, p_new text) returns void
language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r', '');
  v_n   int  := (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old);
begin
  if v_n <> 1 then
    raise exception 'xp_team_patch: % matched % times, expected once', p_fn, v_n;
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

select pg_temp.xp_team_patch('xp_ask(uuid)',
$o$  select 15 - count(*) into v_budget from xp_requests where asked_at > v_now - interval '1 minute';$o$,
$n$  select least(15 - count(*) filter (where asked_at > v_now - interval '1 minute'), 400 - count(*))
    into v_budget from xp_requests where asked_at > v_now - interval '1 hour';$n$);

-- How far the reading of the team is: accounts that can be read, how many of
-- them a press is still waiting for, and the oldest reading.
select pg_temp.xp_team_patch('regions_xp(uuid)',
$o$    'me', coalesce(($o$,
$n$    'team', (
      select jsonb_build_object(
               'accounts', count(*),
               'asking', count(*) filter (where a.wanted_at > coalesce(a.read_at, '-infinity')
                                            and a.wanted_at > now() - interval '10 minutes'),
               'read_at', min(a.read_at))
        from xp_accounts a where a.team_id = v_team and a.active and a.problem is null),
    'me', coalesce(($n$);
