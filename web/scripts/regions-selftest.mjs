import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  LAST_SQUARE, PER_REGION, REGIONS, boardProblems, builderRegions, fromServer, needFor,
  LAST_ROW, lineNote, nextSquareIn, nextStep, payingRegion, pickConfirm, pickRefusal, progress,
  regionAt, regionStatus, regionsEventText, resultText, squaresOf, teamsWithoutCaptain, tilesIn,
} from '../src/lib/regions.js';

import { boardMark, isFull, momentsBetween } from '../src/lib/regionMoments.js';
import { openedBy, replayFrames } from '../src/lib/regionReplay.js';
import { EAST, LABEL_AT, WEST, WESTERN, WHOLE, WORLD, mainBox, pathBox } from '../src/lib/regionWorld.js';

const migrations = new URL('../../supabase/migrations/', import.meta.url);

// ---- The board: the same cut as the server's ----

// territory_regions' sort order is the order the squares are handed out in
// (regions_region_at). Read it from the migration that made the table, so a
// region added or moved on one side and not the other fails here.
const sql = readFileSync(new URL('20261013120100_territory_mode.sql', migrations), 'utf8');
const block = sql.slice(sql.indexOf('insert into territory_regions'), sql.indexOf('insert into territory_places'));
const serverOrder = [...block.matchAll(/\('([a-z]+)', '([^']+)', \d+, (\d+)\)/g)]
  .sort((a, b) => Number(a[3]) - Number(b[3]))
  .map((m) => [m[1], m[2]]);
assert.deepEqual(REGIONS.map((r) => [r.key, r.name]), serverOrder, 'regions in the server\'s sort order, same names');

assert.equal(PER_REGION, 100);
assert.equal(LAST_SQUARE, 1100);
assert.equal(LAST_ROW, 110);
assert.equal(regionAt(1), 'misthalin');
assert.equal(regionAt(100), 'misthalin');
assert.equal(regionAt(101), 'asgarnia');
assert.equal(regionAt(1001), 'varlamore');
assert.equal(regionAt(1100), 'varlamore');
assert.equal(regionAt(1101), null, 'past Varlamore is no region');
assert.equal(regionAt(0), null);
assert.equal(regionAt(2.5), null);
const all = REGIONS.flatMap((r) => squaresOf(r.key));
assert.deepEqual(all, Array.from({ length: 1100 }, (_, i) => i + 1), 'the regions cut squares 1-1100 exactly once');
for (const r of REGIONS) for (const p of squaresOf(r.key)) assert.equal(regionAt(p), r.key);
assert.deepEqual(squaresOf('nowhere'), []);

// The server's own formula, kept in step.
const mode = readFileSync(new URL('20261116120100_regions_mode.sql', migrations), 'utf8');
const grow = readFileSync(new URL('20261116150000_regions_room_to_grow.sql', migrations), 'utf8');
assert.ok(grow.includes('p_position between 1 and 1100 and r.sort = (p_position - 1) / 100 + 1'),
  'server cuts regions into blocks of a hundred, as regionAt does');
assert.ok(grow.includes("when v_game.mode = 'regions' then 110"), 'server lets a region game run to row 110');

// Adding a task: after the region's last, then into a gap once it is full.
assert.equal(nextSquareIn([], 'asgarnia'), 101);
assert.equal(nextSquareIn([{ position: 101 }, { position: 103 }], 'asgarnia'), 104, 'after the last, not into the gap');
assert.equal(nextSquareIn([{ position: 200 }], 'asgarnia'), 101, 'last square taken: first gap');
const fullAsgarnia = squaresOf('asgarnia').map((position) => ({ position }));
assert.equal(nextSquareIn(fullAsgarnia, 'asgarnia'), null, 'a full region has no room');
assert.equal(nextSquareIn(fullAsgarnia, 'kandarin'), 201);
assert.equal(nextSquareIn([], 'nowhere'), null);
assert.deepEqual(tilesIn([{ position: 205 }, { position: 7 }, { position: 201 }], 'kandarin').map((t) => t.position), [201, 205]);
assert.ok(mode.includes('r.sort = (p_position - 1) / 9 + 1'), 'server cuts nine squares per region');
assert.ok(mode.includes('* g.region_threshold + 99) / 100'), 'server rounds x% up the same way');

// ---- The map: every region drawn, with its islands (tools/region_map.py) ----
const areas = JSON.parse(readFileSync(new URL('../public/regions/areas.json', import.meta.url), 'utf8'));
assert.deepEqual(Object.keys(areas.regions), REGIONS.map((r) => r.key), 'an outline for every region');
const rings = Object.fromEntries(Object.entries(areas.regions).map(([key, d]) => [key, d.split('Z').filter(Boolean)
  .map((ring) => ring.slice(1).split('L').map((p) => p.split(' ').map(Number)))]));
const inside = ([x, y], ring) => ring.reduce((odd, [x1, y1], i) => {
  const [x0, y0] = ring[(i || ring.length) - 1];
  return (y1 > y) !== (y0 > y) && x < ((x0 - x1) * (y - y1)) / (y0 - y1) + x1 ? !odd : odd;
}, false);
const drawnAs = (p) => Object.keys(rings).filter((key) => rings[key].some((ring) => inside(p, ring)));
for (const [name, x, y, key] of [
  ['Fossil Island', 3730, 3807, 'misthalin'], ['Isle of Souls', 2210, 2900, 'misthalin'],
  ['Void Knights\u2019 Outpost', 2656, 2656, 'asgarnia'], ['Entrana', 2840, 3358, 'asgarnia'],
  ['Lone oak island, off Rimmington', 2924, 3219, 'asgarnia'],
  ['Ape Atoll', 2750, 2750, 'kandarin'], ['Crash Island', 2914, 2720, 'kandarin'],
  ['Crandor', 2836, 3271, 'karamja'], ['Miscellania', 2560, 3870, 'fremennik'],
  ['Ungael', 2272, 4064, 'fremennik'], ['Mos Le\u2019Harmless', 3735, 2999, 'morytania'],
  ['Harmony Island', 3805, 2844, 'morytania'], ['Ferox Enclave', 3137, 3623, 'wilderness'],
  ['The Stranglewood', 1162, 3379, 'varlamore'], ['Lletya', 2340, 3170, 'tirannwn'],
  ['Hosidius', 1762, 3598, 'kourend'], ['Nardah', 3428, 2918, 'desert'],
  ['Lithkren (two regions)', 3566, 4003, null], ['The sea off the Feldip Hills', 2420, 2850, null],
]) assert.deepEqual(drawnAs([x - 1016, 4160 - y]), key ? [key] : [], `${name} is drawn as ${key}`);
const within = (b, box) => b.x >= box.x && b.y >= box.y && b.x + b.w <= box.x + box.w && b.y + b.h <= box.y + box.h;
for (const { key } of REGIONS) {
  const all = pathBox(areas.regions[key]);
  assert.ok(within(all, WHOLE), `${key} is on the wide map`);
  assert.ok(within(all, WESTERN.has(key) ? WEST : EAST), `${key} is whole on its part of a phone's map`);
  assert.deepEqual(drawnAs(LABEL_AT[key]), [key], `${key}'s name sits on its own land`);
  assert.ok(within(mainBox(areas.regions[key]), all));
}
assert.ok(within(WHOLE, { x: 0, y: 0, w: WORLD.width, h: WORLD.height }));
assert.equal(mainBox('M0 0L9 0L9 9ZM20 0L60 0L60 40L20 40Z').x, 20, 'the largest piece, not the first');

// ---- x% rounds up ----
assert.equal(needFor(15, 50), 8, '50% of 15 is 8');
assert.equal(needFor(10, 50), 5);
assert.equal(needFor(10, 33), 4, '3.3 rounds up to 4');
assert.equal(needFor(8, 33), 3);
assert.equal(needFor(7, 100), 7);
assert.equal(needFor(1, 1), 1);
assert.equal(needFor(0, 50), 0);

// ---- The board from the server ----
const server = {
  tiles: [
    { id: 't1', position: 1, name: 'Kill a goblin', claim_status: 'completed' },
    { id: 't2', position: 2, name: 'Smith a bar' },
    { id: 't3', position: 3, name: 'Catch a shrimp' },
    { id: 't201', position: 201, name: 'Seers agility' },
  ],
  regions: {
    threshold: 50,
    team_id: 'red',
    is_captain: false,
    needs_start: false,
    picks: 1,
    regions: [
      { key: 'misthalin', opened: true, complete: true, funds: false, points: 5, need: 5, total: 10, tiles: 3 },
      { key: 'asgarnia', opened: false },
      { key: 'kandarin', opened: true, complete: false, funds: false, points: 0, need: 1, total: 1, tiles: 1, funded_by: null },
      ...REGIONS.slice(3).map((r) => ({ key: r.key, opened: false })),
    ],
    worth: { 1: 2, 2: 3, 3: 5, 201: 1 },
  },
};
const view = fromServer(server);
assert.equal(view.regions.size, 11);
assert.equal(view.picks, 1);
assert.equal(view.threshold, 50);
assert.equal(view.isCaptain, false);
const misthalin = view.regions.get('misthalin');
assert.deepEqual(misthalin.tiles.map((t) => [t.position, t.worth]), [[1, 2], [2, 3], [3, 5]]);
assert.equal(misthalin.total, 10);
assert.equal(regionStatus(misthalin), 'complete');
assert.equal(regionStatus(view.regions.get('asgarnia')), 'locked');
assert.equal(regionStatus(view.regions.get('kandarin')), 'open');
assert.equal(regionStatus({ opened: true, complete: true, funds: true }), 'spent');
assert.equal(regionStatus({ opened: true, complete: false, funds: true }), 'spent', 'a spent region stays spent after a revoke');
assert.equal(view.regions.get('asgarnia').total, null, 'a locked region has no totals');
assert.equal(progress(misthalin), 1);
assert.equal(progress(view.regions.get('kandarin')), 0);
assert.equal(progress({ opened: true, points: 9, need: 5 }), 1, 'progress is capped');
assert.equal(lineNote({ points: 3, need: 5, total: 9 }), 'New region at 5 pts · 2 to go');
assert.equal(lineNote({ points: 5, need: 5, total: 9 }), 'New region at 5 pts ✓');
assert.equal(lineNote({ opened: false }), null, 'no line without totals');

// The region open to every team from the start: points, but no line and no pick.
const free = fromServer({
  tiles: [{ id: 'k', position: 701, claim_status: 'completed' }],
  regions: {
    threshold: 50, passive: 'karamja', needs_start: true, is_captain: true, picks: 0, worth: { 701: 4 },
    regions: [{ key: 'karamja', opened: true, complete: false, funds: false, points: 4, need: null, total: 5 }],
  },
});
assert.equal(regionStatus(free.regions.get('karamja')), 'open');
assert.match(lineNote(free.regions.get('karamja')), /no new region/);
assert.ok(!free.regions.get('misthalin').passive);
assert.match(nextStep(free, { status: 'active' }, 'red'), /Pick your team’s first region on the map. Karamja is already open/);
assert.equal(pickRefusal({ game: { status: 'active' }, view: free, regionKey: 'desert', myTeamId: 'red' }), null, 'the first pick is still there');
{
  const before = fromServer({
    tiles: [{ id: 'k', position: 701 }],
    regions: { passive: 'karamja', regions: [{ key: 'karamja', opened: true, points: 0, need: null, total: 5 }] },
  });
  assert.equal(momentsBetween(boardMark(before), free)[0].line, false, 'its points earn no region');
}
assert.equal(builderRegions([{ position: 701 }], new Map(), 50, 'karamja').find((r) => r.key === 'karamja').need, null);
assert.match(regionsEventText({ type: 'game_started', payload: { mode: 'regions', passive_name: 'Karamja' } }, ''), /Karamja is open to every team/);
assert.equal(payingRegion(view)?.key, 'misthalin');

// An empty board (a visitor, or before the state arrives) still has 11 locked regions.
const empty = fromServer({});
assert.equal(empty.regions.size, 11);
assert.ok([...empty.regions.values()].every((r) => regionStatus(r) === 'locked'));

// ---- Picking ----
const active = { status: 'active', ends_at: null };
assert.equal(pickRefusal({ game: active, view, regionKey: 'asgarnia', myTeamId: 'red' }), null, 'a pick to spend');
assert.equal(pickRefusal({ game: active, view, regionKey: 'misthalin', myTeamId: 'red' }), null, 'an opened region is not a pick');
assert.match(pickRefusal({ game: active, view, regionKey: 'asgarnia', myTeamId: null }), /Only players/);
assert.match(pickRefusal({ game: { status: 'setup' }, view, regionKey: 'asgarnia', myTeamId: 'red' }), /while the game runs/);
assert.match(pickRefusal({
  game: { status: 'active', ends_at: '2026-01-01T00:00:00Z' }, view, regionKey: 'asgarnia', myTeamId: 'red',
  now: Date.parse('2026-01-02T00:00:00Z'),
}), /Time is up/);
assert.match(pickRefusal({ game: active, view: { ...view, picks: 0 }, regionKey: 'asgarnia', myTeamId: 'red' }),
  /reach 50% of a region/);
const starting = { ...view, needsStart: true, picks: 0, isCaptain: false };
assert.match(pickRefusal({ game: active, view: starting, regionKey: 'asgarnia', myTeamId: 'red' }), /captain picks/);
assert.equal(pickRefusal({ game: active, view: { ...starting, isCaptain: true }, regionKey: 'asgarnia', myTeamId: 'red' }), null);

const first = pickConfirm({ ...starting, isCaptain: true }, 'morytania');
assert.equal(first.title, 'Start in Morytania?');
assert.match(first.body, /cannot be undone/);
const later = pickConfirm(view, 'asgarnia');
assert.equal(later.title, 'Open Asgarnia?');
assert.match(later.body, /spends the pick Misthalin earned/);
assert.equal(later.confirmLabel, 'Open Asgarnia');

assert.match(nextStep({ ...starting, isCaptain: true }, active, 'red'), /Pick your team/);
assert.match(nextStep(starting, active, 'red'), /Waiting for your captain/);
assert.match(nextStep(view, active, 'red'), /a pick — choose/);
assert.match(nextStep({ ...view, picks: 2 }, active, 'red'), /2 picks/);
assert.match(nextStep({ ...view, picks: 0 }, active, 'red'), /Reach 50%/);
assert.equal(nextStep(view, { status: 'finished' }, 'red'), null);
assert.equal(nextStep(view, active, null), null);

// ---- Words ----
const teams = [{ id: 'red', name: 'Red' }, { id: 'blue', name: 'Blue' }];
assert.equal(resultText({ status: 'active' }, teams), null);
assert.equal(resultText({ status: 'finished', winner_team_id: 'red', ended_reason: 'time_up' }, teams,
  [{ team_id: 'red', points: 10 }]), "Time's up — Red wins with 10 points!");
assert.equal(resultText({ status: 'finished', winner_team_id: 'blue', ended_reason: 'admin' }, teams,
  [{ team_id: 'blue', points: 1 }]), 'The game is over — Blue wins with 1 point.');
assert.match(resultText({ status: 'finished', winner_team_id: null, ended_reason: 'admin' }, teams), /nobody wins/);

const ev = (type, payload, teamId = 'red') => ({ type, team_id: teamId, payload: { mode: 'regions', ...payload } });
assert.equal(regionsEventText(ev('region_opened', { region: 'misthalin', region_name: 'Misthalin', first: true }), 'Red'),
  'Red starts in Misthalin.');
assert.equal(regionsEventText(ev('region_opened', { region: 'kandarin', first: false }), 'Red'), 'Red opened Kandarin.');
// Another team's line: the server leaves the region out, and the words follow.
assert.equal(regionsEventText(ev('region_opened', { first: true }), 'Red'), 'Red picked a first region.');
assert.equal(regionsEventText(ev('region_opened', { first: false }), 'Red'), 'Red opened a new region.');
assert.equal(regionsEventText(ev('region_completed', { threshold: 50, can_pick: true }), 'Red'),
  'Red reached 50% of a region and can pick a new one.');
assert.equal(regionsEventText(ev('region_completed', { threshold: 50, can_pick: false }), 'Red'), 'Red reached 50% of a region.');
assert.equal(regionsEventText(ev('tile_completed', { worth: 5, points: 10 }), 'Red'), 'Red completed a tile (+5) — 10 points.');
assert.equal(regionsEventText(ev('region_completed', { region_name: 'Misthalin', threshold: 50, can_pick: true }), 'Red'),
  'Red reached 50% of Misthalin and can pick a new region.');
assert.equal(regionsEventText(ev('region_completed', { region_name: 'Misthalin', threshold: 50, can_pick: false }), 'Red'),
  'Red reached 50% of Misthalin.');
const done = ev('tile_completed', { tile_id: 't3', region_name: 'Misthalin', worth: 5, points: 10 });
assert.equal(regionsEventText(done, 'Red'), 'Red completed a tile in Misthalin (+5) — 10 points.', 'no tile name by default');
assert.equal(regionsEventText(done, 'Red', (id) => (id === 't3' ? 'Catch a shrimp' : null)),
  'Red completed “Catch a shrimp” in Misthalin (+5) — 10 points.');
assert.equal(regionsEventText(ev('game_ended', { reason: 'time_up', points: 10 }), 'Red'),
  "Time's up! Red wins with 10 points.");
assert.equal(regionsEventText(ev('game_ended', { reason: 'admin', points: 0 }, null), 'Nobody'),
  'The organiser ended the game. Nobody scored, so nobody wins.');
assert.equal(regionsEventText({ type: 'tile_completed', payload: { mode: 'bingo' } }, 'Red'), null, 'other modes fall through');
assert.equal(regionsEventText(ev('evidence_submitted', {}), 'Red'), null, 'shared lines fall through');

// ---- The organiser's side ----
const adminTiles = [
  { position: 1, name: 'a' }, { position: 2, name: 'b' }, { position: 101, name: 'c' }, { position: 1101, name: 'x' },
];
const rows = builderRegions(adminTiles, new Map([[1, 2], [2, 3], [101, 4]]), 50);
assert.equal(rows.length, 11);
assert.equal(rows[0].count, 2);
assert.equal(rows[0].total, 5);
assert.equal(rows[0].need, 3);
assert.equal(rows[1].total, 4);
assert.equal(rows[2].count, 0);
assert.equal(rows[0].squares.length, 100);
const problems = boardProblems(adminTiles);
assert.equal(problems.length, 2);
assert.match(problems[0], /past Varlamore/);
assert.match(problems[1], /Still empty: Kandarin, Fremennik Provinces,.*Varlamore\./);
assert.deepEqual(boardProblems(REGIONS.map((r) => ({ position: squaresOf(r.key)[0] }))), []);

assert.deepEqual(
  teamsWithoutCaptain(teams, [{ team_id: 'red', role: 'captain' }, { team_id: 'blue', role: 'member' }]).map((t) => t.id),
  ['blue'],
);

// ---- The celebrations: what changed between two boards ----
const boardOf = (opened, done, funds = []) => {
  const all = [{ id: 'a', position: 1, worth: 3 }, { id: 'b', position: 2, worth: 2 }, { id: 'c', position: 101, worth: 4 }];
  const inRegion = (key) => all.filter((t) => regionAt(t.position) === key);
  return fromServer({
    tiles: all.filter((t) => opened.includes(regionAt(t.position)))
      .map((t) => ({ ...t, claim_status: done.includes(t.id) ? 'completed' : null })),
    regions: {
      regions: REGIONS.map((r) => {
        if (!opened.includes(r.key)) return { key: r.key, opened: false };
        const points = inRegion(r.key).filter((t) => done.includes(t.id)).reduce((n, t) => n + t.worth, 0);
        const total = inRegion(r.key).reduce((n, t) => n + t.worth, 0);
        const need = needFor(total, 50);
        return {
          key: r.key, opened: true, opened_at: `2026-12-26T1${opened.indexOf(r.key)}:00:00Z`,
          points, total, need, complete: points >= need, funds: funds.includes(r.key),
        };
      }),
    },
  });
};
const between = (a, b) => momentsBetween(boardMark(a), b);
assert.deepEqual(momentsBetween(null, boardOf(['misthalin'], ['a'])), [], 'the first board celebrates nothing');
assert.deepEqual(between(boardOf(['misthalin'], ['a']), boardOf(['misthalin'], ['a'])), []);
assert.deepEqual(between(boardOf(['misthalin'], ['a']), boardOf(['misthalin'], [])), [], 'nor does a revoke');
const [small] = between(boardOf(['misthalin'], []), boardOf(['misthalin'], ['b']));
assert.deepEqual([small.kind, small.tile.id, small.from, small.to, small.line], ['task', 'b', 0, 2, false]);
const [over] = between(boardOf(['misthalin'], ['b']), boardOf(['misthalin'], ['a', 'b']));
assert.deepEqual([over.tile.id, over.from, over.to, over.line], ['a', 2, 5, true], 'past the line earns a region');
assert.equal(between(boardOf(['misthalin'], ['b']), boardOf(['misthalin'], ['a', 'b'], ['misthalin']))[0].line, false,
  'not a second time after a revoke');
const every = REGIONS.map((r) => r.key);
assert.equal(between(boardOf(every, ['b']), boardOf(every, ['a', 'b']))[0].line, false, 'nor with every region open');
const news = between(boardOf(['misthalin'], ['b']), boardOf(['misthalin', 'asgarnia', 'kandarin'], ['a', 'b', 'c']));
assert.deepEqual(news.map((m) => m.kind), ['task', 'crown', 'open'], 'after a while away: one of each');
assert.equal(news[2].region.key, 'kandarin', 'the newest region');

const kinds = (a, b) => between(a, b).map((m) => m.kind);
assert.deepEqual(kinds(boardOf(['misthalin'], []), boardOf(['misthalin'], ['a'])), ['task'], 'over the line is not a crown');
assert.deepEqual(kinds(boardOf(['misthalin'], ['a']), boardOf(['misthalin'], ['a', 'b'])), ['task', 'crown'], 'the last task is');
assert.deepEqual(kinds(boardOf(['misthalin', 'asgarnia'], ['a', 'b']), boardOf(['misthalin', 'asgarnia'], ['a', 'b', 'c']))
  .filter((k) => k === 'crown').length, 1, 'one crown for the region just done, not again for an old one');
assert.equal(isFull({ opened: true, points: 0, total: 0 }), false, 'a region without tasks has nothing to crown');
assert.equal(isFull({ opened: false, points: 0, total: null }), false);

// ---- The replay ----
assert.deepEqual(replayFrames([]), []);
const rowsOf = [
  { at: '2026-12-01T10:00:00Z', team_id: 'red', region: 'misthalin', worth: null },
  { at: '2026-12-01T11:00:00Z', team_id: 'red', region: 'misthalin', worth: 5 },
  { at: '2026-12-02T12:00:00Z', team_id: 'blue', region: 'karamja', worth: null },
  { at: '2026-12-03T13:00:00Z', team_id: 'red', region: 'misthalin', worth: 2 },
];
const frames = replayFrames(rowsOf, '2026-12-01T09:00:00Z');
assert.deepEqual(frames.map((f) => [f.day, f.opened?.region ?? null, f.points.red ?? 0]),
  [[1, 'misthalin', 0], [2, 'karamja', 5], [3, null, 7]], 'an opening shows the points scored before it');
assert.deepEqual(openedBy(frames, 2, teams, every).get('karamja'), [teams[1]]);
assert.deepEqual(openedBy(frames, 1, teams, every).get('karamja'), [], 'not before its own frame');
const long = [rowsOf[0], ...Array.from({ length: 1500 }, () => rowsOf[1]), rowsOf[2], rowsOf[3]];
const many = replayFrames(long, '2026-12-01T09:00:00Z');
assert.ok(many.length < 80, `a big game is told in few frames (${many.length})`);
assert.equal(many.at(-1).points.red, 1500 * 5 + 2, 'and ends on the final score');
assert.ok(many.reduce((n, f) => n + f.ms, 0) < 20000);

console.log('regions self-test: all passed');
