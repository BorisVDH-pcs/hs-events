-- ============================================================
-- Host announcements: one message to every open screen and to Discord
-- ============================================================
--
-- An announcement is a row in `game_events`, so it needs nothing of its own to
-- travel: Realtime takes it to every open page, the feed lists it, and the
-- Discord relay posts it to the event's channel. The site also shows the
-- newest one as a banner (web/src/components/Announcement.jsx).
--
-- Taking one down deletes the row. What Discord already posted stays there.

create or replace function admin_announce(p_game_id uuid, p_message text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_text text := btrim(coalesce(p_message, ''));
  v_id   uuid;
begin
  if not may_manage_game(p_game_id) then raise exception 'Not your game'; end if;
  if not exists (select 1 from games where id = p_game_id) then raise exception 'No such game'; end if;
  if v_text = '' then raise exception 'Write a message first'; end if;
  if char_length(v_text) > 280 then
    raise exception 'Keep it to 280 characters — this is %', char_length(v_text);
  end if;

  insert into game_events (game_id, type, payload)
  values (p_game_id, 'host_announcement',
          jsonb_build_object('message', v_text,
                             'by',      auth.uid(),
                             'by_name', (select display_name from profiles where id = auth.uid())))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function admin_remove_announcement(p_event_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_event game_events%rowtype;
begin
  select * into v_event from game_events
   where id = p_event_id and type = 'host_announcement';
  if not found then return; end if;   -- already gone
  if not may_manage_game(v_event.game_id) then raise exception 'Not your game'; end if;
  delete from game_events where id = p_event_id;
end;
$$;

revoke execute on function admin_announce(uuid, text)      from public, anon;
grant  execute on function admin_announce(uuid, text)      to authenticated;
revoke execute on function admin_remove_announcement(uuid) from public, anon;
grant  execute on function admin_remove_announcement(uuid) to authenticated;

-- ============================================================
-- Discord
-- ============================================================
-- The lines of this group of features. Null for anything else, so discord_line
-- falls through to the wording it had.
create or replace function group_fun_discord_line(p_event game_events)
returns text
language plpgsql stable security definer set search_path = public as $$
declare
  p      jsonb  := p_event.payload;
  v_when bigint;
begin
  if p_event.type = 'host_announcement' then
    -- A zero-width space after each @, so "@everyone" is read and not sent as
    -- a ping to the whole server.
    return ':mega: **Announcement:** '
      || replace(coalesce(p ->> 'message', ''), '@', '@' || chr(8203));
  elsif p_event.type = 'reminder' then
    -- Discord writes <t:...:R> as "in 58 minutes" and <t:...:t> as a clock
    -- time, each in the reader's own time zone.
    v_when := extract(epoch from (p ->> 'at')::timestamptz)::bigint;
    return format(':alarm_clock: **%s** %s <t:%s:R>, at <t:%s:t>.',
                  coalesce(p ->> 'game_name', 'The event'),
                  case when p ->> 'kind' = 'end' then 'ends' else 'starts' end,
                  v_when, v_when);
  end if;
  return null;
end;
$$;

revoke execute on function group_fun_discord_line(game_events) from public, anon, authenticated;

-- discord_line asks it first. Patched in place, like regions_mode did, so the
-- body that is live is the body that is kept.
do $do$
declare
  v_old text := $o$  -- Snakes numbers its tiles 1-100 along the snake path and has events of its$o$;
  v_new text := $n$  -- Announcements and reminders read the same in every mode (20261225100100).
  v_line := group_fun_discord_line(p_event);
  if v_line is not null then return v_line; end if;

  -- Snakes numbers its tiles 1-100 along the snake path and has events of its$n$;
  v_def text := replace(pg_get_functiondef('discord_line(game_events)'::regprocedure), E'\r', '');
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'discord_line is not the body this migration expects';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$do$;
