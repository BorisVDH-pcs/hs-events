import { playerStatsFixture } from './stub-supabase.js';

/** Made-up players, in the shape player_stats() answers. The signed-in one is second. */
export function seedPlayers(me) {
  const names = ['Iron Ursa', me.user_metadata.display_name, 'Mossy Mage', 'Lobster Pot', 'Yew Turn',
    'A Rather Long Name', 'Newcomer'];
  const day = (n) => new Date(Date.now() - n * 86400000).toISOString();
  const event = (id, name, mode, ago, over) => ({
    game_id: id, name, mode, starts_at: day(ago + 9), ended_at: day(ago), created_at: day(ago + 12),
    team: null, place: 1, of: 5, won: false, podium: false, scored: true, tiles: 0,
    metric: null, metrics: null, figure: null, unit: null, ...over,
  });
  const EVENTS = [
    event('e1', 'BOTW — Zulrah', 'challenge', 5, { won: true, podium: true, of: 18, metric: 'zulrah', figure: 412 }),
    event('e2', 'HS Leagues', 'regions', 19, { team: 'Ardy Knights', place: 2, of: 4, podium: true, tiles: 11 }),
    event('e3', 'Clan Bingo — Autumn', 'bingo', 60, { team: 'Lumby Lads', won: true, podium: true, tiles: 14 }),
    event('e4', 'SOTW — Mining', 'challenge', 74, { place: 4, of: 22, metric: 'mining', figure: 1200000 }),
    event('e5', 'Battleships II', 'battleships', 95, { team: 'The Fleet', won: true, podium: true, of: 2, tiles: 22 }),
    event('e6', 'A challenge nobody could score in', 'challenge', 120, { place: 9, of: 12, scored: false, metric: 'ehb', figure: 0 }),
  ];
  const players = names.map((name, i) => {
    const events = EVENTS.slice(0, Math.max(0, 6 - i + (i === 0 ? 0 : 1))).slice(0, 7 - i);
    return {
      id: i === 1 ? me.id : `player-${i}`, name, events: events.length,
      wins: events.filter((e) => e.won).length, podiums: events.filter((e) => e.podium).length,
      tiles: events.reduce((n, e) => n + e.tiles, 0) + (i === 0 ? 40 : 0),
    };
  });
  playerStatsFixture.read = (id) => {
    const p = players.find((x) => x.id === id);
    const events = EVENTS.slice(0, p?.events ?? 0);
    return {
      players,
      player: p ? { id, name: p.name, events, awards: events.length > 3 ? { most_helped: 2, first_tile: 1, winning_tile: 1 } : {} } : null,
    };
  };
}
