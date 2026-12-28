// Battleships: which ships went down between two boards, for the sinking
// (components/fun/Sinkings.jsx). Pure, so scripts/moments-selftest.mjs can run
// it under plain Node.

import { GRID, sunkShipIds, toPosition } from './board.js';

/**
 * The enemy's ships my team has sunk: [{ key, cells }], cells as positions in
 * reading order. The server only says of each square that its ship is down, so
 * the ship is the squares that touch: two ships never do, not even at a corner.
 */
export function enemyWrecks(tiles) {
  const left = new Set((tiles ?? [])
    .filter((t) => t.claim_status === 'fired' && t.claim_result === 'hit' && t.ship_sunk)
    .map((t) => t.position));
  const wrecks = [];
  for (const first of [...left].sort((a, b) => a - b)) {
    if (!left.delete(first)) continue;
    const cells = [first];
    for (let i = 0; i < cells.length; i += 1) {
      const p = cells[i];
      const next = [p - GRID, p + GRID, p % GRID !== 1 ? p - 1 : 0, p % GRID !== 0 ? p + 1 : 0];
      for (const n of next) if (left.delete(n)) cells.push(n);
    }
    cells.sort((a, b) => a - b);
    wrecks.push({ key: cells.join('-'), cells });
  }
  return wrecks;
}

/** My own ships that are down, in the same shape. */
export function myWrecks(myShipCells, enemyShots, tiles) {
  const down = sunkShipIds(myShipCells, enemyShots, tiles);
  return [...down].map((id) => ({
    key: String(id),
    cells: myShipCells.filter((c) => c.ship_id === id).map((c) => toPosition(c.row, c.col)).sort((a, b) => a - b),
  }));
}

/** The one that is new since `was`, a list of keys: the last, when a page comes back to several. */
export const newWreck = (was, wrecks) => wrecks.filter((w) => !was.includes(w.key)).at(-1) ?? null;

/**
 * The fleet a ship came from, longest first, for the row of ships under the
 * words: [{ size, state }], state 'afloat', 'gone' or 'now' for the one going
 * down. And how many are left.
 */
export function fleetAfter(fleet, wrecks, wreck) {
  const gone = wrecks.filter((w) => w.key !== wreck.key).map((w) => w.cells.length);
  let now = wreck.cells.length;
  const ships = [...(fleet ?? [])].map(Number).sort((a, b) => b - a).map((size) => {
    if (size === now) { now = null; return { size, state: 'now' }; }
    const i = gone.indexOf(size);
    if (i >= 0) { gone.splice(i, 1); return { size, state: 'gone' }; }
    return { size, state: 'afloat' };
  });
  return { ships, left: ships.filter((s) => s.state === 'afloat').length };
}
