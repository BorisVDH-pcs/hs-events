// The celebrations' own rules: a ship sinking, an event starting, the awards
// show, "While you were away" and an achievement earned. npm run test:moments
import { tileMoment } from '../src/lib/tileMoments.js';
import assert from 'node:assert/strict';
import { enemyWrecks, fleetAfter, myWrecks, newWreck } from '../src/lib/sinkings.js';
import { NAMES, SOLO_TEAMS, lineUp, markStartSeen, startIsNews, startSeen, teamMs } from '../src/lib/eventStart.js';
import { awardsHeld, awardsView, inShowOrder, markAwardsSeen, showNames } from '../src/lib/groupFun.js';
import { AWAY_MS, longAway, readSeen, recapBetween, sinceText, snapshot, writeSeen } from '../src/lib/away.js';
import { freshOnes, historyMark, keep, readKept } from '../src/lib/achievementNews.js';
import { PRACTICE } from '../src/lib/practice.js';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k),
};

// ---- A ship goes down ----
const shots = (down, burning = []) => Array.from({ length: 100 }, (_, i) => {
  const p = i + 1;
  const hit = down.includes(p) || burning.includes(p);
  return { id: `t${p}`, position: p, claim_status: hit ? 'fired' : null, claim_result: hit ? 'hit' : null, ship_sunk: down.includes(p) };
});
assert.deepEqual(enemyWrecks(shots([])), []);
assert.deepEqual(enemyWrecks(shots([44, 45, 46], [71])).map((w) => w.cells), [[44, 45, 46]], 'one still afloat is not a wreck');
assert.deepEqual(enemyWrecks(shots([82, 92, 44, 45, 46])).map((w) => w.cells), [[44, 45, 46], [82, 92]], 'two ships, across and down');
assert.deepEqual(enemyWrecks(shots([9, 10, 21, 31])).map((w) => w.cells), [[9, 10], [21, 31]]);
assert.deepEqual(enemyWrecks(shots([10, 11])).map((w) => w.cells), [[10], [11]], 'the end of a row does not touch the next');
const [first] = enemyWrecks(shots([44, 45, 46]));
assert.equal(newWreck([], [first]), first);
assert.equal(newWreck([first.key], [first]), null);
assert.deepEqual(fleetAfter([2, 3, 3, 4, 5], enemyWrecks(shots([82, 92, 44, 45, 46])), first), {
  ships: [{ size: 5, state: 'afloat' }, { size: 4, state: 'afloat' }, { size: 3, state: 'now' }, { size: 3, state: 'afloat' }, { size: 2, state: 'gone' }],
  left: 3,
});
assert.deepEqual(fleetAfter(null, [first], first), { ships: [], left: 0 });
const cells = [{ ship_id: 'a', row: 1, col: 2 }, { ship_id: 'a', row: 1, col: 1 }, { ship_id: 'b', row: 5, col: 5 }];
const at = (...ps) => ps.map((p) => ({ tile_id: `t${p}`, result: 'hit' }));
assert.deepEqual(myWrecks(cells, at(1), shots([])), []);
assert.deepEqual(myWrecks(cells, at(2, 1), shots([])), [{ key: 'a', cells: [1, 2] }]);

// ---- An event starts ----
const now = Date.parse('2026-12-28T20:00:00Z');
const iso = (h) => new Date(now - h * 3600000).toISOString();
const running = { id: 'g', mode: 'bingo', status: 'active', started_at: iso(1) };
assert.equal(startIsNews(running, now), true);
assert.equal(startIsNews({ ...running, started_at: iso(25) }, now), false, 'missed it');
assert.equal(startIsNews({ ...running, status: 'placement' }, now), false);
assert.equal(startIsNews({ ...running, started_at: null }, now), false);
assert.equal(startIsNews({ ...running, mode: 'challenge' }, now), false, 'a challenge has no teams to bring on');
assert.equal(startIsNews(null, now), false);
assert.equal(startSeen(running), false);
markStartSeen(running);
assert.equal(startSeen(running), true);
assert.equal(startSeen({ ...running, started_at: iso(0) }), false, 'a reset game starts again');
markStartSeen({ ...running, id: `${PRACTICE}g` });
assert.equal(startSeen({ ...running, id: `${PRACTICE}g` }), false, 'a practice game leaves nothing behind');

const teams = ['a', 'b', 'c'].map((id, i) => ({ id, name: `Team ${id}`, slot: i + 1 }));
const roster = [
  ...Array.from({ length: 12 }, (_, i) => ({ team_id: 'b', profile_id: `p${i}`, role: 'member', name: `P${String(i).padStart(2, '0')}` })),
  { team_id: 'b', profile_id: 'cap', role: 'captain', name: 'Zed' }, { team_id: 'b', profile_id: 'me', role: 'member', name: 'Mine' },
  { team_id: 'a', profile_id: 'x', role: 'member', name: null },
];
const line = lineUp(teams, roster, 'b', 'me');
assert.deepEqual(line.intro.map((t) => t.id), ['a', 'c', 'b'], 'my own team last');
assert.deepEqual(line.all.map((t) => t.id), ['a', 'b', 'c']);
const own = line.intro.at(-1);
assert.deepEqual([own.players.length, own.more, own.players[0].name, own.players[1].name], [NAMES, 4, 'You', 'Zed']);
assert.equal(line.intro[0].players[0].name, 'Someone');
assert.deepEqual(line.intro[1].players, []);
const crowd = Array.from({ length: SOLO_TEAMS + 2 }, (_, i) => ({ id: `t${i}`, name: `T${i}`, slot: null }));
assert.deepEqual(lineUp(crowd, null, 't3', 'me').intro.map((t) => t.id), ['t3'], 'too many to show one by one');
assert.ok(teamMs(1) <= 1700 && teamMs(SOLO_TEAMS) * SOLO_TEAMS <= 7000);

// ---- The awards show ----
const won = (key, player, rest = {}) => ({ key, player, mine: false, team_id: 'a', team: 'Team a', count: null, tile: 'Zulrah', ...rest });
const rows = [won('most_helped', 'Bob', { count: 4 }), won('most_helped', 'Hans', { count: 4 }), won('first_tile', 'Bob'), won('team_hero', 'Bob', { count: 4 })];
const told = inShowOrder(awardsView(rows).awards);
assert.deepEqual(told.map((a) => [a.key, a.shared]), [['first_tile', false], ['most_helped', true]], 'the biggest last');
assert.deepEqual(showNames(rows), ['Bob', 'Hans']);
assert.equal(awardsHeld('g', iso(5), now), true);
assert.equal(awardsHeld('g', iso(24 * 8), now), false, 'an old event just shows its list');
assert.equal(awardsHeld('g', null, now), false);
markAwardsSeen('g');
assert.equal(awardsHeld('g', iso(5), now), false);

// ---- While you were away ----
const card = (done, tilesDone, over = {}) => ({
  game: { id: 'g', name: 'Clan Bingo', mode: 'bingo', status: 'active', line_bonus: 0 },
  tiles: ['x', 'y', 'z'].map((id) => ({ id, name: `Tile ${id}`, icon: id, claim_status: done.includes(id) ? 'completed' : 'active' })),
  standings: Object.entries(tilesDone).sort((a, b) => b[1] - a[1])
    .map(([id, n], i) => ({ team_id: id, team_name: `Team ${id}`, slot: 1, place: i + 1, tiles_completed: n, points: n })),
  ...over,
});
const before = card(['x'], { a: 5, b: 4, c: 3 });
const was = snapshot(before, now - AWAY_MS);
assert.deepEqual(was, { at: now - AWAY_MS, done: ['x'], teams: { a: [1, 5], b: [2, 4], c: [3, 3] } });
assert.equal(longAway(was, now), true);
assert.equal(longAway({ ...was, at: now - 60000 }, now), false);
assert.equal(longAway(null, now), false);
assert.equal(recapBetween(was, before, 'c'), null, 'nothing happened');
assert.equal(recapBetween(null, before, 'c'), null);
assert.equal(recapBetween(was, before, 'nobody'), null);
const news = recapBetween(was, card(['x', 'y', 'z'], { a: 6, c: 5, b: 4 }), 'c');
assert.deepEqual([news.count, news.got.map((t) => t.id), news.from, news.to, news.unit], [2, ['y', 'z'], 3, 2, 'tile']);
assert.deepEqual(news.behind, { by: 1, place: 1 });
assert.deepEqual(news.race.map((r) => [r.id, r.was, r.now, r.wasRow, r.row, r.mine]),
  [['a', 5, 6, 0, 0, false], ['c', 3, 5, 2, 1, true], ['b', 4, 4, 1, 2, false]]);
const passed = recapBetween(was, card(['x'], { a: 6, c: 4.5, b: 4 }), 'b');
assert.deepEqual([passed.count, passed.from, passed.to], [0, 2, 3], 'overtaken is news too');
assert.equal(recapBetween(was, card([], { a: 5, b: 4, c: 3 }), 'c'), null, 'a tile taken back is not');
const many = Object.fromEntries('abcdefghij'.split('').map((id, i) => [id, 20 - i]));
const wide = recapBetween(snapshot(card([], many)), card(['x'], many), 'j');
assert.deepEqual(wide.race.map((r) => r.id), ['f', 'g', 'h', 'i', 'j'], 'the teams around mine');
assert.deepEqual([wide.race[4].to, wide.race[4].row], [10, 4], 'with their real places');
assert.equal(snapshot(card([], {}, { game: { id: 'g', mode: 'territory', status: 'active' } })), null);
assert.equal(snapshot(card([], {}, { game: { id: 'g', mode: 'bingo', status: 'finished' } })), null);
const sea = {
  game: { id: 's', name: 'Ships', mode: 'battleships', status: 'active' }, teams,
  tiles: [{ id: 'x', claim_status: 'fired' }],
  scores: [{ team_id: 'a', team_name: 'A', hits: 2 }, { team_id: 'b', team_name: 'B', hits: 2 }],
};
assert.deepEqual(snapshot(sea, 1).teams, { a: [1, 2], b: [1, 2] }, 'level is level');
writeSeen('me', before);
assert.deepEqual(readSeen('me', 'g').done, ['x']);
assert.equal(readSeen('you', 'g'), null, 'each player their own');
writeSeen('me', card([], {}, { game: { id: 'g', mode: 'bingo', status: 'finished' } }));
assert.equal(readSeen('me', 'g'), null, 'forgotten when it is over');
writeSeen('me', { ...before, game: { ...before.game, id: `${PRACTICE}g` } });
assert.equal(readSeen('me', `${PRACTICE}g`), null);
store.set('hs-events:last-seen:me:g', '{"at":"nonsense"}');
assert.equal(readSeen('me', 'g'), null);
assert.equal(sinceText(now - 12 * 3600000, now), 'the last 12 hours');
assert.equal(sinceText(now - 26 * 3600000, now), 'the last day');
assert.equal(sinceText(now - 72 * 3600000, now), 'the last 3 days');

// ---- An achievement earned ----
const earned = ['first', 'win', 'tiles25', 'most', 'opener'].map((key) => ({ key }));
assert.deepEqual(freshOnes(null, earned), [], 'a new device celebrates nothing old');
assert.deepEqual(freshOnes({ keys: [] }, [earned[0]]), [earned[0]], 'but the first one ever is news');
assert.deepEqual(freshOnes({ keys: ['first', 'win'] }, earned).map((a) => a.key), ['tiles25', 'most', 'opener']);
assert.equal(freshOnes({ keys: [] }, earned).length, 3, 'never a long queue');
assert.equal(readKept('me'), null);
keep('me', historyMark([{ gameId: 'g' }]), earned.slice(0, 1));
assert.deepEqual(readKept('me'), { mark: '1:g', keys: ['first'] });
assert.notEqual(historyMark([{ gameId: 'h' }, { gameId: 'g' }]), '1:g');

// ---- a tile finished (lib/tileMoments.js) ----
{
  const t = (id, claim_status = null) => ({ id, claim_status });
  const board = [t('a', 'completed'), t('b', 'active'), t('c', 'completed'), t('d', 'completed')];
  assert.equal(tileMoment(['a', 'c', 'd'], board), null);
  assert.deepEqual(tileMoment(['a'], board), { tile: board[3], more: 1, from: 1, to: 3 });
  assert.equal(tileMoment(['a'], board, 'c').tile.id, 'c', 'the one this player has open is the one to tell');
}

console.log('moments self-test: all passed');
