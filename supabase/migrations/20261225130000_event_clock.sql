-- ============================================================
-- Events start and finish on time, with nobody looking
-- ============================================================
--
-- An event has a start and an end time, and until now whoever had its page
-- open was what made them count. A challenge nobody opened stayed shut hours
-- past its start, and Wise Old Man counts from the moment it opens. A bingo
-- nobody opened stayed "active" hours past its end.
--
-- Now pg_cron (here since 20261225100600) looks every minute and asks the same
-- functions the pages ask: challenge_tick, bingo_settle, territory_settle and
-- regions_settle. Each decides for itself what is due and does it once, so the
-- pages keep asking too. They are quicker to the second, and they are what is
-- left on a database without pg_cron.
--
-- One event going wrong does not hold up the others: each has its own block.

create or replace function event_clock()
returns integer
language plpgsql security definer set search_path = public as $$
declare
  r      record;
  v_did  boolean;
  v_n    int := 0;
begin
  for r in
    select g.id, g.mode, g.status, g.ends_at, g.name
      from games g
     where (g.mode = 'challenge'
            and ((g.status = 'setup' and g.starts_at <= now()
                  -- With no end time, only a start of the last day: one from
                  -- last month was forgotten, not scheduled.
                  and case when g.ends_at is null then g.starts_at > now() - interval '1 day'
                           else g.ends_at > now() end)
                 or g.status = 'active'))
        or (g.mode in ('bingo', 'territory', 'regions')
            and g.status = 'active' and g.ends_at <= now())
     order by coalesce(g.ends_at, g.starts_at)
  loop
    begin
      if r.mode = 'challenge' then
        v_did := coalesce(challenge_tick(r.id) in ('started', 'competition', 'ended'), false);
        -- Wise Old Man's figures, now and then rather than every minute: an
        -- open page asks more often by itself. This also adds late sign-ups to
        -- the competition while no page is open.
        if r.status = 'active' and r.ends_at > now() then
          if exists (select 1 from challenge_fetch_log
                      where game_id = r.id and handled_at is null) then
            perform challenge_reconcile(r.id);
          end if;
          if exists (select 1 from challenge_wom where game_id = r.id)
             and not exists (select 1 from challenge_fetch_log
                              where game_id = r.id and purpose = 'fetch'
                                and created_at > now() - interval '10 minutes') then
            perform challenge_fetch(r.id);
          end if;
        end if;
      elsif r.mode = 'bingo' then
        v_did := bingo_settle(r.id);
      elsif r.mode = 'territory' then
        v_did := territory_settle(r.id);
      else
        v_did := regions_settle(r.id);
      end if;
      if v_did then v_n := v_n + 1; end if;
    exception when others then
      raise warning 'event clock: % (%): %', r.name, r.id, sqlerrm;
    end;
  end loop;
  return v_n;
end;
$$;

comment on function event_clock() is
  'Starts and finishes events whose time has come. Run every minute by pg_cron; returns how many moved.';

revoke execute on function event_clock() from public, anon, authenticated;

do $do$
begin
  if to_regnamespace('cron') is null then return; end if;
  perform cron.schedule('hs-event-clock', '* * * * *', 'select public.event_clock()');
end;
$do$;
