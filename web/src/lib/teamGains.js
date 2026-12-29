// What every team of a Region Bingo gained since the start: the XP and EHB tabs
// of the standings (components/regions/TeamGains.jsx).

import { amountText } from './xpTiles.js';

const TITLES = { overall: 'XP', ehb: 'EHB' };
export const gainsTitle = (metric) => TITLES[metric] ?? metric;

/**
 * Every team by one number, the most first. Equal numbers share a place; a team
 * with nothing yet has none. `share` is of the top team.
 */
export function gainsTable(gains, metric, teams) {
  const byTeam = new Map((gains?.teams ?? []).map((t) => [t.team_id, t]));
  const rows = teams
    .map((t) => ({ ...t, gained: Math.max(0, Number(byTeam.get(t.id)?.[metric]) || 0) }))
    .sort((a, b) => b.gained - a.gained || (a.slot ?? 0) - (b.slot ?? 0));
  const top = rows[0]?.gained ?? 0;
  return rows.map((r) => ({
    ...r,
    place: r.gained > 0 ? 1 + rows.filter((o) => o.gained > r.gained).length : null,
    share: top > 0 ? r.gained / top : 0,
  }));
}

/** As on a tile, but "61.9M" from ten million up: the column is narrow. */
export const gainedText = (metric, n) => (metric !== 'ehb' && n >= 1e7
  ? `${Math.floor(n / 1e5) / 10}M` : amountText(metric, n));

/** "just now", "12 min ago", "3 h ago"; null without a time. */
export function readAgo(at, now = Date.now()) {
  const t = Date.parse(at);
  if (!Number.isFinite(t)) return null;
  const min = Math.max(0, Math.round((now - t) / 60_000));
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} h ago`;
}
