-- ============================================================
-- Spectating: anybody may look at a finished game's real boards
-- ============================================================
--
-- Asked for by Boris on 2026-12-07, after Game history went live: a history
-- card shows the result, and the battleships one even the two fleets, but not
-- the boards themselves -- the tiles, their pictures, which ones each team
-- took. Those were one press away only for the people who played, and only
-- their own team's. Anybody else opening a past game landed on the waiting
-- room.
--
-- The organiser console already has the screen for this: "View as team"
-- (20261003140000), every team's own player screen, read only, built from
-- admin_board_for_team(). This opens that same function to every signed-in
-- player -- for a FINISHED game only, and only as somebody looking in:
--
--   * Only once the game is over. While it runs a team's board is its
--     secret -- the tiles it has opened, its fleet -- and nothing here
--     changes that: may_spectate_game() is false for any game that is not
--     'finished'. A game re-opened by an organiser (admin_revoke_evidence
--     taking back the shot that ended it) stops being watchable at once.
--
--   * Hidden games (20261121140000) stay hidden: the same rule as
--     game_signup_list and game_history -- organisers, the roster and the
--     people who signed up, nobody else.
--
--   * No screenshots. A spectator is answered with no evidence at all, and
--     with the public activity feed rather than the team's own: the
--     team-private events are the evidence ones (is_team_private_event), and
--     a screenshot is a player's, shown to their team and the organisers who
--     judged it -- not to the whole clan because the game is over.
--
--   * Always as a member, never as the captain: the captain's screen only
--     adds buttons, and a spectator has nothing to press.
--
--   * Read, not act. "Act for team" (20261004130000) is decided by
--     acting_as_team(), which honours organisers only, and every write still
--     checks the caller's own team -- a spectator is on none. The site also
--     holds the screen read only (lib/viewOnly.js).
--
-- Organisers keep exactly what they had: every game, either role, the
-- evidence and the team's private feed.
--
-- The function is patched in place, the way 20261116120100 patches the shared
-- functions, so whatever the modes have added to it since stays.

-- ---- who may look in --------------------------------------------------------

create or replace function may_spectate_game(p_game_id uuid)
returns boolean
language sql stable
security definer set search_path = public as $$
  select auth.uid() is not null and exists (
    select 1
      from games g
     where g.id = p_game_id
       and g.status = 'finished'
       -- The same rule as game_signup_list (20261121140000).
       and (not g.hidden
            or may_manage_game(g.id)
            or exists (select 1 from game_signups s
                        where s.game_id = g.id and s.profile_id = auth.uid())
            or exists (select 1 from team_members tm
                         join teams t on t.id = tm.team_id
                        where t.game_id = g.id and tm.profile_id = auth.uid())));
$$;

revoke execute on function may_spectate_game(uuid) from public, anon;
grant  execute on function may_spectate_game(uuid) to authenticated;

-- ---- admin_board_for_team, opened to spectators ------------------------------

create function pg_temp.spectate_patch(p_fn text, p_old text, p_new text)
returns void
language plpgsql as $$
declare
  v_def text;
  v_n   int;
begin
  -- Line endings normalised, so a body once pasted from Windows still matches.
  v_def := replace(pg_get_functiondef(p_fn::regprocedure), E'\r', '');
  v_n   := (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old);
  if v_n <> 1 then
    raise exception 'spectate patch: % matched % times, expected exactly once: %',
      p_fn, v_n, left(p_old, 120);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- Who may call it: an organiser of the game, as before, or anybody once it is over.
select pg_temp.spectate_patch('admin_board_for_team(uuid,uuid,team_role)',
$o$  if not may_manage_game(p_game_id) then raise exception 'Only an organiser of this game can view a team''s board';$o$,
$n$  if not (may_manage_game(p_game_id) or may_spectate_game(p_game_id)) then
    raise exception 'Only an organiser of this game can view a team''s board until the game is over';$n$);

-- A spectator sees the team as one of its members, never as the captain.
select pg_temp.spectate_patch('admin_board_for_team(uuid,uuid,team_role)',
$o$      jsonb_build_object('team_id', p_team_id, 'role', p_role)),$o$,
$n$      jsonb_build_object('team_id', p_team_id, 'role',
        case when may_manage_game(p_game_id) then p_role else 'member'::team_role end)),$n$);

-- The public feed only: the team's private events are its evidence.
select pg_temp.spectate_patch('admin_board_for_team(uuid,uuid,team_role)',
$o$          and (not is_team_private_event(ge.type) or ge.team_id = p_team_id)$o$,
$n$          and (not is_team_private_event(ge.type)
               or (ge.team_id = p_team_id and may_manage_game(p_game_id)))$n$);

-- And no screenshots. Not filtered after the call but never called:
-- evidence_for_team refuses anybody who is not an organiser, and that refusal
-- would take the whole board down with it.
select pg_temp.spectate_patch('admin_board_for_team(uuid,uuid,team_role)',
$o$    'evidence', coalesce((
      select jsonb_agg(to_jsonb(ev)) from evidence_for_team(p_game_id, p_team_id) ev
    ), '[]'::jsonb),$o$,
$n$    'evidence', case when may_manage_game(p_game_id) then coalesce((
      select jsonb_agg(to_jsonb(ev)) from evidence_for_team(p_game_id, p_team_id) ev
    ), '[]'::jsonb) else '[]'::jsonb end,$n$);
