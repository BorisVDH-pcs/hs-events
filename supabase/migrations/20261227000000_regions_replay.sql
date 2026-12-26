-- Region Bingo: the finished game, step by step, for the replay.
--
-- Which regions a team opened is its own secret while the game runs
-- (20261226230000), so the end is when everybody gets to see them. The feed
-- cannot tell the whole story: a board carries its newest 50 lines. This hands
-- over the two things the replay draws: a region opened, and a task's points.
--
-- Worked out from the regions and the finished tasks each time it is asked
-- for, never stored: a screenshot taken back after the end is out of the
-- replay too, and its last step always adds up to the final standings.
--
-- Readable by whoever may look at the finished game, as its board and its
-- awards are. Before the end the answer is empty, for organisers as well.

create function regions_replay(p_game_id uuid)
returns table(at timestamptz, team_id uuid, region text, worth int)
language sql stable security definer set search_path = public
as $$
  select x.at, x.team_id, x.region, x.worth
    from (
      select u.opened_at as at, u.team_id, u.region, null::int as worth
        from region_unlocks u
       where u.game_id = p_game_id
      union all
      select c.fired_at, c.team_id, regions_region_at(t.position), t.worth::int
        from tile_claims c
        join tiles t on t.id = c.tile_id
       where t.game_id = p_game_id and c.status = 'completed'
    ) x
   where (select may_spectate_game(p_game_id))
     and exists (select 1 from games g where g.id = p_game_id and g.mode = 'regions')
   -- A task that earned a pick comes before the region the pick opened.
   order by x.at, x.worth nulls last, x.team_id;
$$;

comment on function regions_replay(uuid) is
  'Region Bingo: every region opened (worth is null) and task completed, oldest first. Empty until the game is finished.';

revoke execute on function regions_replay(uuid) from public, anon;
grant  execute on function regions_replay(uuid) to authenticated;

notify pgrst, 'reload schema';
