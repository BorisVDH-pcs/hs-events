// "While you were away": what my team did, and where it stands, since this
// device last had the game open (components/fun/Away.jsx). Pure apart from the
// storage at the bottom, so scripts/moments-selftest.mjs can run it under
// plain Node.

import { isPracticeId } from './practice.js';

/** Less than this is not away. */
export const AWAY_MS = 3 * 3600000;
/** Tiles shown by name, and teams in the race. */
export const SHOWN = 4;
export const RACE = 5;

const byPlace = (rows) => rows.map((r) => ({
  id: r.team_id, name: r.team_name, slot: r.slot, place: r.place,
}));

/**
 * How each kind of game counts: the teams with a score, best first, and the
 * word for it. Not Territory or a challenge: they have no list of a team's
 * finished tiles to tell of.
 */
const MODES = {
  bingo: (b) => {
    const points = (b.game.line_bonus ?? 0) > 0;
    return {
      unit: points ? 'point' : 'tile',
      rows: byPlace(b.standings ?? []).map((r, i) => ({ ...r, score: (points ? b.standings[i].points : null) ?? b.standings[i].tiles_completed ?? 0 })),
    };
  },
  regions: (b) => ({ unit: 'point', rows: byPlace(b.standings ?? []).map((r, i) => ({ ...r, score: b.standings[i].points ?? 0 })) }),
  snakes: (b) => ({ unit: 'square', rows: byPlace(b.standings ?? []).map((r, i) => ({ ...r, score: b.standings[i].board_tile ?? 0 })) }),
  battleships: (b) => {
    const slot = new Map((b.teams ?? []).map((t, i) => [t.id, t.slot ?? i + 1]));
    const rows = [...(b.scores ?? [])].sort((x, y) => (y.hits ?? 0) - (x.hits ?? 0));
    return {
      unit: 'hit',
      rows: rows.map((r) => ({
        id: r.team_id, name: r.team_name, slot: slot.get(r.team_id), score: r.hits ?? 0,
        place: rows.findIndex((x) => (x.hits ?? 0) === (r.hits ?? 0)) + 1,
      })),
    };
  },
};

const doneTiles = (b) => (b.tiles ?? []).filter((t) => t.claim_status === 'completed' || t.claim_status === 'fired');

/** What is remembered of a board, or null for one there is nothing to tell of. */
export function snapshot(board, at = Date.now()) {
  if (board?.game?.status !== 'active' || !MODES[board.game.mode]) return null;
  const { rows } = MODES[board.game.mode](board);
  return {
    at,
    done: doneTiles(board).map((t) => t.id),
    teams: Object.fromEntries(rows.map((r) => [r.id, [r.place, r.score]])),
  };
}

export const longAway = (was, now = Date.now()) => Boolean(was) && now - was.at >= AWAY_MS;

/**
 * The news for `myTeamId` between a snapshot and the board now, or null when
 * nothing of theirs was finished and their place is the same.
 *
 *   got    the finished tiles, the first SHOWN of them; `count` is all of them
 *   race   the teams around mine: { id, name, slot, mine, was, now, from, to,
 *          wasRow, row }, with from and to the real places
 */
export function recapBetween(was, board, myTeamId) {
  if (!was || !myTeamId || !snapshot(board)) return null;
  const { unit, rows } = MODES[board.game.mode](board);
  const before = new Set(was.done);
  const fresh = doneTiles(board).filter((t) => !before.has(t.id));
  const mine = rows.findIndex((r) => r.id === myTeamId);
  if (mine < 0 || !was.teams[myTeamId]) return null;
  const from = was.teams[myTeamId][0];
  const to = rows[mine].place;
  if (!fresh.length && from === to) return null;

  // A window of the standings with my team in it, and the ones it passed.
  const start = Math.max(0, Math.min(mine - 2, rows.length - RACE));
  const shown = rows.slice(start, start + RACE);
  const old = (r) => was.teams[r.id] ?? [r.place, 0];
  const wasOrder = [...shown].sort((a, b) => old(a)[0] - old(b)[0] || old(b)[1] - old(a)[1]);
  const ahead = rows.filter((r) => r.score > rows[mine].score).at(-1) ?? null;
  return {
    gameId: board.game.id, gameName: board.game.name, team: rows[mine].name, since: was.at, unit,
    count: fresh.length,
    got: fresh.slice(-SHOWN).map((t) => ({ id: t.id, name: t.name, icon: t.icon })),
    from, to,
    behind: ahead ? { by: ahead.score - rows[mine].score, place: ahead.place } : null,
    race: shown.map((r, i) => ({
      id: r.id, name: r.name, slot: r.slot, mine: r.id === myTeamId,
      was: old(r)[1], now: r.score, from: old(r)[0], to: r.place, wasRow: wasOrder.indexOf(r), row: i,
    })),
  };
}

/** How long they were away, as near as it matters. */
export function sinceText(at, now = Date.now()) {
  const hours = Math.round((now - at) / 3600000);
  if (hours < 24) return `the last ${hours} hours`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'the last day' : `the last ${days} days`;
}

const KEY = (uid, gameId) => `hs-events:last-seen:${uid}:${gameId}`;

export function readSeen(uid, gameId) {
  try {
    const s = JSON.parse(localStorage.getItem(KEY(uid, gameId)) ?? 'null');
    return Number.isFinite(s?.at) && Array.isArray(s.done) && s.teams ? s : null;
  } catch { return null; }
}

/** Remembers the board, or forgets the game once there is nothing more to tell. */
export function writeSeen(uid, board) {
  if (!board?.game || isPracticeId(board.game.id)) return;
  const snap = snapshot(board);
  try {
    if (snap) localStorage.setItem(KEY(uid, board.game.id), JSON.stringify(snap));
    else localStorage.removeItem(KEY(uid, board.game.id));
  } catch { /* storage is off: no recap */ }
}
