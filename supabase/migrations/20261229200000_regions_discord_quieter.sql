-- Region Bingo: the game's shared Discord channel says nothing of single tiles,
-- and names the regions teams complete and open.
--
-- Until now it got a line for every completed tile and every opened region,
-- and named no region at all (20261226230000). Agreed 2026-12-29: during play
-- it only says that a team has enough points in a region to pick its next one,
-- and that a team opened a region, each with the region's name. The start, a reset, the winner, announcements and
-- reminders are sent as before.
--
-- Only Discord changes. The site's feed keeps its rows, and still tells other
-- teams nothing of which region: the name is read here from the secret half of
-- the event.

-- An empty line means "nothing to say". Null still means "not mine", which
-- would fall through to discord_line's shared wording.
create or replace function regions_discord_line(p_event game_events, p_team text)
returns text
language plpgsql stable security definer set search_path = public
as $$
declare
  p       jsonb := p_event.payload;
  v_rname text  := coalesce(
    p_event.payload ->> 'region_name',
    (select d.details ->> 'region_name' from region_event_details d where d.event_id = p_event.id),
    'a region');
begin
  if p_event.type = 'game_started' then
    return ':world_map: **Region Bingo has begun!** Captains, pick your team''s first region.';
  elsif p_event.type = 'game_reset' then
    return 'Region Bingo has been reset — every region is locked again.';
  elsif p_event.type = 'tile_completed' then
    return '';
  elsif p_event.type = 'region_opened' then
    return case when (p ->> 'first')::boolean
      then format(':round_pushpin: **%s** starts in **%s**.', p_team, v_rname)
      else format(':unlock: **%s** opened **%s**.', p_team, v_rname) end;
  elsif p_event.type = 'region_completed' then
    return case when coalesce((p ->> 'can_pick')::boolean, true)
      then format(':white_check_mark: **%s** reached %s%% of **%s** and can pick a new region.',
                  p_team, p ->> 'threshold', v_rname)
      else format(':white_check_mark: **%s** reached %s%% of **%s**.',
                  p_team, p ->> 'threshold', v_rname) end;
  elsif p_event.type = 'game_ended' then
    return case
      when p_event.team_id is null then
        case p ->> 'reason'
          when 'time_up' then ':hourglass: **Time''s up!** Nobody scored, so nobody wins.'
          else 'The organiser ended the game. Nobody scored, so nobody wins.'
        end
      when p ->> 'reason' = 'time_up' then
        format(':hourglass: **Time''s up!** :trophy: **%s** wins with %s points.', p_team, p ->> 'points')
      else
        format('The organiser ended the game. :trophy: **%s** wins with %s points.', p_team, p ->> 'points')
    end;
  end if;
  return null;
end;
$$;

-- relay_flush: an empty line is left out of the message, and when nothing is
-- left no message is sent. The rows are marked as dealt with either way, so
-- they do not stay in the queue.
create function pg_temp.relay_patch(p_old text, p_new text)
returns void
language plpgsql as $$
declare
  v_fn  constant regprocedure := 'relay_flush(uuid,uuid,text,integer,boolean)'::regprocedure;
  v_def text := replace(pg_get_functiondef(v_fn), E'\r', '');
begin
  if (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'relay_flush is not the body this migration expects: %', p_old;
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

select pg_temp.relay_patch(
  'discord_line(e.*) as line',
  'nullif(discord_line(e.*), '''') as line');
select pg_temp.relay_patch(
$o$  if v_ids is null then return 0; end if;
$o$,
$n$  if v_ids is null then return 0; end if;

  -- Nothing in it to say: no message, and nothing left waiting.
  if v_body is null then
    update game_events set relayed_at = now() where id = any(v_ids);
    return 0;
  end if;
$n$);
