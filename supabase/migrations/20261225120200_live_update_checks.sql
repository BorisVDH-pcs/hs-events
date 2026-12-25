-- ============================================================
-- Live updates stay quick, however many events there have been
-- ============================================================
--
-- For every feed row Realtime runs the read policy on game_events once for
-- every open page, to decide who may hear it. On a team's own rows that asks
-- my_team_ids(), which looks a player up in team_members -- and the only index
-- there starts with the team, so each look read the whole table: every
-- membership of every event ever held.
--
-- Measured on a local copy with 60 pages open and 5,000 memberships: twenty
-- private rows took 20 seconds to check, and Realtime gave up and started over,
-- so no page heard anything. With the index, 0.8 seconds. Every other read
-- that starts from "which teams am I on" gets quicker with it.

create index if not exists team_members_profile_idx on team_members (profile_id, team_id);

-- The same policy as 0039, word for word, but for `(select is_admin())`:
-- written like that Postgres works it out once per read of the feed, not once
-- for every private line of another team it passes over.
alter policy events_read on game_events using (
  (not is_team_private_event(type))
  or team_id in (select my_team_ids())
  or (select is_admin())
);
