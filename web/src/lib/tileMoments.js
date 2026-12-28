// A tile my team finished, told as a moment (components/fun/TileMoments.jsx).
// Pure, so scripts/moments-selftest.mjs can run it under plain Node.

/** The tiles of a board my team has done. */
export const doneTiles = (tiles) => (tiles ?? []).filter((t) => t.claim_status === 'completed').map((t) => t.id);

/**
 * What is new on a board since `was`, a list of ids: { tile, more, from, to },
 * the last tile finished, how many others came with it, and the count before
 * and after. Null when nothing is.
 *
 *   mine   the id of the tile this player has open: theirs is the one to tell
 */
export function tileMoment(was, tiles, mine = null) {
  const done = doneTiles(tiles);
  const fresh = done.filter((id) => !was.includes(id));
  if (!fresh.length) return null;
  const id = fresh.includes(mine) ? mine : fresh.at(-1);
  return { tile: tiles.find((t) => t.id === id), more: fresh.length - 1, from: done.length - fresh.length, to: done.length };
}
