import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { PRACTICE, isPracticeId, refusePractice, refusePracticeRequest } from '../src/lib/practice.js';
import { STAGES, boardFrom, createPractice } from '../src/lib/regionsPractice.js';
import { REGIONS, fromServer, nextStep, pickRefusal, squaresOf } from '../src/lib/regions.js';
import { replayFrames } from '../src/lib/regionReplay.js';
import { awardsView } from '../src/lib/groupFun.js';
import { evidenceEventText } from '../src/lib/eventText.js';
import { tileProgress } from '../src/lib/tileProgress.js';

const seeded = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const viewOf = (sim, team = sim.me, captain = true) => fromServer(sim.board(team, captain));

// ---- Nothing leaves the page ----
assert.throws(() => refusePractice('a', `${PRACTICE}team-1`), /practice game/);
refusePractice('0b8f3c1e-0000-4000-8000-000000000001', null);
assert.throws(() => refusePracticeRequest('https://x/rest/v1/rpc/tile_mark', JSON.stringify({ p_tile_id: `${PRACTICE}tile` })));
assert.throws(() => refusePracticeRequest(`https://x/storage/v1/object/evidence/${encodeURIComponent(PRACTICE)}game/1`, null));
assert.throws(() => refusePracticeRequest(`https://x/rest/v1/games?id=eq.${PRACTICE}game`, null));
refusePracticeRequest('https://x/rest/v1/rpc/admin_new_game', JSON.stringify({ p_name: 'practice: bingo night' }));

// ---- Any start is a game that can be played ----
for (const stage of Object.keys(STAGES)) {
  for (let seed = 1; seed <= 60; seed += 1) {
    const sim = createPractice({ stage, random: seeded(seed * 7919) });
    assert.ok(isPracticeId(sim.game.id));
    assert.equal(sim.game.status, 'active');
    assert.ok(Date.parse(sim.game.ends_at) > Date.now(), 'there is time left');
    const view = viewOf(sim);
    assert.equal(view.needsStart, stage === 'start');
    assert.ok(sim.canOpen(sim.me) || sim.canFinish(sim.me), 'there is something to do');
    for (const e of sim.eventsFor(sim.me)) assert.ok(Date.parse(e.created_at) <= Date.now(), 'nothing from the future');
    // Another team's regions stay secret, as in a real game.
    for (const r of sim.standingsFor(sim.me)) if (r.team_id !== sim.me) assert.deepEqual(r.regions_open, []);
    for (const e of sim.eventsFor(sim.me)) if (e.team_id && e.team_id !== sim.me) assert.equal(e.payload.region, undefined);
  }
}

// ---- A whole game, by hand ----
const sim = createPractice({ stage: 'start', random: seeded(42), urlFor: () => 'data:,' });
const me = sim.me;
assert.throws(() => sim.pick(me, 'karamja', false), /captain/);
assert.equal(pickRefusal({ game: sim.game, view: viewOf(sim), regionKey: 'karamja', myTeamId: me }), null);
sim.pick(me, 'karamja');
assert.throws(() => sim.pick(me, 'desert'), /No pick yet/);
assert.throws(() => sim.openTile(me, `${PRACTICE}tile-desert-0`), /not opened/);
let view = viewOf(sim);
assert.equal(view.tiles.length, 4, 'only the opened region’s tasks');
assert.equal(view.picks, 0);
sim.finishTask(me, view.tiles.find((t) => t.name === 'Fire cape').id);
sim.finishTask(me, view.tiles.find((t) => t.name === 'Cook a karambwan').id);
view = viewOf(sim);
assert.equal(view.regions.get('karamja').points, 6);
assert.equal(view.picks, 1, '6 of 11 points is over the line');
assert.match(nextStep(view, sim.game, me), /choose a new region/);
sim.pick(me, 'desert');
view = viewOf(sim);
assert.equal(view.picks, 0);
assert.equal(view.regions.get('desert').fundedBy, 'karamja');

// Every kind of task, one screenshot at a time, through the uploader's own call.
const server = sim.serverFor(me);
const kinds = new Set();
while (sim.canOpen(me) || sim.canFinish(me)) {
  while (sim.mateOpens(me));
  const t = viewOf(sim).tiles.find((x) => x.claim_status !== 'completed');
  if (!t) break;
  kinds.add(t.options.length && t.completion === 'points' ? 'priced' : t.completion);
  const claimId = sim.openTile(me, t.id);
  let last = { completed: false };
  for (let i = 0; i < 20 && !last.completed; i += 1) {
    const now = viewOf(sim).tiles.find((x) => x.id === t.id);
    const free = now.options.find((o) => (now.completion === 'points_per_set' || !o.taken)
      && tileProgress(now).groups.find((g) => g.options.includes(o)).taken < (now.per_set ?? 1));
    last = await server.uploadEvidence({
      claimId, file: null, optionId: (free ?? now.options.find((o) => !o.taken) ?? now.options[0])?.id ?? null,
      amount: now.completion === 'value' ? 50 : null,
    });
    assert.ok(!/undefined|null|NaN/.test(evidenceEventText(sim.eventsFor(me).find((e) => e.type === 'evidence_submitted').payload)));
  }
  assert.ok(last.completed, `${t.name} can be finished`);
  await assert.rejects(server.uploadEvidence({ claimId, file: null }), /already completed/);
}
assert.deepEqual([...kinds].sort(), ['each_set', 'one_set', 'points', 'points_per_set', 'priced', 'value']);
view = viewOf(sim);
assert.ok([...view.regions.values()].every((r) => r.opened && r.points === r.total), 'a team can finish the whole map');
assert.ok(!sim.mateFinishes(me) && !sim.mateOpens(me));

const shots = sim.evidenceFor(me);
assert.equal(Object.keys(await server.signedUrls(shots.map((e) => e.storage_path))).length, shots.length);
assert.equal(sim.evidenceFor(`${PRACTICE}team-2`).length, 0);

// Finishing a whole region: the one with the least to go, and only that one.
const whole = createPractice({ stage: 'halfway', random: seeded(9) });
const leftIn = (r) => r.total - r.points;
const was = [...viewOf(whole).regions.values()].filter((r) => r.opened && leftIn(r) > 0);
const key = whole.finishRegion(whole.me);
assert.equal(leftIn(was.find((r) => r.key === key)), Math.min(...was.map(leftIn)));
for (const r of was) {
  const now = viewOf(whole).regions.get(r.key);
  assert.equal(now.points, r.key === key ? r.total : r.points);
}
while (whole.finishRegion(whole.me));
assert.ok(!whole.canFinish(whole.me));

const other = createPractice({ stage: 'halfway', random: seeded(5) });
const theirs = other.serverFor(other.me);

// ---- The end ----
assert.deepEqual(await theirs.gameAwards(), []);
assert.deepEqual(await theirs.regionsReplay(), []);
other.settle();
assert.equal(other.game.status, 'active', 'not before the time is up');
other.playToEnd();
assert.equal(other.game.status, 'finished');
const table = other.standingsFor(other.me);
assert.equal(other.game.winner_team_id, table[0].team_id);
assert.ok(table.some((r) => r.team_id !== other.me && r.regions_open.length > 0), 'every region is out now');
assert.ok(Date.parse(other.game.ends_at) <= Date.now());
const feed = other.eventsFor(other.me);
for (let i = 1; i < feed.length; i += 1) assert.ok(feed[i - 1].created_at >= feed[i].created_at, 'the feed is in order');
const rows = await theirs.regionsReplay();
const frames = replayFrames(rows, other.game.started_at);
for (const r of table) assert.equal(frames.at(-1).points[r.team_id] ?? 0, r.points, 'the replay ends on the result');
assert.ok(frames.at(-1).day <= 5);
assert.equal(awardsView(await theirs.gameAwards()).heroes.length, 4);
assert.equal(viewOf(other).tiles.length > 40, true, 'a finished game shows the whole map');
assert.throws(() => other.pick(other.me, 'karamja'), /over/);

const timed = createPractice({ stage: 'late', random: seeded(9) });
timed.endIn(-1);
assert.throws(() => timed.finishTask(timed.me, viewOf(timed).tiles.find((t) => t.claim_status !== 'completed').id), /Time is up/);
timed.settle();
assert.equal(timed.game.status, 'finished');

// Every picture is there.
for (const t of viewOf(other).tiles) assert.ok(existsSync(new URL(`../public/icons/${t.icon}.png`, import.meta.url)), t.icon);
assert.equal(new Set(viewOf(other).tiles.map((t) => t.region)).size, REGIONS.length);

// ---- taking the lead, and one screenshot of several ----
for (let seed = 1; seed <= 40; seed += 1) {
  for (const stage of ['halfway', 'late']) {
    const sim = createPractice({ stage, random: seeded(seed) });
    const other = sim.teams.find((t) => t.id !== sim.me).id;
    sim.takeLead(other);
    assert.ok(sim.leads(other) && !sim.leads(sim.me));
    sim.takeLead(sim.me);
    assert.ok(sim.leads(sim.me));
    if (sim.canHandIn(sim.me)) {
      const count = () => sim.board(sim.me, true).tiles.reduce((n, t) => n + (t.evidence_count ?? 0), 0);
      const done = () => sim.board(sim.me, true).tiles.filter((t) => t.claim_status === 'completed').length;
      const was = [count(), done()];
      sim.mateHandsIn(sim.me);
      assert.deepEqual([count(), done()], [was[0] + 1, was[1]]);
    }
  }
}

// ---- On a real event's tiles ----
{
  const event = { id: 'real-game', name: 'Leagues', region_threshold: 85 };
  const drops = (n, more) => Array.from({ length: n }, (_, i) => ({ id: `real-drop-${i}`, label: `Drop ${i}`, points: 1, grp: null, max_times: null, ...more(i) }));
  const rules = [
    { completion: 'points', required_evidence: 30, options: [] },
    { completion: 'points', required_evidence: 4, options: drops(2, () => ({ max_times: 2 })) },
    { completion: 'each_set', required_evidence: 1, per_set: 2, options: drops(6, (i) => ({ grp: `Boss ${i % 2}` })) },
    { completion: 'one_set', required_evidence: 1, options: drops(6, (i) => ({ grp: `Set ${i % 2}` })) },
    { completion: 'points_per_set', required_evidence: 1, per_set: 3, options: drops(2, (i) => ({ grp: `Boss ${i}` })) },
    { completion: 'value', required_evidence: 25000, options: [] },
  ];
  const rows = REGIONS.flatMap((r) => squaresOf(r.key).slice(0, 10)).map((position, i) => ({
    id: `real-tile-${position}`, library_id: 'real-library', claimed: false, row: 1, col: 1, position,
    name: `Task ${position}`, icon: null, description: `About ${position}`, per_set: 1, ...rules[i % rules.length],
  }));
  const worths = rows.map(({ position }, i) => ({ position, worth: 1 + (i % 4) }));
  const real = boardFrom(event, rows, worths);
  assert.ok(!JSON.stringify(real).includes('real-'), 'no real id comes along');
  assert.equal(boardFrom(event, rows.slice(10), worths), null, 'a region without tiles');
  assert.equal(boardFrom(event, [], []), null);
  for (const stage of Object.keys(STAGES)) {
    for (let seed = 1; seed <= 25; seed += 1) {
      const sim = createPractice({ stage, board: real, random: seeded(seed * 7919) });
      assert.equal(sim.game.region_threshold, 85);
      assert.ok(sim.canOpen(sim.me) || sim.canFinish(sim.me), 'there is something to do');
      sim.playToEnd();
      const all = viewOf(sim);
      assert.equal(all.tiles.length, rows.length, 'the end shows the whole board');
      assert.equal(all.tiles.find((t) => t.position === rows[0].position).description, `About ${rows[0].position}`);
      for (const w of worths) assert.equal(sim.board(sim.me, true).regions.worth[w.position], w.worth);
    }
  }
  // One region open to everyone: there from the start, next to the first pick, and it never earns one.
  const withFree = boardFrom({ ...event, region_passive: 'karamja' }, rows, worths);
  const free = createPractice({ stage: 'start', board: withFree, random: seeded(3) });
  assert.deepEqual([viewOf(free).needsStart, viewOf(free).tiles.length], [true, 10]);
  assert.throws(() => free.pick(free.me, 'karamja'), /already has/);
  for (const t of viewOf(free).tiles) free.finishTask(free.me, t.id);
  assert.deepEqual([viewOf(free).needsStart, viewOf(free).picks], [true, 0], 'all of it done, and still no pick');
  assert.ok(!free.eventsFor(free.me).some((e) => e.type === 'region_completed'));
  assert.throws(() => free.pick(free.me, 'desert', false), /captain/);
  assert.equal(free.pick(free.me, 'desert').first, true);
  assert.throws(() => free.pick(free.me, 'asgarnia'), /No pick yet/);
  for (const stage of Object.keys(STAGES)) {
    for (let seed = 1; seed <= 10; seed += 1) {
      const g = createPractice({ stage, board: withFree, random: seeded(seed * 104729) });
      g.playToEnd();
      const played = replayFrames(await g.serverFor(g.me).regionsReplay(), g.game.started_at);
      assert.ok(!played.some((f) => f.opened?.region === 'karamja'), 'no news in the replay');
      for (const r of g.standingsFor(g.me)) {
        assert.equal(played.at(-1).points[r.team_id] ?? 0, r.points);
        assert.ok(r.regions_open.includes('karamja') && !r.regions_complete.includes('karamja'));
      }
    }
  }
  // Tiles that count themselves: no screenshots, one shared count, from the region's opening.
  const at = squaresOf('karamja');
  const counters = [[at[0], 'fishing', 1e6], [at[1], 'fishing', 3e6], [at[2], 'ehb', 80], [squaresOf('desert')[0], 'fishing', 1e6]]
    .map(([position, metric, target]) => ({ tile_id: `real-tile-${position}`, metric, target }));
  const counted = boardFrom({ ...event, region_passive: 'karamja' }, rows, worths, counters);
  assert.ok(!JSON.stringify(counted).includes('real-'));
  const xp = createPractice({ stage: 'start', board: counted, random: seeded(11) });
  const tileAt = (position, g = xp) => viewOf(g).tiles.find((t) => t.position === position);
  assert.equal(tileAt(at[1]).counter.gained, 0);
  xp.gainSome(xp.me, tileAt(at[1]).id);
  const some = tileAt(at[1]).counter.gained;
  assert.ok(some > 0 && some === tileAt(at[0]).counter.gained && tileAt(at[2]).counter.gained === 0);
  xp.finishTask(xp.me, tileAt(at[1]).id);
  assert.deepEqual([at[0], at[1], at[2]].map((p) => tileAt(p).claim_status), ['completed', 'completed', null], 'the largest finishes the smaller');
  assert.equal(xp.evidenceFor(xp.me).length, 0);
  xp.pick(xp.me, 'morytania');
  assert.equal(await xp.serverFor(xp.me).regionsXpUpdateTeam(), 1);
  assert.ok(tileAt(at[2]).counter.gained > 0);
  assert.throws(() => xp.finishTask(xp.me, `${PRACTICE}tile-${squaresOf('desert')[0]}`), /not opened/);
  let partway = 0;
  for (const stage of Object.keys(STAGES)) {
    for (let seed = 1; seed <= 15; seed += 1) {
      const g = createPractice({ stage, board: counted, random: seeded(seed * 7919) });
      for (const t of viewOf(g).tiles.filter((x) => x.counter)) {
        assert.equal(t.counter.gained >= t.counter.target, t.claim_status === 'completed');
        if (t.counter.gained > 0 && !t.claim_status) partway += 1;
      }
      while (g.finishRegion(g.me));
      g.playToEnd();
      assert.equal(awardsView(await g.serverFor(g.me).gameAwards()).heroes.length, 4);
    }
  }
  assert.ok(partway > 10, 'a game that is under way shows progress');

  // GP tiles on one total: handed in on any of them, it counts for all.
  const gpAt = squaresOf('karamja').slice(0, 3);
  const gpRows = rows.map((r) => (gpAt.includes(r.position)
    ? { ...r, completion: 'value', options: [], required_evidence: [200, 500, 900][gpAt.indexOf(r.position)] } : r));
  const loot = createPractice({ stage: 'start', random: seeded(5),
    board: boardFrom({ ...event, region_passive: 'karamja' }, gpRows, worths, [], [{ region: 'karamja', dink_min: 100 }]) });
  const gpTiles = () => gpAt.map((p) => viewOf(loot).tiles.find((t) => t.position === p));
  assert.ok(gpTiles().every((t) => t.counter.metric === 'gp' && t.counter.dink_min === 10e6));
  gpTiles().forEach((t) => loot.openTile(loot.me, t.id));
  loot.addEvidence(loot.me, gpTiles()[2].id, { amount: 210 });
  assert.deepEqual(gpTiles().map((t) => [t.claim_status === 'completed', t.counter.gained, t.evidence_points]),
    [[true, 21e6, 210], [false, 21e6, 210], [false, 21e6, 210]]);
  loot.addEvidence(loot.me, gpTiles()[1].id, { amount: 300 });
  assert.deepEqual(gpTiles().map((t) => t.claim_status === 'completed'), [true, true, false]);
  loot.playToEnd();

  const sim = createPractice({ stage: 'start', board: real, random: seeded(3) });
  while (sim.canOpen(sim.me) || sim.canFinish(sim.me)) if (!sim.mateOpens(sim.me)) sim.mateFinishes(sim.me);
  assert.ok([...viewOf(sim).regions.values()].every((r) => r.points === r.total), 'every kind of tile can be finished');
}

console.log('regions practice self-test: all passed');
