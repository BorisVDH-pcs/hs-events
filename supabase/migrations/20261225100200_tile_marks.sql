-- ============================================================
-- "I'm on this": a player marks the tile they are working on
-- ============================================================
--
-- For the modes where a team works on many tiles at once: bingo, Region Bingo
-- and Territory. A mark is a note to the team, never a lock: anybody may still
-- submit for the tile, and two players may both be on it.
--
-- PRIVATE TO THE TEAM. What a team is working on is worth knowing to another
-- team, so the table has no client grants and the two functions below answer
-- a team's own members only. An organiser looking in on a team is not a member
-- and sees none.
--
-- A mark writes no game_event. An event reloads the board of every open page,
-- and is posted to Discord; a mark is worth neither. The site reads the marks
-- again every half minute instead.
--
-- A mark is dropped from the answer once the tile is done, a day after it was
-- made, and when the game is reset, so nobody has to tidy up.

create table if not exists tile_marks (
  tile_id    uuid not null references tiles(id)    on delete cascade,
  team_id    uuid not null references teams(id)    on delete cascade,
  profile_id uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (tile_id, profile_id)
);
create index if not exists tile_marks_team_idx on tile_marks (team_id);

alter table tile_marks enable row level security;
revoke all on tile_marks from anon, authenticated;

create or replace function tile_mark(p_tile_id uuid, p_on boolean)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_tile tiles%rowtype;
  v_game games%rowtype;
  v_team uuid;
begin
  select * into v_tile from tiles where id = p_tile_id;
  if not found then raise exception 'No such tile'; end if;
  select * into v_game from games where id = v_tile.game_id;

  -- The caller's own seat, not my_team_in_game(): that also answers an
  -- organiser acting for a team, and "I'm on this" is about a person.
  select tm.team_id into v_team
    from team_members tm join teams t on t.id = tm.team_id
   where t.game_id = v_game.id and tm.profile_id = auth.uid()
   order by t.name limit 1;
  if v_team is null then raise exception 'You are not on a team in this game'; end if;

  if not coalesce(p_on, false) then
    delete from tile_marks where tile_id = p_tile_id and profile_id = auth.uid();
    return;
  end if;

  if v_game.mode not in ('bingo', 'regions', 'territory') then
    raise exception 'This game has no marks';
  end if;
  if v_game.status <> 'active' or (v_game.ends_at is not null and now() >= v_game.ends_at) then
    raise exception 'The game is not running';
  end if;
  if not regions_tile_visible(v_game.id, v_team, v_tile.position) then
    raise exception 'Your team has not opened that region';
  end if;
  if exists (select 1 from tile_claims c
              where c.tile_id = p_tile_id and c.team_id = v_team and c.status = 'completed') then
    raise exception 'Your team has already completed that tile';
  end if;

  insert into tile_marks (tile_id, team_id, profile_id)
  values (p_tile_id, v_team, auth.uid())
  on conflict (tile_id, profile_id)
  do update set team_id = excluded.team_id, created_at = now();
end;
$$;

create or replace function tile_marks_for_me(p_game_id uuid)
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'tile_id', m.tile_id,
           'name',    p.display_name,
           'mine',    m.profile_id = auth.uid())
         order by m.created_at), '[]'::jsonb)
    from tile_marks m
    join tiles t        on t.id = m.tile_id and t.game_id = p_game_id
    join games g        on g.id = t.game_id and g.status = 'active'
    join profiles p     on p.id = m.profile_id
    -- Still on the team they made it for.
    join team_members a on a.team_id = m.team_id and a.profile_id = m.profile_id
    -- And the caller is on it too.
    join team_members c on c.team_id = m.team_id and c.profile_id = auth.uid()
   where m.created_at > now() - interval '24 hours'
     and m.created_at >= coalesce(g.started_at, m.created_at)
     and not exists (select 1 from tile_claims tc
                      where tc.tile_id = m.tile_id and tc.team_id = m.team_id
                        and tc.status = 'completed');
$$;

revoke execute on function tile_mark(uuid, boolean)     from public, anon;
grant  execute on function tile_mark(uuid, boolean)     to authenticated;
revoke execute on function tile_marks_for_me(uuid)      from public, anon;
grant  execute on function tile_marks_for_me(uuid)      to authenticated;
