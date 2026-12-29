// Region Bingo tiles that count themselves: XP in a skill, or EHB, gained by
// the whole team since it opened the region (20261229220000_region_xp_tiles.sql).
// The counting is the server's. This is the wording, and the guess at what a
// tile counts from its name.

import { WOM_METRICS } from './challenge.js';
import { PER_MILLION } from './millions.js';

/** What a tile can count: the skills and EHB. xp_metrics() is the same list. */
export const WOM_COUNTERS = WOM_METRICS
  .filter((m) => m.group === 'Skills' || m.value === 'ehb')
  .map((m) => ({ value: m.value, name: m.value === 'ehb' ? 'EHB' : m.name }));

const nameOf = (metric) => WOM_COUNTERS.find((m) => m.value === metric)?.name ?? metric;

/** Stored tenths of a million (lib/millions.js) -> GP, which is what a GP tile's counter is in. */
export const fromTenths = (tenths) => (Number(tenths) || 0) * (1e6 / PER_MILLION);

/** "Cooking XP", "EHB", "GP". */
export const counterLabel = (metric) => (metric === 'gp' ? 'GP' : metric === 'ehb' ? 'EHB' : `${nameOf(metric)} XP`);

/**
 * "1.32M", "950K", "820", and "82.4" for EHB. Always rounded down: a tile at
 * 1,999,999 of 2M must not read as 2M and still be open.
 */
export function amountText(metric, n) {
  const v = Math.max(0, Number(n) || 0);
  const cut = (x, d) => String(Math.floor(x * 10 ** d + 1e-6) / 10 ** d);
  if (metric === 'ehb') return cut(v, 1);
  if (metric === 'gp' && v >= 1e6) return v >= 1e9 ? `${cut(v / 1e9, 2)}B` : `${cut(v / 1e6, 1)}M`;
  if (v >= 1e6) return `${cut(v / 1e6, 2)}M`;
  if (v >= 1e3) return `${cut(v / 1e3, 0)}K`;
  return cut(v, 0);
}

/** "1.32M of 2M". */
export const counterText = (c) => `${amountText(c.metric, c.gained)} of ${amountText(c.metric, c.target)}`;

/** How far, 0 to 1. */
export const counterShare = (c) => Math.min(1, Math.max(0, Number(c.gained) / Number(c.target)));

/** "4M" or "80", as an organiser types it, or null. XP without a letter is as written. */
export function readAmount(metric, text) {
  const m = /^\s*(\d[\d ,]*(?:\.\d+)?)\s*([mk]?)\s*$/i.exec(String(text ?? ''));
  if (!m) return null;
  const n = Number(m[1].replace(/[ ,]/g, '')) * ({ m: 1e6, k: 1e3 }[m[2].toLowerCase()] ?? 1);
  const whole = Math.round(n);
  if (metric === 'ehb' && m[2]) return null;
  return whole >= 1 && whole <= 1e11 ? whole : null;
}

const SKILL_WORDS = new Map([
  ...WOM_COUNTERS.filter((m) => m.value !== 'ehb').map((m) => [m.value, m.value]),
  ['runecraft', 'runecrafting'], ['total', 'overall'], ['defense', 'defence'], ['hp', 'hitpoints'],
]);

/** What a tile named "4M Cooking XP" or "Earn 80 EHB" asks for, or null. */
export function guessCounter(name) {
  const text = String(name ?? '');
  const ehb = /(\d+)\s*(?:hours?\s+)?ehb\b/i.exec(text);
  if (ehb) return { metric: 'ehb', target: Number(ehb[1]) };
  const xp = /(\d[\d,.]*)\s*(m|mil|million|k)?\s+(?:of\s+)?([a-z]+)\s+(?:xp|exp|experience)\b/i.exec(text);
  const metric = xp && SKILL_WORDS.get(xp[3].toLowerCase());
  if (!metric) return null;
  const target = readAmount(metric, `${xp[1]}${xp[2] ? xp[2][0] : ''}`);
  return target ? { metric, target } : null;
}

/** The GP tiles of a region that share one total. */
export const lootTiles = (tiles) => tiles.filter((t) => t.counter?.metric === 'gp');

/** Where the next drop on that total goes: the open tile that closes last (plugin_loot_tiles). Null when all are done. */
export const lootTarget = (tiles) => lootTiles(tiles).filter((t) => t.claim_status !== 'completed')
  .reduce((best, t) => (!best || Number(t.counter.target) > Number(best.counter.target) ? t : best), null);

/** The board with `counter` on every tile that counts itself. The same object when none does. */
export function withCounters(view, xp) {
  if (!xp?.tiles?.length) return view;
  const by = new Map(xp.tiles.map((t) => [t.tile_id, t]));
  const put = (t) => {
    const counter = by.get(t.id);
    if (!counter) return t;
    // A GP tile on a shared total is as far as the total, not as what was handed in on it.
    return counter.metric === 'gp'
      ? { ...t, counter, evidence_points: Number(counter.gained) / fromTenths(1) } : { ...t, counter };
  };
  return {
    ...view,
    tiles: view.tiles.map(put),
    regions: new Map([...view.regions].map(([key, r]) => [key, { ...r, tiles: r.tiles.map(put) }])),
  };
}

/** What is wrong with a player's own accounts, or null when nothing is. */
export function myAccountNote(me) {
  if (!me?.length) return 'Add your RuneScape name under My Account, or your XP does not count.';
  const bad = me.find((m) => m.problem);
  return bad ? `${bad.rsn}: ${bad.problem}` : null;
}

/** How the reading of the whole team is going (regions_xp's `team`), or null when there is nothing to say. */
export function teamReadNote(team, now = Date.now()) {
  if (team?.asking > 0) return `Reading your team’s XP… ${team.asking} of ${team.accounts} to go.`;
  const read = Date.parse(team?.read_at);
  if (!Number.isFinite(read)) return null;
  const min = Math.max(0, Math.round((now - read) / 60_000));
  return `Your team’s XP was last read ${min < 1 ? 'just now' : min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} h ago`}.`;
}
