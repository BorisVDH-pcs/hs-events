import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { PRACTICE, isPracticeId, refusePractice, refusePracticeRequest } from '../src/lib/practice.js';
import { STAGES, createPractice } from '../src/lib/regionsPractice.js';
import { REGIONS, fromServer, nextStep, pickRefusal } from '../src/lib/regions.js';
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

// What a screen inside the game calls by itself goes through lib/gameServer.js.
// These are the files the Region Bingo screen is made of that a player can press.
const src = new URL('../src/', import.meta.url);
const read = (f) => readFileSync(new URL(f, src), 'utf8');
for (const f of ['components/EvidenceUploader.jsx', 'components/EvidencePanel.jsx', 'components/Awards.jsx',
  'hooks/useTileMarks.js', 'components/OnThis.jsx', 'components/TileInfo.jsx', 'components/EventFeed.jsx',
  ...readdirSync(new URL('components/regions/', src)).filter((n) => /\.jsx?$/.test(n) && !/RegionsLive|RegionPoints/.test(n))
    .map((n) => `components/regions/${n}`)]) {
  assert.ok(!/from '[^']*\/(supabase|evidence)\.js'/.test(read(f)), `${f} must use lib/gameServer.js`);
}
const live = [...read('lib/gameServer.js').match(/LIVE_SERVER = \{([^}]*)\}/)[1].matchAll(/\w+/g)].map((m) => m[0]).sort();
assert.deepEqual(Object.keys(createPractice().serverFor(`${PRACTICE}team-1`)).sort(), live, 'a practice game answers every call');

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

// "I'm on this"
const other = createPractice({ stage: 'halfway', random: seeded(5) });
const theirs = other.serverFor(other.me);
const open = viewOf(other).tiles.find((t) => t.claim_status !== 'completed');
await theirs.tileMark(open.id, true);
assert.deepEqual(await theirs.tileMarks(), [{ tile_id: open.id, name: 'You', mine: true }]);
other.finishTask(other.me, open.id);
assert.deepEqual(await theirs.tileMarks(), [], 'a finished task drops its marks');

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

console.log('regions practice self-test: all passed');
