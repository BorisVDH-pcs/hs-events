-- ============================================================
-- Reminders: a message before the start and before the end
-- ============================================================
--
-- Off for every game unless its organiser switches it on, by choosing how long
-- before. A reminder is a row in `game_events`, so it is in the feed of the
-- event and goes to its Discord channel like everything else.
--
-- THE FIRST THING HERE THAT RUNS BY ITSELF. Everything else that happens "at a
-- time" is done by an open page (see architecture.md), and that is no use for
-- a message meant for people who do not have the page open. So this uses
-- pg_cron, Postgres' own scheduler: every five minutes send_due_reminders()
-- looks for a game whose moment has come. It touches nothing else.
--
-- Each reminder goes out once. `game_reminders` remembers which time it was
-- for, so moving the start or the end gives the new time a reminder of its own.

alter table games add column if not exists remind_minutes smallint
  check (remind_minutes between 5 and 1440);

comment on column games.remind_minutes is
  'Minutes before the start and the end that a reminder goes out; null for none (admin_set_reminders).';

create table if not exists game_reminders (
  game_id uuid        not null references games(id) on delete cascade,
  kind    text        not null check (kind in ('start', 'end')),
  at      timestamptz not null,   -- the start or end it was sent for
  sent_at timestamptz not null default now(),
  primary key (game_id, kind, at)
);
alter table game_reminders enable row level security;
revoke all on game_reminders from anon, authenticated;

create or replace function send_due_reminders()
returns integer
language plpgsql security definer set search_path = public as $$
declare
  r   record;
  v_n int := 0;
begin
  for r in
    select g.id, g.name, 'start' as kind, g.starts_at as at
      from games g
     where g.status in ('setup', 'placement') and g.remind_minutes is not null
       and g.starts_at > now()
       and g.starts_at <= now() + make_interval(mins => g.remind_minutes)
    union all
    select g.id, g.name, 'end', g.ends_at
      from games g
     where g.status = 'active' and g.remind_minutes is not null
       and g.ends_at > now()
       and g.ends_at <= now() + make_interval(mins => g.remind_minutes)
       -- Not for an event shorter than its own reminder: "ends soon" straight
       -- after the start says nothing.
       and (g.started_at is null
            or g.ends_at - g.started_at > make_interval(mins => g.remind_minutes))
  loop
    insert into game_reminders (game_id, kind, at) values (r.id, r.kind, r.at)
    on conflict do nothing;
    if found then
      insert into game_events (game_id, type, payload)
      values (r.id, 'reminder',
              jsonb_build_object('kind', r.kind, 'at', r.at, 'game_name', r.name));
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end;
$$;

revoke execute on function send_due_reminders() from public, anon, authenticated;

-- Whether the scheduler is there and has the job. Asked before a reminder is
-- switched on, so nobody relies on one that would never come.
create or replace function reminders_ready()
returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_ok boolean := false;
begin
  if to_regclass('cron.job') is null then return false; end if;
  execute 'select exists (select 1 from cron.job where jobname = ''hs-reminders'' and active)' into v_ok;
  return v_ok;
end;
$$;
revoke execute on function reminders_ready() from public, anon, authenticated;

create or replace function admin_set_reminders(p_game_id uuid, p_minutes int)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not may_manage_game(p_game_id) then raise exception 'Not your game'; end if;
  if not exists (select 1 from games where id = p_game_id) then raise exception 'No such game'; end if;
  if p_minutes is not null then
    if p_minutes < 5 or p_minutes > 1440 then
      raise exception 'A reminder goes out 5 minutes to a day before';
    end if;
    if not reminders_ready() then
      raise exception 'The scheduler is not running on this database, so a reminder would never be sent';
    end if;
  end if;
  update games set remind_minutes = p_minutes where id = p_game_id;
end;
$$;

revoke execute on function admin_set_reminders(uuid, int) from public, anon;
grant  execute on function admin_set_reminders(uuid, int) to authenticated;

-- ============================================================
-- The schedule
-- ============================================================
-- A database that will not take the extension keeps everything else in this
-- file: admin_set_reminders() then refuses, and says why.
do $do$
begin
  create extension if not exists pg_cron;
exception when others then
  raise warning 'pg_cron is not available, reminders stay off: %', sqlerrm;
end;
$do$;

do $do$
begin
  if to_regnamespace('cron') is null then return; end if;
  -- schedule() by name replaces a job of that name, so this can run twice.
  perform cron.schedule('hs-reminders', '*/5 * * * *', 'select public.send_due_reminders()');
  -- pg_cron keeps a row for every run, for ever, unless somebody clears them.
  perform cron.schedule('hs-reminders-tidy', '17 4 * * *',
    $c$delete from cron.job_run_details where end_time < now() - interval '7 days'$c$);
end;
$do$;
