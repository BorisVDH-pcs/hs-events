-- ============================================================
-- Notifications on a player's own phone
-- ============================================================
--
-- For somebody who has neither the site nor Discord open. Off until a player
-- switches it on, per device, under "My accounts". Four moments, and no more:
--
--   * a host's announcement
--   * the reminder before the start, and the one before the end, where the
--     organiser switched reminders on (20261225100600)
--   * the start itself
--
-- How one travels: a row in game_events puts a message in push_outbox, and
-- pg_net wakes the `push` Edge Function (supabase/functions/push). It takes the
-- waiting messages (push_take), encrypts them for each device and hands them
-- to the phone maker's push service. A cron job wakes it again a minute later
-- if a message is still waiting.
--
-- Anyone may wake the function: all that does is send what was waiting anyway.
--
-- The signing key is made by the function the first time a player switches
-- notifications on, and kept in push_setup, which only the function can read.
-- Losing it is no disaster: devices sign up again by themselves on their next
-- visit.

create table if not exists push_setup (
  only_one    boolean     primary key default true check (only_one),
  public_key  text        not null,
  private_key text        not null,   -- a JWK; service_role only
  send_url    text        not null,   -- where pg_net wakes the function
  made_at     timestamptz not null default now()
);
alter table push_setup enable row level security;
revoke all on push_setup from anon, authenticated;

create table if not exists push_devices (
  id         uuid        primary key default gen_random_uuid(),
  profile_id uuid        not null references profiles(id) on delete cascade,
  -- The function posts to this address, so it must be a push service and not
  -- just any address somebody sends us.
  endpoint   text        not null unique check (
    length(endpoint) <= 1000 and endpoint ~ ('^https://('
      || 'fcm\.googleapis\.com|[a-z0-9.-]+\.push\.apple\.com|'
      || '[a-z0-9.-]+\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)/')),
  p256dh     text        not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth       text        not null check (auth ~ '^[A-Za-z0-9_-]{16,44}$'),
  created_at timestamptz not null default now()
);
create index if not exists idx_push_devices_profile on push_devices (profile_id);
alter table push_devices enable row level security;
revoke all on push_devices from anon, authenticated;

create table if not exists push_outbox (
  id         bigint      generated always as identity primary key,
  game_id    uuid        references games(id) on delete cascade,
  profile_id uuid        references profiles(id) on delete cascade,  -- one player only (the test)
  title      text        not null,
  body       text        not null,
  created_at timestamptz not null default now(),
  taken_at   timestamptz,
  tries      smallint    not null default 0,
  done_at    timestamptz
);
create index if not exists idx_push_outbox_waiting on push_outbox (created_at) where done_at is null;
create index if not exists idx_push_outbox_game on push_outbox (game_id);
create index if not exists idx_push_outbox_profile on push_outbox (profile_id);
alter table push_outbox enable row level security;
revoke all on push_outbox from anon, authenticated;

-- ============================================================
-- A player's own devices
-- ============================================================

-- Signs a device up, for whoever is signed in on it now: a phone that changes
-- hands does not go on telling the last player's news.
create or replace function push_subscribe(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  begin
    insert into push_devices (profile_id, endpoint, p256dh, auth)
    values (auth.uid(), p_endpoint, p_p256dh, p_auth)
    on conflict (endpoint) do update
      set profile_id = excluded.profile_id, p256dh = excluded.p256dh, auth = excluded.auth;
  exception when check_violation then
    raise exception 'This browser''s notifications are not supported';
  end;
  -- Ten devices each; the oldest makes room.
  delete from push_devices where id in (
    select id from push_devices where profile_id = auth.uid() order by created_at desc offset 10);
end;
$$;

create or replace function push_unsubscribe(p_endpoint text)
returns void
language sql security definer set search_path = public as $$
  delete from push_devices where endpoint = p_endpoint and profile_id = auth.uid();
$$;

-- ============================================================
-- Sending
-- ============================================================

-- Everybody in an event: on a team, in a challenge, or signed up.
create or replace function push_people(p_game_id uuid)
returns setof uuid
language sql stable security definer set search_path = public as $$
  select m.profile_id from team_members m join teams t on t.id = m.team_id where t.game_id = p_game_id
  union
  select c.profile_id from challenge_entries c where c.game_id = p_game_id
  union
  select s.profile_id from game_signups s where s.game_id = p_game_id;
$$;

-- Wakes the function if something is waiting. pg_net sends only after this
-- transaction is in, so the function always finds the message.
create or replace function push_wake()
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_url text;
begin
  select send_url into v_url from push_setup;
  if v_url is null or not exists (
    select 1 from push_outbox where done_at is null and created_at > now() - interval '30 minutes'
  ) then return; end if;
  perform net.http_post(url := v_url, body := '{}'::jsonb, timeout_milliseconds := 20000);
end;
$$;

create or replace function push_send(p_game_id uuid, p_profile_id uuid, p_title text, p_body text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  -- Nobody to tell, nothing to keep.
  if not exists (select 1 from push_devices d
                  where case when p_profile_id is not null then d.profile_id = p_profile_id
                             else d.profile_id in (select push_people(p_game_id)) end) then return; end if;
  insert into push_outbox (game_id, profile_id, title, body)
  values (p_game_id, p_profile_id, left(p_title, 100), left(p_body, 400));
  perform push_wake();
end;
$$;

create or replace function push_on_event()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name text;
  v_mins int;
begin
  -- A notification that goes wrong must never undo the event it is about.
  begin
    select name into v_name from games where id = new.game_id;
    if new.type = 'host_announcement' then
      perform push_send(new.game_id, null, v_name, new.payload ->> 'message');
    elsif new.type = 'game_started' then
      perform push_send(new.game_id, null, v_name, 'The event has started. Good luck!');
    elsif new.type = 'reminder' then
      v_mins := greatest(1, ceil(extract(epoch from (new.payload ->> 'at')::timestamptz - now()) / 60));
      perform push_send(new.game_id, null, v_name,
        case when new.payload ->> 'kind' = 'end' then 'Time is almost up: ends in ' else 'Starts in ' end
        || case when v_mins >= 120 then round(v_mins / 60.0) || ' hours'
                when v_mins = 1 then '1 minute' else v_mins || ' minutes' end || '.');
    end if;
  exception when others then
    raise warning 'push: %', sqlerrm;
  end;
  return null;
end;
$$;

drop trigger if exists trg_push_game_events on game_events;
create trigger trg_push_game_events after insert on game_events
  for each row when (new.type in ('host_announcement', 'game_started', 'reminder'))
  execute function push_on_event();

-- "Send me a test", so a player knows it works before the event does.
create or replace function push_test()
returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from push_devices where profile_id = auth.uid()) then
    raise exception 'Switch notifications on first';
  end if;
  if exists (select 1 from push_outbox where profile_id = auth.uid()
              and created_at > now() - interval '20 seconds') then
    raise exception 'One is on its way. Try again in a moment';
  end if;
  perform push_send(null, auth.uid(), 'HS Events', 'Notifications work on this device.');
end;
$$;

-- ============================================================
-- The Edge Function's side (service_role only)
-- ============================================================

-- The keys, and a chance to be the first to set them. Two at once: one wins,
-- and both are answered with the winner's.
create or replace function push_keys(p_public text default null, p_private text default null,
                                     p_url text default null)
returns table (public_key text, private_key text)
language plpgsql security definer set search_path = public as $$
begin
  if p_public is not null then
    insert into push_setup (public_key, private_key, send_url) values (p_public, p_private, p_url)
    on conflict do nothing;
  end if;
  return query select s.public_key, s.private_key from push_setup s;
end;
$$;

-- The messages waiting, each with the devices it is for. A message taken two
-- minutes ago and not reported done is taken again, twice at most; one older
-- than half an hour is old news and is dropped.
create or replace function push_take()
returns table (id bigint, game_id uuid, title text, body text, devices jsonb)
language plpgsql security definer set search_path = public as $$
begin
  delete from push_outbox o where o.created_at < now() - interval '1 day';
  return query
    with mine as (
      update push_outbox o set taken_at = now(), tries = o.tries + 1
       where o.id in (
         select w.id from push_outbox w
          where w.done_at is null and w.tries < 3
            and w.created_at > now() - interval '30 minutes'
            and (w.taken_at is null or w.taken_at < now() - interval '2 minutes')
          order by w.id limit 5 for update skip locked)
      returning o.*)
    select m.id, m.game_id, m.title, m.body,
           coalesce((select jsonb_agg(jsonb_build_object(
                              'id', d.id, 'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth))
                       from push_devices d
                      where case when m.profile_id is not null then d.profile_id = m.profile_id
                                 else d.profile_id in (select push_people(m.game_id)) end), '[]'::jsonb)
      from mine m;
end;
$$;

-- Sent. p_gone: devices the push service says no longer exist.
create or replace function push_done(p_id bigint, p_gone uuid[] default '{}')
returns void
language plpgsql security definer set search_path = public as $$
begin
  update push_outbox set done_at = now() where id = p_id;
  delete from push_devices where id = any (p_gone);
end;
$$;

revoke execute on function push_subscribe(text, text, text) from public, anon;
revoke execute on function push_unsubscribe(text) from public, anon;
revoke execute on function push_test() from public, anon;
grant  execute on function push_subscribe(text, text, text) to authenticated;
grant  execute on function push_unsubscribe(text) to authenticated;
grant  execute on function push_test() to authenticated;

revoke execute on function push_people(uuid) from public, anon, authenticated;
revoke execute on function push_wake() from public, anon, authenticated;
revoke execute on function push_send(uuid, uuid, text, text) from public, anon, authenticated;
revoke execute on function push_on_event() from public, anon, authenticated;
revoke execute on function push_keys(text, text, text) from public, anon, authenticated;
revoke execute on function push_take() from public, anon, authenticated;
revoke execute on function push_done(bigint, uuid[]) from public, anon, authenticated;
grant  execute on function push_keys(text, text, text) to service_role;
grant  execute on function push_take() to service_role;
grant  execute on function push_done(bigint, uuid[]) to service_role;

do $do$
begin
  if to_regnamespace('cron') is null then return; end if;
  perform cron.schedule('hs-push', '* * * * *', 'select public.push_wake()');
end;
$do$;
