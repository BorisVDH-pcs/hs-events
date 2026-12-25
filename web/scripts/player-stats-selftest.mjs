import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import {
  achievements, byMode, didText, fromServer, ranked, topWithMe, totals,
} from '../src/lib/playerStats.js';

const ev = (over) => ({ mode: 'bingo', name: 'E', team: 'Red', place: 1, of: 3, tiles: 0, ended_at: '2026-12-01T10:00Z', ...over });
const { player, players } = fromServer({
  players: [
    { id: 'a', name: 'Ann', events: 2, wins: 1, tiles: 9 }, { id: 'b', name: 'Bob', events: 5, wins: 0, tiles: 9 },
    { id: 'c', name: 'Cat', events: 1, wins: 1, tiles: 2 }, { id: 'd', name: 'Dan', events: 1, wins: 0, tiles: 0 },
  ],
  player: {
    id: 'a', name: 'Ann', awards: { first_tile: 2 },
    events: [
      ev({ won: true, podium: true, tiles: 20, starts_at: '2026-11-20T10:00Z' }),
      ev({ mode: 'challenge', team: null, place: 2, podium: true, metric: 'zulrah', figure: 412 }),
      ev({ mode: 'challenge', team: 'Blue', place: 4, metric: 'mining', figure: 1200000 }),
      ev({ mode: 'snakes', place: 3, tiles: 1 }),
    ],
  },
});

const t = totals(player);
assert.deepEqual([t.events, t.wins, t.podiums, t.tiles, t.kinds], [4, 1, 2, 21, 3]);
assert.equal(t.since.toISOString(), '2026-11-20T10:00:00.000Z', 'since the first event began');

const a = achievements(player);
assert.deepEqual(a.earned.map((x) => x.key), ['first', 'win', 'opener']);
assert.equal(a.left[0].key, 'tiles25', 'the nearest to done is first: 21 of 25');
assert.equal(a.earned.length + a.left.length, a.all);
for (const x of [...a.earned, ...a.left]) {
  assert.ok(existsSync(new URL(`../public/icons/${x.icon}.png`, import.meta.url)), `no picture ${x.icon}`);
}
assert.equal(achievements(null).earned.length, 0, 'nobody, no achievements');

assert.equal(didText(player.events[0]), 'Red · 20 tiles helped');
assert.equal(didText(player.events[1]), '412 kills');
assert.equal(didText(player.events[2]), 'Blue · 1.2M xp');
assert.equal(didText({ mode: 'challenge', team: null, figure: 125, unit: 'gp', declaredLabel: 'Loot', metric: null }), '12.5m Loot');
assert.equal(didText({ mode: 'challenge', team: null, figure: 9, metrics: ['zulrah', 'mining'] }), '9 gained', 'two kinds of thing');
assert.equal(didText(player.events[3]), 'Red · 1 tile helped');

assert.deepEqual(byMode(player).map((k) => [k.mode, k.played, k.won]),
  [['challenge', 2, 0], ['bingo', 1, 1], ['snakes', 1, 0]]);

const tiles = ranked(players, 'tiles');
assert.deepEqual(tiles.map((p) => [p.id, p.rank]), [['a', 1], ['b', 1], ['c', 3], ['d', 4]], 'level is the same rank');
assert.deepEqual(ranked(players, 'events').map((p) => p.id), ['b', 'a', 'c', 'd']);
assert.deepEqual(topWithMe(tiles, 'd', 2).map((p) => p.id), ['a', 'b', 'd'], 'mine joins the top when it is below it');
assert.deepEqual(topWithMe(tiles, 'a', 2).map((p) => p.id), ['a', 'b']);

assert.deepEqual(fromServer(null), { players: [], player: null }, 'signed out, or an older database');
console.log('player stats self-test passed');
