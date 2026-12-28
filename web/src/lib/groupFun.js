// Announcements, "I'm on this", awards and reminders: the pure half, so
// scripts/group-fun-selftest.mjs can run it under plain Node. The rules live
// in supabase/migrations/20261225100100 to 20261225100600.

import { isPracticeId } from './practice.js';

export const ANNOUNCEMENT_MAX = 280;

// A banner is news. After a day it is still in the feed, and off the screen.
const BANNER_MS = 24 * 60 * 60 * 1000;

/**
 * The banners to show: the newest announcement of each game, unless this
 * player put it away, it is a day old, or it was written before the game
 * ended ("last hour!" is no use once it is over).
 *
 *   rows       [{ id, game_id, created_at, payload }], any order
 *   games      [{ id, endedAt? }], the games on screen
 *   dismissed  Set of ids
 */
export function bannersFor(rows, games, dismissed, now = Date.now()) {
  const out = [];
  for (const game of games ?? []) {
    const newest = (rows ?? [])
      .filter((r) => r.game_id === game.id)
      .reduce((a, b) => (!a || Date.parse(b.created_at) > Date.parse(a.created_at) ? b : a), null);
    if (!newest || dismissed.has(newest.id)) continue;
    const at = Date.parse(newest.created_at);
    if (now - at > BANNER_MS) continue;
    if (game.endedAt && at <= Date.parse(game.endedAt)) continue;
    out.push({ ...newest, gameName: game.name ?? null });
  }
  return out;
}

/** The feed's words for the event types of this group, or null. */
export function groupFunEventText(e) {
  const p = e?.payload ?? {};
  if (e?.type === 'host_announcement') return `📣 ${p.message ?? ''}`;
  if (e?.type === 'reminder') {
    const at = p.at ? new Date(p.at) : null;
    const time = at && !Number.isNaN(at.getTime())
      ? ` at ${at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ' soon';
    return `⏰ Reminder: the event ${p.kind === 'end' ? 'ends' : 'starts'}${time}.`;
  }
  return null;
}

/** tile_marks_for_me, by tile: Map tile id -> { names, mine }, names without the caller's. */
export function marksByTile(rows) {
  const out = new Map();
  for (const r of rows ?? []) {
    const m = out.get(r.tile_id) ?? { names: [], mine: false, count: 0 };
    m.count += 1;
    if (r.mine) m.mine = true; else m.names.push(r.name ?? 'Someone');
    out.set(r.tile_id, m);
  }
  return out;
}

const listed = (names) => (names.length < 2
  ? names.join('')
  : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** "You and Sanchez are on this", or null when nobody is. */
export function markText(mark) {
  if (!mark?.count) return null;
  // A dozen names is a paragraph. Three, and a number for the rest.
  const all = [...(mark.mine ? ['You'] : []), ...mark.names];
  const shown = all.length > 4 ? [...all.slice(0, 3), `${all.length - 3} others`] : all;
  return `${listed(shown)} ${all.length === 1 && !mark.mine ? 'is' : 'are'} on this`;
}

const AWARD = {
  most_helped:  { icon: '🏅', art: 'onyx', title: 'Most tiles helped', what: 'The hardest worker of the event' },
  first_tile:   { icon: '⚡', art: 'dragon_warhammer', title: 'First tile', what: 'The quickest off the mark' },
  winning_tile: { icon: '🎯', art: 'twisted_bow', title: 'The winning tile', what: 'The one that decided it' },
  last_minute:  { icon: '⏳', art: 'black_mask', title: 'Last-minute save', what: 'Finished just before time ran out' },
};

const tiles = (n) => `${n} ${n === 1 ? 'tile' : 'tiles'}`;

/**
 * game_awards, as the card draws it: the awards themselves, and then each
 * team's own hero. A shared award is one line with every name on it.
 */
export function awardsView(rows) {
  const awards = [];
  for (const key of Object.keys(AWARD)) {
    const won = (rows ?? []).filter((r) => r.key === key);
    if (!won.length) continue;
    awards.push({
      key,
      ...AWARD[key],
      who: listed(won.map((r) => r.player ?? 'Someone')),
      mine: won.some((r) => r.mine),
      shared: won.length > 1,
      detail: key === 'most_helped'
        ? `${tiles(won[0].count)}${won.length === 1 ? ` · ${won[0].team}` : ' each'}`
        : `${won[0].tile} · ${won[0].team}`,
    });
  }
  const heroes = (rows ?? []).filter((r) => r.key === 'team_hero')
    .map((r) => ({ teamId: r.team_id, team: r.team, who: r.player ?? 'Someone', mine: r.mine === true, detail: tiles(r.count) }));
  return { awards, heroes };
}

/** The order the awards show tells them in: how it began, how it ended, and the biggest one last. */
const SHOW_ORDER = ['first_tile', 'last_minute', 'winning_tile', 'most_helped'];
export const inShowOrder = (awards) => SHOW_ORDER.map((key) => awards.find((a) => a.key === key)).filter(Boolean);

/** Everybody who won something, for the names that roll by before one stays. */
export const showNames = (rows) => [...new Set((rows ?? []).map((r) => r.player ?? 'Someone'))];

const SHOW_KEY = (gameId) => `hs-events:awards-seen:${gameId}`;
const SHOW_DAYS = 7;

/**
 * Whether the awards are kept back until the show, or a press on "Show the
 * list": for a week after the end, until this browser has seen them.
 */
export function awardsHeld(gameId, endedAt, now = Date.now()) {
  const ended = Date.parse(endedAt ?? '');
  if (!Number.isFinite(ended) || now - ended > SHOW_DAYS * 86400000) return false;
  try { return localStorage.getItem(SHOW_KEY(gameId)) !== '1'; } catch { return false; }
}
export function markAwardsSeen(gameId) {
  if (isPracticeId(gameId)) return;
  try { localStorage.setItem(SHOW_KEY(gameId), '1'); } catch { /* the list shows next time */ }
}

/** What an organiser can pick for reminders, in minutes. */
export const REMIND_CHOICES = [
  { minutes: 15, label: '15 minutes' },
  { minutes: 30, label: '30 minutes' },
  { minutes: 60, label: '1 hour' },
  { minutes: 180, label: '3 hours' },
  { minutes: 1440, label: '1 day' },
];
