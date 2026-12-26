// Region Bingo's own cut of the world map (components/regions/RegionMap.jsx).
//
// Same picture and same pixels as Territory's (territoryWorld.js), 40 game
// tiles further south so the Void Knights' Outpost is on it. The outlines are
// its own: they follow the region the OSRS Wiki gives each place, islands
// included. Territory's follow its 64 places, which are game rules. Both files
// in public/regions/ are built by tools/region_map.py.
//
// Every box is in map pixels: px = game x - 1016, py = 4160 - game y.

export const WORLD = {
  src: 'regions/world.webp',
  areas: 'regions/areas.json',
  width: 2960,
  height: 1540,
  credit: 'Map © Jagex Ltd. Render by Explv (explv.github.io).',
};

/** The world as a wide screen shows it, less the empty sea at the sides. */
export const WHOLE = { x: 40, y: 0, w: 2830, h: 1540 };

// A phone shows it in two parts, one under the other, which makes everything
// 1.6 times as big: the main lands, and Kourend with Varlamore (EAST and WEST
// are at one scale, so WEST is as wide as WEST.w / EAST.w of the frame).
export const EAST = { x: 1032, y: 20, w: 1822, h: 1520 };
export const WEST = { x: 60, y: 95, w: 850, h: 1240 };
export const WESTERN = new Set(['kourend', 'varlamore']);

/** Where each region's name sits, on its own land. Asgarnia's is low, or its
    points would run into Misthalin's. */
export const LABEL_AT = {
  misthalin: [2230, 735],
  asgarnia: [1925, 890],
  kandarin: [1575, 700],
  fremennik: [1722, 452],
  wilderness: [2140, 430],
  morytania: [2590, 800],
  desert: [2325, 1235],
  karamja: [1840, 1150],
  tirannwn: [1262, 870],
  kourend: [560, 560],
  varlamore: [560, 1040],
};

/** The bounds of one or more outlines drawn in absolute M/L/Z steps. */
export function pathBox(d) {
  const n = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (let i = 0; i + 1 < n.length; i += 2) {
    x0 = Math.min(x0, n[i]); x1 = Math.max(x1, n[i]);
    y0 = Math.min(y0, n[i + 1]); y1 = Math.max(y1, n[i + 1]);
  }
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/**
 * What the map flies to for a region: its largest piece of land. Its islands
 * can lie across the world (Fossil Island and the Isle of Souls are both
 * Misthalin's), and a frame round all of them would zoom in on nothing.
 */
export function mainBox(d) {
  return d.split('Z').map(pathBox).filter(Boolean)
    .sort((a, b) => b.w * b.h - a.w * a.h)[0] ?? null;
}
