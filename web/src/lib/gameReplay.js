// Finished games of Bingo, Snakes and Ladders and Battleships, cut into the
// frames of their replay (components/fun/GameReplay.jsx), from the feed. Region
// Bingo has its own (regionReplay.js). Pure, so scripts/moments-selftest.mjs
// can run it under plain Node.

import { GRID } from './board.js';
import { isLadder } from './snakes.js';

const DAY = 86400000;
/** About how long a replay runs, and the shortest and longest beat in it. */
const RUN_MS = 20000;
const MIN_BEAT = 60;
const MAX_BEAT = 520;
/** Small steps are told in at most about this many frames. */
const STEPS = 90;

/** Gives every frame its day and how long it stays: `beats` of them, as many as fit the run. */
function pace(frames, startedAt) {
  if (!frames.length) return [];
  const start = Date.parse(startedAt ?? frames[0].at);
  const beats = frames.reduce((n, f) => n + f.beats, 0);
  const beat = Math.min(MAX_BEAT, Math.max(MIN_BEAT, RUN_MS / beats));
  return frames.map((f) => ({
    ...f, day: Math.max(1, Math.floor((Date.parse(f.at) - start) / DAY) + 1), ms: Math.round(beat * f.beats),
  }));
}

const inOrder = (events, ...types) => (events ?? []).filter((e) => types.includes(e.type) && e.team_id)
  .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));

/**
 * Bingo: { points: { team id: tiles or points }, cards: { team id: [tile id] },
 * news: [{ teamId, tileId }] }.
 *
 *   standings  how it ended. A tile that was taken back is in the feed but not
 *              in there, and one finished twice counts from the last time.
 */
export function bingoFrames({ events, standings, startedAt }) {
  const kept = new Map(standings.map((s) => [s.team_id, new Set(s.completed_tile_ids ?? [])]));
  const last = new Map();
  for (const e of inOrder(events, 'tile_completed')) {
    if (kept.get(e.team_id)?.has(e.payload?.tile_id)) last.set(`${e.team_id} ${e.payload.tile_id}`, e);
  }
  const list = [...last.values()].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  const chunk = Math.max(1, Math.ceil(list.length / STEPS));
  const cards = {};
  const frames = [];
  for (let i = 0; i < list.length; i += chunk) {
    const part = list.slice(i, i + chunk);
    for (const e of part) cards[e.team_id] = [...(cards[e.team_id] ?? []), e.payload.tile_id];
    frames.push({
      at: part.at(-1).created_at, beats: 1, cards: { ...cards },
      points: Object.fromEntries(Object.entries(cards).map(([id, ids]) => [id, ids.length])),
      news: part.map((e) => ({ teamId: e.team_id, tileId: e.payload.tile_id })),
    });
  }
  return pace(frames, startedAt);
}

/**
 * Snakes and Ladders: { points: { team id: square }, jump: { teamId, from, to,
 * ladder } | null }. A snake or a ladder has a frame of its own, with the team
 * at its start in the frame before. Plain moves share one when there are many.
 */
export function snakesFrames({ events, startedAt }) {
  const moves = inOrder(events, 'team_moved').filter((e) => e.payload?.to != null);
  const plain = moves.filter((e) => !e.payload.jumps?.length).length;
  const chunk = Math.max(1, Math.ceil(plain / STEPS));
  const points = {};
  const frames = [];
  let waiting = 0;
  const add = (at, jump = null) => { frames.push({ at, beats: jump ? 3 : 1, points: { ...points }, jump }); waiting = 0; };
  moves.forEach((e, i) => {
    const { to, jumps = [] } = e.payload;
    for (const j of jumps ?? []) {
      points[e.team_id] = Number(j.from);
      add(e.created_at);
      points[e.team_id] = Number(j.to);
      add(e.created_at, { teamId: e.team_id, from: Number(j.from), to: Number(j.to), ladder: isLadder(j) });
    }
    if (points[e.team_id] !== Number(to)) { points[e.team_id] = Number(to); waiting += 1; }
    if (waiting && (waiting >= chunk || i === moves.length - 1)) add(e.created_at);
  });
  return pace(frames, startedAt);
}

/** The hits that touch the one at `position`, itself included: the ship, once it is down. */
function shipAt(shots, position) {
  const cells = [position];
  for (let i = 0; i < cells.length; i += 1) {
    const p = cells[i];
    const next = [p - GRID, p + GRID, p % GRID !== 1 ? p - 1 : 0, p % GRID !== 0 ? p + 1 : 0];
    for (const n of next) if (shots[n] && shots[n] !== 'miss' && !cells.includes(n)) cells.push(n);
  }
  return cells;
}

/**
 * Battleships: { points: { team id: hits }, sunk: { team id: ships sunk },
 * shots: { team id: { position: 'hit' | 'miss' | 'sunk' } }, news: { teamId,
 * position, result, sank } }. `shots` is by the team that fired.
 */
export function battleFrames({ events, startedAt }) {
  const shots = {};
  const sunk = {};
  const frames = [];
  for (const e of inOrder(events, 'shot_fired', 'ship_sunk')) {
    const team = e.team_id;
    if (e.type === 'ship_sunk') {
      const now = frames.findLast((f) => f.news.teamId === team && f.news.result === 'hit');
      if (!now) continue;
      const cells = shipAt(shots[team], now.news.position);
      shots[team] = { ...shots[team], ...Object.fromEntries(cells.map((p) => [p, 'sunk'])) };
      sunk[team] = (sunk[team] ?? 0) + 1;
      Object.assign(now, { beats: 4, shots: { ...shots }, sunk: { ...sunk }, news: { ...now.news, sank: cells.length } });
      continue;
    }
    const { position, result } = e.payload;
    shots[team] = { ...shots[team], [position]: result };
    frames.push({
      at: e.created_at, beats: 1, shots: { ...shots }, sunk: { ...sunk },
      points: Object.fromEntries(Object.entries(shots).map(([id, s]) => [id, Object.values(s).filter((r) => r !== 'miss').length])),
      news: { teamId: team, position, result, sank: 0 },
    });
  }
  return pace(frames, startedAt);
}
