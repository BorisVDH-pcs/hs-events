// Region Bingo: a finished game cut into the frames of its replay
// (components/regions/RegionReplay.jsx). Pure, so scripts/regions-selftest.mjs
// can run it under plain Node.

import { isPracticeId } from './practice.js';

const DAY = 86400000;
/** About how long a replay runs, and the shortest and longest beat in it. */
const RUN_MS = 18000;
const MIN_BEAT = 60;
const MAX_BEAT = 450;
/** A region coming out is the news: it stays this many beats. */
const OPENING_BEATS = 3;
/** Finished tasks are told in at most about this many frames. */
const TASK_FRAMES = 60;

/**
 * regions_replay rows ({ at, team_id, region, worth }, oldest first; worth is
 * null where a region was opened) as frames:
 *
 *   { at, day, points: { team id: points so far }, opened: { teamId, region } | null, ms }
 *
 * Every opening has a frame of its own. Tasks between two openings are taken
 * together when there are many, so a game of a thousand tasks still plays in
 * seconds and does not redraw the page a thousand times.
 */
export function replayFrames(rows, startedAt = null) {
  const list = rows ?? [];
  if (!list.length) return [];
  const start = Date.parse(startedAt ?? list[0].at);
  const chunk = Math.max(1, Math.ceil(list.filter((r) => r.worth != null).length / TASK_FRAMES));
  const points = {};
  const frames = [];
  const add = (at, opened) => frames.push({
    at,
    day: Math.max(1, Math.floor((Date.parse(at) - start) / DAY) + 1),
    points: { ...points },
    opened,
  });

  let waiting = 0;
  list.forEach((r, i) => {
    if (r.worth == null) {
      add(r.at, { teamId: r.team_id, region: r.region });
      waiting = 0;
      return;
    }
    points[r.team_id] = (points[r.team_id] ?? 0) + Number(r.worth);
    waiting += 1;
    // The tasks just before an opening are told in its frame.
    const next = list[i + 1];
    if (!next || (waiting >= chunk && next.worth != null)) { add(r.at, null); waiting = 0; }
  });

  const beats = frames.reduce((n, f) => n + (f.opened ? OPENING_BEATS : 1), 0);
  const beat = Math.min(MAX_BEAT, Math.max(MIN_BEAT, RUN_MS / beats));
  return frames.map((f) => ({ ...f, ms: Math.round(beat * (f.opened ? OPENING_BEATS : 1)) }));
}

/** The teams that have opened each region after the first `n` frames: Map region key -> [team]. */
export function openedBy(frames, n, teams, regionKeys) {
  const out = new Map(regionKeys.map((key) => [key, []]));
  for (const f of frames.slice(0, n)) {
    const team = f.opened && teams.find((t) => t.id === f.opened.teamId);
    if (team) out.get(f.opened.region)?.push(team);
  }
  return out;
}

const KEY = (gameId) => `hs-events:replay-seen:${gameId}`;

/** Whether this browser has played the replay of this game before. */
export function replaySeen(gameId) {
  try { return localStorage.getItem(KEY(gameId)) === '1'; } catch { return false; }
}
export function markReplaySeen(gameId) {
  if (isPracticeId(gameId)) return; // gone with the page, so nothing to remember
  try { localStorage.setItem(KEY(gameId), '1'); } catch { /* it plays again next time */ }
}
