import assert from 'node:assert/strict';
import { awardsView, bannersFor, groupFunEventText, marksByTile, markText } from '../src/lib/groupFun.js';
import { countLabel, linesFor } from '../src/lib/bingo.js';
import { fromServer, scoreText } from '../src/lib/history.js';

// ---- banners ----
const now = Date.parse('2026-12-24T20:00:00Z');
const row = (id, game_id, hoursAgo) => ({
  id, game_id, created_at: new Date(now - hoursAgo * 3600000).toISOString(), payload: { message: id },
});
const ids = (rows, games, gone = []) => bannersFor(rows, games, new Set(gone), now).map((b) => b.id);
assert.deepEqual(ids([row('old', 'g', 2), row('new', 'g', 1)], [{ id: 'g' }]), ['new'], 'the newest only');
assert.deepEqual(ids([row('old', 'g', 2), row('new', 'g', 1)], [{ id: 'g' }], ['new']), [],
  'putting the newest away does not bring the one before it back');
assert.deepEqual(ids([row('a', 'g', 25)], [{ id: 'g' }]), [], 'a day old is off the screen');
assert.deepEqual(ids([row('a', 'other', 1)], [{ id: 'g' }]), [], 'another game’s is not shown');
const ended = { id: 'g', endedAt: new Date(now - 3600000).toISOString() };
assert.deepEqual(ids([row('a', 'g', 2)], [ended]), [], 'written before the end, gone after it');
assert.deepEqual(ids([row('a', 'g', 0.5)], [ended]), ['a'], 'written after the end, shown');

// ---- the feed ----
assert.equal(groupFunEventText({ type: 'host_announcement', payload: { message: 'Hi' } }), '📣 Hi');
assert.match(groupFunEventText({ type: 'reminder', payload: { kind: 'end', at: '2026-12-24T21:00:00Z' } }), /the event ends at /);
assert.match(groupFunEventText({ type: 'reminder', payload: {} }), /starts soon/);
assert.equal(groupFunEventText({ type: 'tile_completed' }), null);

// ---- marks ----
const marks = marksByTile([
  { tile_id: 'a', name: 'Me', mine: true }, { tile_id: 'a', name: 'Sanchez', mine: false },
  { tile_id: 'b', name: 'Sanchez', mine: false },
]);
assert.equal(markText(marks.get('a')), 'You and Sanchez are on this');
assert.equal(markText(marks.get('b')), 'Sanchez is on this');
assert.equal(markText(marks.get('c')), null);
assert.equal(markText(marksByTile([{ tile_id: 'a', mine: true }]).get('a')), 'You are on this');
const crowd = marksByTile(['A', 'B', 'C', 'D', 'E'].map((name) => ({ tile_id: 'a', name, mine: false }))).get('a');
assert.equal(markText(crowd), 'A, B, C and 2 others are on this');

// ---- awards ----
const view = awardsView([
  { key: 'most_helped', player: 'A', team: 'Red', count: 4, mine: false },
  { key: 'most_helped', player: 'B', team: 'Blue', count: 4, mine: true },
  { key: 'first_tile', player: 'A', team: 'Red', tile: 'Whip', mine: false },
  { key: 'team_hero', player: 'A', team_id: 'r', team: 'Red', count: 1, mine: false },
]);
assert.deepEqual(view.awards.map((a) => [a.key, a.who, a.detail, a.mine]), [
  ['most_helped', 'A and B', '4 tiles each', true],
  ['first_tile', 'A', 'Whip · Red', false],
]);
assert.equal(view.heroes[0].detail, '1 tile');
assert.deepEqual(awardsView(null), { awards: [], heroes: [] });

// ---- line bonuses ----
assert.equal(countLabel({ tiles_completed: 3, tiles_total: 9, points: 6, lines: 1 }), '3/9', 'without a bonus, as before');
assert.equal(countLabel({ tiles_completed: 3, tiles_total: 9, points: 6, lines: 1 }, 3), '6 pts');
assert.equal(linesFor({ lines: 1 }), '1 full line');
assert.equal(linesFor({ lines: 2 }), '2 full lines');
assert.equal(scoreText(fromServer({ mode: 'bingo', line_bonus: 3 }), 6), '6 points');
assert.equal(scoreText(fromServer({ mode: 'bingo' }), 6), '6 tiles');

console.log('group fun self-test passed');
