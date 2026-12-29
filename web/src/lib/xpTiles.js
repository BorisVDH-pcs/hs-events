// Region Bingo tiles that count themselves: XP in a skill, or EHB, gained by
// the whole team since it opened the region (20261229220000_region_xp_tiles.sql).
// The counting is the server's. This is the wording, and the guess at what a
// tile counts from its name.

import { WOM_METRICS } from './challenge.js';

/** What a tile can count: the skills and EHB. xp_metrics() is the same list. */
export const WOM_COUNTERS = WOM_METRICS
  .filter((m) => m.group === 'Skills' || m.value === 'ehb')
  .map((m) => ({ value: m.value, name: m.value === 'ehb' ? 'EHB' : m.name }));

const nameOf = (metric) => WOM_COUNTERS.find((m) => m.value === metric)?.name ?? metric;

/** "Cooking XP", "EHB". */
export const counterLabel = (metric) => (metric === 'ehb' ? 'EHB' : `${nameOf(metric)} XP`);

/**
 * "1.32M", "950K", "820", and "82.4" for EHB. Always rounded down: a tile at
 * 1,999,999 of 2M must not read as 2M and still be open.
 */
export function amountText(metric, n) {
  const v = Math.max(0, Number(n) || 0);
  const cut = (x, d) => String(Math.floor(x * 10 ** d + 1e-6) / 10 ** d);
  if (metric === 'ehb') return cut(v, 1);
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

/** The board with `counter` on every tile that counts itself. The same object when none does. */
export function withCounters(view, xp) {
  if (!xp?.tiles?.length) return view;
  const by = new Map(xp.tiles.map((t) => [t.tile_id, t]));
  const put = (t) => (by.has(t.id) ? { ...t, counter: by.get(t.id) } : t);
  return {
    ...view,
    tiles: view.tiles.map(put),
    regions: new Map([...view.regions].map(([key, r]) => [key, { ...r, tiles: r.tiles.map(put) }])),
  };
}

/** What to tell a player about their own accounts, or null when all is well. */
export function myAccountNote(me, now = Date.now()) {
  if (!me?.length) return { tone: 'warn', text: 'Add your RuneScape name under My Account, or your XP does not count.' };
  const bad = me.find((m) => m.problem);
  if (bad) return { tone: 'warn', text: `${bad.rsn}: ${bad.problem}` };
  if (me.some((m) => m.asking)) return { tone: 'busy', text: 'Reading your XP…' };
  const read = me.map((m) => Date.parse(m.read_at)).filter(Number.isFinite);
  if (!read.length) return null;
  const min = Math.max(0, Math.round((now - Math.min(...read)) / 60_000));
  return { tone: 'ok', text: `Your XP was last read ${min < 1 ? 'just now' : min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} h ago`}.` };
}
