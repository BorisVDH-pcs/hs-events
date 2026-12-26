// Region Bingo: what changed for my team between two boards, for the
// celebrations (components/regions/RegionMoments.jsx). Pure, so
// scripts/regions-selftest.mjs can run it under plain Node.

/** What a board says about my team, as far as a celebration needs it. */
export function boardMark(view) {
  const regions = [...view.regions.values()];
  return {
    open: new Set(regions.filter((r) => r.opened).map((r) => r.key)),
    done: new Set(view.tiles.filter((t) => t.claim_status === 'completed').map((t) => t.id)),
    points: new Map(regions.map((r) => [r.key, r.points ?? 0])),
  };
}

/** Whether the team has just earned a pick here that it can still spend. */
const earned = (view, r, from) => r.need != null && from < r.need && (r.points ?? 0) >= r.need && !r.funds
  && [...view.regions.values()].some((x) => !x.opened);

/**
 * The moments between two boards of the same team in the same game:
 *
 *   { kind: 'open', region }                       a region was opened
 *   { kind: 'task', tile, region, from, to, line } a task was completed:
 *             the region's points before and after, and `line` when that
 *             earned the team a new region
 *
 * One of each at most. A page that comes back after an hour gets the news
 * that matters most, not a queue of ten.
 */
export function momentsBetween(was, view) {
  if (!was || !view) return [];
  const out = [];
  const opened = [...view.regions.values()].filter((r) => r.opened && !was.open.has(r.key))
    .sort((a, b) => (a.openedAt ?? '').localeCompare(b.openedAt ?? ''));

  const tasks = view.tiles
    .filter((t) => t.claim_status === 'completed' && !was.done.has(t.id))
    .map((tile) => {
      const region = view.regions.get(tile.region);
      const from = was.points.get(tile.region) ?? 0;
      return { kind: 'task', tile, region, from, to: region.points ?? 0, line: earned(view, region, from) };
    });
  const task = tasks.find((m) => m.line) ?? tasks.at(-1);
  if (task) out.push(task);
  if (opened.length) out.push({ kind: 'open', region: opened.at(-1) });
  return out;
}
