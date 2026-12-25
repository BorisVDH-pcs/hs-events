-- ============================================================
-- Names, the player list, password resets and Discord mentions
-- ============================================================
--
-- NAMES. The sign-up form allows 2 to 32 letters, numbers, spaces, dots,
-- underscores and hyphens, and no name twice. Only the form did: the database
-- took whatever it was sent. It now holds a new account to the same rule.
-- Accounts that exist keep their names, whatever they are.
--
-- THE PLAYER LIST is for signed-in players. Every page that reads it already
-- needs a sign-in. And nobody writes to it directly: the site has no screen
-- that changes a name, and RuneScape names go through profile_accounts.
--
-- PASSWORD RESETS sign the player out everywhere, so a reset also shuts out
-- whoever the reset was for.
--
-- DISCORD. Lines carry names players and captains chose. The messages now say
-- that nothing in them is a mention, so no name can ping a channel.

-- ---- names ---------------------------------------------------------------------

-- What two names have in common when they are "the same": the form's own rule
-- (lib/auth.js usernameToEmail), capitals and spaces aside.
create or replace function display_name_key(p_name text)
returns text
language sql immutable set search_path = public as $$
  select regexp_replace(lower(btrim(p_name)), '\s+', '_', 'g')
$$;
revoke execute on function display_name_key(text) from public, anon, authenticated;

create or replace function handle_new_user()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name text := btrim(coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    regexp_replace(split_part(new.email, '@', 1), '[^A-Za-z0-9 ._-]', '', 'g')));
begin
  if exists (select 1 from profiles where id = new.id) then return new; end if;

  if v_name is null or v_name !~ '^[A-Za-z0-9 ._-]{2,32}$' then
    raise exception 'A name is 2 to 32 letters, numbers, spaces, dots, underscores or hyphens';
  end if;
  -- Two sign-ups for one name take turns.
  perform pg_advisory_xact_lock(hashtextextended('name:' || display_name_key(v_name), 0));
  if exists (select 1 from profiles where display_name_key(display_name) = display_name_key(v_name)) then
    raise exception 'That name is taken';
  end if;

  insert into profiles (id, display_name, rsn)
  values (new.id, v_name, nullif(btrim(new.raw_user_meta_data ->> 'rsn'), ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

-- ---- the player list -----------------------------------------------------------

drop policy if exists profiles_self on profiles;
alter policy profiles_read on profiles to authenticated;
revoke all on profiles from anon;
revoke insert, update, delete, truncate, references, trigger on profiles from authenticated;

-- ---- password resets -----------------------------------------------------------

create or replace function admin_reset_password(p_profile_id uuid, p_new_password text)
 returns void
 language plpgsql
 security definer
 set search_path = public, extensions
as $$
declare
  v_target_name text;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if length(p_new_password) < 8 then
    raise exception 'Password must be at least 8 characters';
  end if;

  select display_name into v_target_name from profiles where id = p_profile_id;
  if v_target_name is null then raise exception 'Player not found'; end if;

  update auth.users
     set encrypted_password = crypt(p_new_password, gen_salt('bf'))
   where id = p_profile_id;

  -- Whoever is signed in with the old password is signed out everywhere: with
  -- the session goes its refresh token. A page that is open now runs on until
  -- its access token does, an hour at most.
  delete from auth.sessions where user_id = p_profile_id;

  insert into admin_password_resets (admin_id, target_id, target_display_name)
  values (auth.uid(), p_profile_id, v_target_name);
end;
$$;

-- ---- Discord -------------------------------------------------------------------

create or replace function relay_flush(p_game_id uuid, p_team_id uuid, p_url text, p_limit integer, p_team_channel boolean)
 returns integer
 language plpgsql
 security definer
 set search_path = public
as $$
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
    body    := jsonb_build_object('content', v_body, 'username', 'HS Battleships',
                                  'allowed_mentions', '{"parse": []}'::jsonb),
    headers := '{"Content-Type": "application/json"}'::jsonb
  ) into v_req;

  insert into discord_relay_log (request_id, game_id, team_id, event_ids, created_at)
  values (v_req, p_game_id, case when p_team_channel then p_team_id end, v_ids, clock_timestamp());

  update game_events set relayed_at = now() where id = any(v_ids);
  return array_length(v_ids, 1);
end;
$$;

create or replace function admin_set_webhook(p_game_id uuid, p_team_id uuid, p_url text, p_enabled boolean DEFAULT true, p_label text DEFAULT NULL::text)
 returns discord_webhooks
 language plpgsql
 security definer
 set search_path = public
as $$
declare
  v_row         discord_webhooks;
  v_old_url     text;
  v_old_enabled boolean;
  v_game_name   text;
  v_team_name   text;
begin
  if not may_manage_game(p_game_id) then raise exception 'Not your game'; end if;
  if p_url is null or btrim(p_url) = '' then raise exception 'A webhook needs a URL'; end if;
  if p_team_id is not null
     and not exists (select 1 from teams where id = p_team_id and game_id = p_game_id) then
    raise exception 'That team is not in this game';
  end if;

  select url, enabled into v_old_url, v_old_enabled
    from discord_webhooks
   where game_id = p_game_id and team_id is not distinct from p_team_id;

  update discord_webhooks
     set url = btrim(p_url), enabled = p_enabled,
         label = coalesce(nullif(btrim(p_label), ''), label)
   where game_id = p_game_id and team_id is not distinct from p_team_id
   returning * into v_row;

  if not found then
    insert into discord_webhooks (game_id, team_id, label, url, enabled)
    values (p_game_id, p_team_id,
            coalesce(nullif(btrim(p_label), ''),
                     case when p_team_id is null then 'general' else 'team' end),
            btrim(p_url), p_enabled)
    returning * into v_row;
  end if;

  if v_row.enabled
     and (v_old_url is distinct from v_row.url or not coalesce(v_old_enabled, false)) then
    select name into v_game_name from games where id = p_game_id;
    select name into v_team_name from teams where id = p_team_id;
    perform net.http_post(
      url     := v_row.url,
      body    := jsonb_build_object(
                   'content',
                   format(':white_check_mark: Webhook connected for **%s**. This channel will get %s.',
                          coalesce(v_game_name, 'this game'),
                          case when p_team_id is null
                               then 'the game''s public updates'
                               else format('**%s**''s own updates', coalesce(v_team_name, 'the team'))
                          end),
                   'username', 'HS Battleships',
                   'allowed_mentions', '{"parse": []}'::jsonb),
      headers := '{"Content-Type": "application/json"}'::jsonb
    );
  end if;

  return v_row;
end;
$$;
