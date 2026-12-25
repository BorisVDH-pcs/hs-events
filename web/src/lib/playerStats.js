/**
 * Player stats: the rules for reading player_stats() (20261225150000).
 *
 * Pure, like history.js, so scripts/player-stats-selftest.mjs can assert it
 * without Vite. The achievements are worked out here from the player's own
 * events and awards: none is stored, so changing one is a change to the list
 * below, and it counts for every event already played.
 */
import { WOM_METRICS } from './challenge.js';
import { endedTime, scoreText } from './history.js';

export function fromServer(r) {
  return {
    players: (Array.isArray(r?.players) ? r.players : []).map((p) => ({
      id: p?.id,
      name: p?.name ?? 'Someone',
      events: Number(p?.events ?? 0),
      wins: Number(p?.wins ?? 0),
      podiums: Number(p?.podiums ?? 0),
      tiles: Number(p?.tiles ?? 0),
    })),
    player: r?.player ? {
      id: r.player.id,
      name: r.player.name ?? 'Someone',
      awards: r.player.awards ?? {},
      events: (Array.isArray(r.player.events) ? r.player.events : []).map((e) => ({
        gameId: e?.game_id,
        gameName: e?.name ?? 'Untitled event',
        mode: e?.mode,
        startsAt: e?.starts_at ?? null,
        endedAt: e?.ended_at ?? null,
        createdAt: e?.created_at ?? null,
        team: e?.team ?? null,
        place: e?.place ?? null,
        of: Number(e?.of ?? 0),
        won: e?.won === true,
        podium: e?.podium === true,
        scored: e?.scored === true,
        tiles: Number(e?.tiles ?? 0),
        metric: e?.metric ?? null,
        metrics: Array.isArray(e?.metrics) && e.metrics.length > 0 ? e.metrics : null,
        figure: e?.figure == null ? null : Number(e.figure),
        declaredLabel: e?.declared_label ?? null,
        unit: e?.unit ?? null,
      })),
    } : null,
  };
}

export function totals(player) {
  const events = player?.events ?? [];
  const starts = events.map((e) => Date.parse(e.startsAt ?? e.endedAt ?? e.createdAt)).filter(Number.isFinite);
  return {
    events: events.length,
    wins: events.filter((e) => e.won).length,
    podiums: events.filter((e) => e.podium).length,
    tiles: events.reduce((n, e) => n + e.tiles, 0),
    kinds: new Set(events.map((e) => e.mode)).size,
    since: starts.length ? new Date(Math.min(...starts)) : null,
  };
}

/** `count` reads the totals (t) and the awards (a); earned at `need`. */
const ACHIEVEMENTS = [
  { key: 'first', icon: 'ghommals_lucky_penny', name: 'First steps', what: 'Play in an event', need: 1, count: (t) => t.events },
  { key: 'win', icon: 'infernal_cape', name: 'Champion', what: 'Win an event', need: 1, count: (t) => t.wins },
  { key: 'tiles25', icon: 'dragon_pickaxe', name: 'Tile hunter', what: 'Help finish 25 tiles', need: 25, count: (t) => t.tiles },
  { key: 'most', icon: 'onyx', name: 'Most valuable', what: 'Help the most tiles in an event', need: 1, count: (t, a) => a.most_helped },
  { key: 'opener', icon: 'dragon_warhammer', name: 'Quick start', what: 'Finish the first tile of an event', need: 1, count: (t, a) => a.first_tile },
  { key: 'closer', icon: 'twisted_bow', name: 'The closer', what: 'Finish the tile that wins it', need: 1, count: (t, a) => a.winning_tile },
  { key: 'events10', icon: 'collection_log', name: 'Regular', what: 'Play in 10 events', need: 10, count: (t) => t.events },
  { key: 'wins3', icon: 'godsword_blade', name: 'Hat-trick', what: 'Win 3 events', need: 3, count: (t) => t.wins },
  { key: 'kinds4', icon: 'antique_lamp', name: 'All-rounder', what: 'Play 4 kinds of game', need: 4, count: (t) => t.kinds },
  { key: 'podium5', icon: 'osmumtens_fang', name: 'Podium regular', what: 'Finish in the top three 5 times', need: 5, count: (t) => t.podiums },
  { key: 'tiles100', icon: 'justiciar_faceguard', name: 'Tile legend', what: 'Help finish 100 tiles', need: 100, count: (t) => t.tiles },
  { key: 'last', icon: 'black_mask', name: 'Last-minute save', what: 'Finish the last tile just before time runs out', need: 1, count: (t, a) => a.last_minute },
];

/** The earned ones, and the rest with the nearest to done first. */
export function achievements(player) {
  const t = totals(player);
  const all = ACHIEVEMENTS.map(({ count, ...a }) => ({
    ...a, have: Math.min(a.need, Number(count(t, player?.awards ?? {}) ?? 0)),
  }));
  return {
    all: all.length,
    earned: all.filter((a) => a.have >= a.need),
    left: all.filter((a) => a.have < a.need).sort((a, b) => b.have / b.need - a.have / a.need),
  };
}

/** What a challenge figure counts: "412 kills", "1.2M xp", "85m loot". */
function figureWord(event) {
  if (event.declaredLabel) return event.declaredLabel;
  const groups = new Set((event.metrics ?? [event.metric])
    .map((m) => WOM_METRICS.find((w) => w.value === m)?.group));
  const group = groups.size === 1 ? [...groups][0] : null;
  return { Skills: 'xp', Bosses: 'kills', Raids: 'raids', Clues: 'clues' }[group] ?? 'gained';
}

/** The line under an event: the team, and what this player did in it. */
export function didText(event) {
  if (event.mode === 'challenge') {
    return [event.team, event.figure == null ? null : `${scoreText(event, event.figure)} ${figureWord(event)}`].filter(Boolean).join(' · ');
  }
  return [event.team, `${event.tiles} ${event.tiles === 1 ? 'tile' : 'tiles'} helped`].filter(Boolean).join(' · ');
}

/** Played and won per kind of game, most played first. */
export function byMode(player) {
  const kinds = new Map();
  for (const e of player?.events ?? []) {
    const k = kinds.get(e.mode) ?? { mode: e.mode, played: 0, won: 0 };
    k.played += 1;
    if (e.won) k.won += 1;
    kinds.set(e.mode, k);
  }
  return [...kinds.values()].sort((a, b) => b.played - a.played || b.won - a.won);
}

export const RANKINGS = [
  { key: 'tiles', label: 'Tiles helped' },
  { key: 'wins', label: 'Wins' },
  { key: 'events', label: 'Events' },
];

/** The Hall of fame by one of RANKINGS. The same number is the same rank. */
export function ranked(players, by) {
  const list = [...(players ?? [])].sort((a, b) => b[by] - a[by]
    || b.wins - a.wins || b.tiles - a.tiles || b.events - a.events || a.name.localeCompare(b.name));
  return list.map((p) => ({ ...p, rank: list.findIndex((q) => q[by] === p[by]) + 1 }));
}

/** The first `n`, and this player's own row when it is further down. */
export function topWithMe(rows, meId, n = 5) {
  const top = rows.slice(0, n);
  const me = rows.find((p) => p.id === meId);
  return me && !top.includes(me) ? [...top, me] : top;
}

export const newestFirst = (events) => [...(events ?? [])].sort((a, b) => endedTime(b) - endedTime(a));
