-- ============================================================
-- Bingo line bonuses: extra points for a full row or column
-- ============================================================
--
-- Off (0) for every game unless its organiser sets it before the start, and a
-- game with 0 is scored, ranked and worded exactly as before.
--
-- With a bonus, a team's score is its completed tiles plus the bonus for every
-- row and every column it has completed. Diagonals do not count. Nothing is
-- stored: lines are counted from the completed tiles, so a screenshot taken
-- back takes the line back with it.
--
-- The game still ends on a full card or at its end time. The most points wins
-- and a tie still goes to whoever got there first.

alter table games add column if not exists line_bonus smallint not null default 0
  check (line_bonus between 0 and 25);

comment on column games.line_bonus is
  'Bingo: extra points per completed row or column, 0 for none (admin_set_line_bonus).';

create or replace function admin_set_line_bonus(p_game_id uuid, p_points int)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_game games%rowtype;
begin
  if not may_manage_game(p_game_id) then raise exception 'Not your game'; end if;
  select * into v_game from games where id = p_game_id;
  if not found then raise exception 'No such game'; end if;
  if v_game.mode <> 'bingo' then raise exception 'Only a bingo has line bonuses'; end if;
  if v_game.status not in ('setup', 'placement') then
    raise exception 'The bingo has started — its scoring is fixed now';
  end if;
  if p_points is null or p_points < 0 or p_points > 25 then
    raise exception 'A line bonus is 0 to 25 points';
  end if;
  update games set line_bonus = p_points where id = p_game_id;
end;
$$;

revoke execute on function admin_set_line_bonus(uuid, int) from public, anon;
grant  execute on function admin_set_line_bonus(uuid, int) to authenticated;

-- bingo_standings: body from 20261001120100_bingo_mode.sql, plus lines and
-- points, and ranked on points. Dropped first because its columns change; its
-- grants are restated below. Every caller names the columns it reads.
drop function bingo_standings(uuid);

create function bingo_standings(p_game_id uuid)
returns table (
  team_id            uuid,
  team_name          text,
  slot               smallint,
  tiles_completed    integer,
  tiles_total        integer,
  last_completed_at  timestamptz,
  completed_tile_ids uuid[],
  place              integer,
  lines              integer,
  points             integer
)
language sql
stable
security definer
set search_path = public
as $$
  with done as (
    select te.id, te.name, te.slot,
           count(c.id)::int as n,
           max(c.fired_at)  as last_at,
           coalesce(array_agg(c.tile_id order by c.fired_at)
                      filter (where c.id is not null), '{}'::uuid[]) as ids
      from teams te
      left join tile_claims c on c.team_id = te.id and c.status = 'completed'
     where te.game_id = p_game_id
     group by te.id, te.name, te.slot
  ), scored as (
    select d.*, l.n as lines, d.n + l.n * g.line_bonus as points
      from done d
      join games g on g.id = p_game_id
      cross join lateral (
        select (select count(*) from (select 1 from tiles t where t.id = any(d.ids)
                                       group by t.row having count(*) = g.grid_size) r)::int
             + (select count(*) from (select 1 from tiles t where t.id = any(d.ids)
                                       group by t.col having count(*) = g.grid_size) k)::int as n
      ) l
  )
  select s.id, s.name, s.slot, s.n,
         (select count(*)::int from tiles t where t.game_id = p_game_id),
         s.last_at, s.ids,
         (row_number() over (order by s.points desc, s.last_at asc nulls last, s.slot))::int,
         s.lines, s.points
    from scored s
   order by 8;
$$;

revoke execute on function bingo_standings(uuid) from public, anon;
grant  execute on function bingo_standings(uuid) to authenticated;

-- ============================================================
-- The shared functions, patched in place
-- ============================================================

create function pg_temp.line_patch(p_fn text, p_old text, p_new text)
returns void
language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r', '');
  v_n   int  := (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old);
begin
  if v_n <> 1 then
    raise exception 'line bonus patch: % matched % times, expected exactly once: %',
      p_fn, v_n, left(p_old, 120);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- A finished tile says which lines it completed, in a game that pays for them.
select pg_temp.line_patch('complete_bingo_tile(uuid)',
$o$                             'tiles_completed', v_done,
                             'tiles_total',     v_total));$o$,
$n$                             'tiles_completed', v_done,
                             'tiles_total',     v_total)
          || bingo_line_payload(v_claim.team_id, v_tile.id));$n$);

-- {} without a line bonus, so those events are what they always were.
create function bingo_line_payload(p_team_id uuid, p_tile_id uuid)
returns jsonb
language sql stable security definer set search_path = public as $$
  select case when g.line_bonus = 0 then '{}'::jsonb else jsonb_build_object(
           'points', s.points,
           'line_bonus', g.line_bonus,
           'lines_made',
             (select count(*) from tiles x where x.game_id = g.id and x.row = t.row
                                             and x.id = any(s.completed_tile_ids)) / g.grid_size
           + (select count(*) from tiles x where x.game_id = g.id and x.col = t.col
                                             and x.id = any(s.completed_tile_ids)) / g.grid_size) end
    from tiles t
    join games g on g.id = t.game_id
    join bingo_standings(g.id) s on s.team_id = p_team_id
   where t.id = p_tile_id;
$$;
revoke execute on function bingo_line_payload(uuid, uuid) from public, anon, authenticated;

select pg_temp.line_patch('finish_bingo(uuid,text)',
$o$                             'tiles_total',     v_game.grid_size * v_game.grid_size));$o$,
$n$                             'tiles_total',     v_game.grid_size * v_game.grid_size)
          || case when v_game.line_bonus > 0 and v_winner is not null
                  then jsonb_build_object('points', (select s.points from bingo_standings(p_game_id) s
                                                      where s.team_id = v_winner))
                  else '{}'::jsonb end);$n$);

-- Game history: the score is the points, out of the most a card can give.
select pg_temp.line_patch('game_history(integer)',
$o$'id', b.team_id, 'name', b.team_name, 'score', b.tiles_completed,$o$,
$n$'id', b.team_id, 'name', b.team_name, 'score', b.points,$n$);
select pg_temp.line_patch('game_history(integer)',
$o$          v_out := v_game.grid_size * v_game.grid_size;$o$,
$n$          v_out := v_game.grid_size * v_game.grid_size
                   + 2 * v_game.grid_size * v_game.line_bonus;$n$);
select pg_temp.line_patch('game_history(integer)',
$o$      'winner_id',      v_win,$o$,
$n$      'winner_id',      v_win,
      'line_bonus',     v_game.line_bonus,$n$);

-- Discord: the two lines that carry points. Null otherwise.
create or replace function bingo_points_discord_line(p_event game_events)
returns text
language plpgsql stable security definer set search_path = public as $$
declare
  p      jsonb := p_event.payload;
  v_team text;
  v_n    int   := coalesce((p ->> 'lines_made')::int, 0);
begin
  if not (p ? 'points')
     or not exists (select 1 from games g where g.id = p_event.game_id and g.mode = 'bingo') then
    return null;
  end if;
  select name into v_team from teams where id = p_event.team_id;

  if p_event.type = 'tile_completed' then
    return format(':white_check_mark: **%s** completed **%s**%s — %s points.', v_team,
                  coalesce(p ->> 'tile_name', 'a tile'),
                  case v_n when 0 then ''
                           when 1 then format(' and a full line (+%s)', p ->> 'line_bonus')
                           else format(' and two full lines (+%s)', 2 * (p ->> 'line_bonus')::int) end,
                  p ->> 'points');
  elsif p_event.type = 'game_ended' and p ->> 'reason' <> 'full_card' then
    return format('%s :trophy: **%s** wins with %s points.',
                  case when p ->> 'reason' = 'time_up' then ':hourglass: **Time''s up!**'
                       else 'The organiser ended the game.' end,
                  v_team, p ->> 'points');
  end if;
  return null;
end;
$$;
revoke execute on function bingo_points_discord_line(game_events) from public, anon, authenticated;

select pg_temp.line_patch('discord_line(game_events)',
$o$  v_line := group_fun_discord_line(p_event);
  if v_line is not null then return v_line; end if;$o$,
$n$  v_line := group_fun_discord_line(p_event);
  if v_line is not null then return v_line; end if;
  v_line := bingo_points_discord_line(p_event);
  if v_line is not null then return v_line; end if;$n$);

drop function pg_temp.line_patch(text, text, text);
