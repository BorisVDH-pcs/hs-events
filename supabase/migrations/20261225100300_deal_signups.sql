-- ============================================================
-- Fair teams in one press
-- ============================================================
--
-- Deals everybody who signed up and has no team over the teams: in random
-- order, each to whichever team is smallest at that moment. So the teams end
-- up within one player of each other, unless players put on by hand had
-- already made one bigger than that.
--
-- Fair in numbers, not in strength: the site knows nothing about how good
-- anybody is. The organiser still moves people by hand afterwards.
--
-- p_again takes the signed-up players off their teams first and deals them
-- afresh. Captains stay where they are, and so does anybody an organiser added
-- who never signed up.
--
-- Before the start only. An organiser who signed up is dealt like anybody
-- else: they put their hand up.

create or replace function admin_deal_signups(p_game_id uuid, p_again boolean default false)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_game   games%rowtype;
  v_player uuid;
  v_team   uuid;
  v_n      int := 0;
begin
  if not may_manage_game(p_game_id) then raise exception 'Not your game'; end if;
  -- Locked, so two presses at once deal one after the other.
  select * into v_game from games where id = p_game_id for update;
  if not found then raise exception 'No such game'; end if;
  if v_game.mode = 'challenge' then
    raise exception 'A challenge sets its teams on its own list';
  end if;
  if v_game.status not in ('setup', 'placement') then
    raise exception 'The game has started — add players by hand now';
  end if;
  if not exists (select 1 from teams where game_id = p_game_id) then
    raise exception 'Add a team first';
  end if;

  if coalesce(p_again, false) then
    delete from team_members tm
     using teams t, game_signups s
     where t.id = tm.team_id and t.game_id = p_game_id
       and s.game_id = p_game_id and s.profile_id = tm.profile_id
       and tm.role = 'member';
  end if;

  for v_player in
    select s.profile_id from game_signups s
     where s.game_id = p_game_id
       and not exists (select 1 from team_members tm join teams t on t.id = tm.team_id
                        where t.game_id = p_game_id and tm.profile_id = s.profile_id)
     order by random()
  loop
    select t.id into v_team
      from teams t left join team_members tm on tm.team_id = t.id
     where t.game_id = p_game_id
     group by t.id
     order by count(tm.profile_id), random()
     limit 1;
    insert into team_members (team_id, profile_id, role) values (v_team, v_player, 'member');
    v_n := v_n + 1;
  end loop;

  return v_n;
end;
$$;

revoke execute on function admin_deal_signups(uuid, boolean) from public, anon;
grant  execute on function admin_deal_signups(uuid, boolean) to authenticated;
