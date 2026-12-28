// The opening of an event (components/fun/EventStart.jsx): when it plays, and
// in what order the teams come on. Pure, so scripts/moments-selftest.mjs can
// run it under plain Node.

import { isPracticeId } from './practice.js';

/** Somebody who opens the event later than this after its start has missed it. */
export const START_WITHIN_MS = 24 * 3600000;
/** Up to this many other teams come on one by one; more go straight to the line-up. */
export const SOLO_TEAMS = 8;
/** Names shown under a team. */
export const NAMES = 10;

// A game put back to preparation and started again is a new start.
const KEY = (game) => `hs-events:start-seen:${game.id}:${game.started_at}`;

export function startSeen(game) {
  try { return localStorage.getItem(KEY(game)) === '1'; } catch { return true; }
}
export function markStartSeen(game) {
  if (isPracticeId(game.id)) return;
  try { localStorage.setItem(KEY(game), '1'); } catch { /* storage is off: startSeen says it was seen */ }
}

/** Whether this game has started, and recently enough to show it. */
export function startIsNews(game, now = Date.now(), within = START_WITHIN_MS) {
  if (game?.status !== 'active' || game.mode === 'challenge') return false;
  const at = Date.parse(game.started_at ?? '');
  return Number.isFinite(at) && now - at < within;
}

/**
 * The teams as they come on: everybody else first and the player's own last,
 * each with `players`, `more` (names left out) and `mine`. `intro` is false when
 * there are too many to show one by one: then only the own team has its moment.
 *
 *   roster   [{ team_id, profile_id, role, name }]
 */
export function lineUp(teams, roster, myTeamId, uid) {
  const all = teams.map((t, i) => {
    const mine = t.id === myTeamId;
    const names = (roster ?? []).filter((m) => m.team_id === t.id)
      .map((m) => ({ name: m.profile_id === uid ? 'You' : m.name ?? 'Someone', you: m.profile_id === uid, captain: m.role === 'captain' }))
      .sort((a, b) => b.you - a.you || b.captain - a.captain || a.name.localeCompare(b.name));
    return {
      id: t.id, name: t.name, slot: t.slot ?? i + 1, mine,
      players: names.slice(0, NAMES), more: Math.max(0, names.length - NAMES),
    };
  });
  const others = all.filter((t) => !t.mine);
  const own = all.filter((t) => t.mine);
  return { all, intro: others.length > SOLO_TEAMS ? own : [...others, ...own] };
}

/** How long one of `n` other teams is on: about six seconds together. */
export const teamMs = (n) => Math.round(Math.min(1700, Math.max(850, 6400 / Math.max(1, n))));
