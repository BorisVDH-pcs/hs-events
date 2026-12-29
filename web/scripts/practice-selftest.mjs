// The practice games of Bingo, Battleships and Snakes and Ladders, and what all
// four have in common. Region Bingo's own is regions-practice-selftest.mjs.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { PRACTICE, PRACTICE_MODES, isPracticeId, practiceModesFor } from '../src/lib/practice.js';
import { STAGES } from '../src/lib/practiceGame.js';
import { dealTasks } from '../src/lib/practiceTasks.js';
import { createPractice as regions } from '../src/lib/regionsPractice.js';
import { createPractice as bingo } from '../src/lib/bingoPractice.js';
import { createPractice as battleships } from '../src/lib/battleshipsPractice.js';
import { createPractice as snakes } from '../src/lib/snakesPractice.js';
import { evidenceEventText } from '../src/lib/eventText.js';
import { awardsView } from '../src/lib/groupFun.js';
import { LAST_TILE, isLadder, movePath } from '../src/lib/snakes.js';
import { battleFrames, bingoFrames, snakesFrames } from '../src/lib/gameReplay.js';
import { placementError } from '../src/lib/board.js';

const seeded = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const make = { regions, bingo, battleships, snakes };
assert.deepEqual(Object.keys(make).sort(), [...PRACTICE_MODES].sort());

// ---- Who sees which ----
assert.deepEqual(practiceModesFor({ isAdmin: true, modes: [] }), PRACTICE_MODES);
assert.deepEqual(practiceModesFor({ isAdmin: false, modes: ['regions'] }), PRACTICE_MODES);
assert.deepEqual(practiceModesFor({ isAdmin: false, modes: ['challenge'] }), ['bingo', 'battleships', 'snakes']);

// ---- Nothing leaves the page ----
// What a screen inside a game calls by itself goes through lib/gameServer.js,
// and the practice game has an answer to it. Followed from each game's screen
// through every file it is made of.
const src = new URL('../src/', import.meta.url);
const SCREENS = {
  regions: 'components/regions/RegionsGame.jsx', bingo: 'components/bingo/BingoGame.jsx',
  battleships: 'components/battleships/BattleshipsGame.jsx', snakes: 'components/snakes/SnakesGame.jsx',
};
const live = [...readFileSync(new URL('lib/gameServer.js', src), 'utf8').match(/LIVE_SERVER = \{([\s\S]*?)\n\};/)[1]
  .replace(/\/\/.*/g, '').matchAll(/(\w+)(?:: \w+)?\s*,/g)].map((m) => m[1]);
assert.ok(live.length > 15 && live.includes('watchGame'));
const asked = {};
for (const [mode, screen] of Object.entries(SCREENS)) {
  const seen = new Set();
  asked[mode] = new Set();
  const walk = (url) => {
    if (seen.has(url.href)) return;
    seen.add(url.href);
    const text = readFileSync(url, 'utf8');
    for (const m of text.matchAll(/const (?:\{([^}]*)\}|\w+) = useGameServer\(\)/g)) {
      assert.ok(m[1], `${url.pathname} must name the calls it takes from useGameServer`);
      for (const name of m[1].split(',')) if (name.trim()) asked[mode].add(name.split(':')[0].trim());
    }
    for (const [, from] of text.matchAll(/(?:from|import)\s*\(?'(\.[^']+\.jsx?)'/g)) {
      const next = new URL(from, url);
      if (next.pathname.endsWith('/lib/gameServer.js')) continue;
      assert.ok(!/\/lib\/(supabase|evidence|petJar)\.js$/.test(next.pathname), `${url.pathname} must use lib/gameServer.js`);
      walk(next);
    }
  };
  walk(new URL(screen, src));
  assert.ok(seen.size > 15, `${mode}: the files were followed`);
  const sim = make[mode]();
  const answers = Object.keys(sim.serverFor(sim.me));
  for (const name of answers) assert.ok(live.includes(name), `${mode} answers ${name}, which no screen can ask`);
  for (const name of asked[mode]) assert.ok(answers.includes(name), `${mode} has no answer to ${name}`);
}

// ---- The tasks ----
const all = dealTasks(100, seeded(3));
assert.equal(new Set(all.map((t) => t.name)).size, 100, 'a hundred different tasks');
for (const t of all) {
  assert.ok(existsSync(new URL(`../public/icons/${t.icon}.png`, import.meta.url)), `${t.name}: ${t.icon}`);
}

// ---- "I'm on this" (bingo; Region Bingo has none) ----
{
  const sim = bingo({ stage: 'halfway', random: seeded(5) });
  const server = sim.serverFor(sim.me);
  const open = sim.tilesFor(sim.me).find((t) => t.claim_status !== 'completed');
  await server.tileMark(open.id, true);
  assert.deepEqual(await server.tileMarks(), [{ tile_id: open.id, name: 'You', mine: true }]);
  sim.finishTask(sim.me, open.id);
  assert.deepEqual(await server.tileMarks(), [], 'a finished task drops its marks');
  assert.ok(!asked.regions.has('tileMark') && !asked.regions.has('tileMarks'));
}

// ---- Any start is a game that can be played, and played to its end ----
const check = (sim, team) => {
  const feed = sim.eventsFor(team);
  for (let i = 0; i < feed.length; i += 1) {
    assert.ok(Date.parse(feed[i].created_at) <= Date.now(), 'nothing from the future');
    if (i) assert.ok(feed[i - 1].created_at >= feed[i].created_at, 'the feed is in order');
    if (feed[i].type === 'evidence_submitted') {
      assert.equal(feed[i].team_id, team, 'another team’s screenshots stay theirs');
      assert.ok(!/undefined|null|NaN/.test(evidenceEventText(feed[i].payload)));
    }
  }
};
const replayOf = async (sim, server) => {
  const { mode, started_at: startedAt } = sim.game;
  if (mode === 'bingo') return bingoFrames({ events: await server.replayEvents(null, ['tile_completed']), standings: sim.standings(), startedAt });
  if (mode === 'snakes') return snakesFrames({ events: await server.replayEvents(null, ['team_moved']), startedAt });
  return battleFrames({ events: await server.replayEvents(null, ['shot_fired', 'ship_sunk']), startedAt });
};
for (const mode of ['bingo', 'battleships', 'snakes']) {
  for (const stage of Object.keys(STAGES)) {
    for (let seed = 1; seed <= 40; seed += 1) {
      const sim = make[mode]({ stage, random: seeded(seed * 7919), urlFor: () => 'data:,' });
      assert.ok(isPracticeId(sim.game.id));
      assert.equal(sim.game.mode, mode);
      const before = mode === 'battleships' && stage === 'start';
      assert.equal(sim.game.status, before ? 'placement' : 'active');
      if (before) { sim.placeForMe(sim.me); sim.startGame(); }
      for (const t of sim.teams) check(sim, t.id);
      sim.playToEnd();
      assert.equal(sim.game.status, 'finished', `${mode} ${stage} ${seed} ends`);
      assert.ok(sim.teams.some((t) => t.id === sim.game.winner_team_id));
      assert.ok(Date.parse(sim.game.ended_at) <= Date.now());
      for (const t of sim.teams) check(sim, t.id);
      const server = sim.serverFor(sim.me);
      const awards = awardsView(await server.gameAwards());
      assert.ok(awards.heroes.length >= 1);
      // The replay ends where the game did.
      const frames = await replayOf(sim, server);
      assert.ok(frames.length > 0 && frames.every((f) => f.ms > 0 && f.day >= 1));
      assert.ok(frames.reduce((ms, f) => ms + f.ms, 0) < 45_000, `${mode} ${stage} ${seed} plays back in time`);
      if (mode === 'battleships') {
        const last = frames.at(-1);
        assert.equal(last.sunk[sim.game.winner_team_id], 5);
        assert.equal(last.points[sim.game.winner_team_id], 17);
      } else {
        for (const r of sim.standings()) {
          assert.equal(frames.at(-1).points[r.team_id] ?? 0, mode === 'bingo' ? r.tiles_completed : r.board_tile);
        }
      }
      const shots = sim.evidenceFor(sim.me).map((e) => e.storage_path);
      assert.equal(Object.keys(await server.signedUrls(shots)).length, shots.length);
      sim.playToEnd();
    }
  }
}

// ---- Bingo ----
{
  const sim = bingo({ stage: 'start', random: seeded(42), urlFor: () => 'data:,' });
  const { me } = sim;
  const mine = () => sim.standings().find((r) => r.team_id === me);
  assert.equal(sim.tilesFor(me).length, 25);
  assert.equal(mine().points, 0);
  // A whole row, tile by tile: a point each and nothing for the row.
  for (const t of sim.tilesFor(me).slice(0, 5)) sim.finishTask(me, t.id);
  assert.deepEqual([mine().tiles_completed, mine().points, mine().place], [5, 5, 1]);
  assert.equal(sim.game.line_bonus, 0);
  assert.ok(!('lines_made' in sim.eventsFor(me).find((e) => e.type === 'tile_completed').payload));
  sim.mateFinishes(me);
  const todo = sim.tilesFor(me).filter((t) => t.claim_status !== 'completed');
  assert.ok(await sim.serverFor(me).openBingoTile(todo[0].id));
  sim.finishCard(me);
  assert.deepEqual([sim.game.status, sim.game.ended_reason, sim.game.winner_team_id], ['finished', 'full_card', me]);
  assert.equal(mine().points, 25);

  const timed = bingo({ stage: 'late', random: seeded(9) });
  assert.equal(await timed.serverFor(timed.me).settleBingo(), false);
  timed.endIn(-1);
  assert.throws(() => timed.mateFinishes(timed.me), /Time is up/);
  assert.equal(await timed.serverFor(timed.me).settleBingo(), true);
  assert.equal(timed.game.ended_reason, 'time_up');
  assert.ok(!('points' in timed.eventsFor(timed.me).find((e) => e.type === 'game_ended').payload), 'counted in tiles');
}

// ---- Battleships ----
{
  const sim = battleships({ stage: 'start', random: seeded(42), urlFor: () => 'data:,' });
  const { me } = sim;
  const enemy = sim.teams[1].id;
  const server = sim.serverFor(me);
  assert.throws(() => sim.startGame(), /Place your fleet/);
  const row = (r, size) => ({ size, cells: Array.from({ length: size }, (_, i) => ({ row: r, col: i + 1 })) });
  await assert.rejects(server.placeFleet(me, [row(1, 5)]), /whole fleet/);
  await assert.rejects(server.placeFleet(me, [row(1, 5), row(2, 4), row(5, 3), row(7, 3), row(9, 2)]));
  await server.placeFleet(me, [row(1, 5), row(3, 4), row(5, 3), row(7, 3), row(9, 2)]);
  await server.placeFleet(me, [row(2, 5), row(4, 4), row(6, 3), row(8, 3), row(10, 2)]);
  assert.equal(sim.shipCells(me).length, 17);
  assert.equal(sim.fleetFor(me).length, 5);
  await server.renameTeam(me, 'The Testers');
  assert.equal(sim.teams[0].name, 'The Testers');
  await assert.rejects(server.claimTile(sim.tilesFor(me)[0].id));
  sim.startGame();
  await assert.rejects(server.placeFleet(me, []), /locked/);

  const hidden = sim.tilesFor(me);
  assert.ok(hidden.every((t) => !t.revealed && t.name === null), 'the board says nothing yet');
  for (const t of hidden.slice(0, 3)) await server.claimTile(t.id);
  await assert.rejects(server.claimTile(hidden[3].id), /3 active tiles/);
  assert.equal(sim.tilesFor(me).filter((t) => t.revealed && t.name).length, 3);

  const heard = [];
  const stop = server.watchGame(sim.game.id, (e, past) => heard.push([e.type, past]));
  const out = sim.finishTask(me, hidden[0].id);
  assert.ok(out.fired && ['hit', 'miss'].includes(out.result));
  assert.ok(heard.some(([type, past]) => type === 'shot_fired' && !past));
  stop();
  const afloat = sim.afloat(enemy);
  sim.sinks(me);
  assert.equal(sim.afloat(enemy), afloat - 1);
  assert.ok(sim.tilesFor(me).some((t) => t.ship_sunk));
  sim.fires(enemy);
  sim.sinks(enemy);
  assert.equal(sim.afloat(me), 4);
  assert.ok(sim.enemyShots(me).length >= 3);

  assert.equal((await server.uploadPetJar()).pet_jar_count, 1);
  const free = sim.tilesFor(me).find((t) => !t.claim_id);
  const seen = await server.spendPetJar(free.id);
  assert.ok(seen.name);
  assert.equal(sim.tilesFor(me).find((t) => t.id === free.id).previewed, true);
  await assert.rejects(server.spendPetJar(free.id), /No pet jar/);
  const history = await server.gameHistory();
  assert.ok(history.events.length > 5 && Object.values(history.profiles).includes('You'));
  while (sim.afloat(enemy)) sim.sinks(me);
  assert.equal(sim.game.winner_team_id, me);
  assert.throws(() => sim.sinks(me), /over/);

  for (let seed = 1; seed <= 40; seed += 1) {
    const s = battleships({ random: seeded(seed * 31) });
    const placed = [];
    const ships = new Map();
    for (const c of s.shipCells(s.me)) ships.set(c.ship_id, [...(ships.get(c.ship_id) ?? []), { row: c.row, col: c.col }]);
    for (const cells of ships.values()) { assert.equal(placementError(cells, placed.flat()), null); placed.push(cells); }
    assert.ok(s.tilesFor(s.me).some((t) => t.claim_status === 'active'), 'tiles to finish');
    assert.ok(s.teams[0].pet_jar_count > 0);
  }
}

// ---- Snakes and Ladders ----
{
  const sim = snakes({ stage: 'start', random: seeded(42), urlFor: () => 'data:,' });
  const { me } = sim;
  const server = sim.serverFor(me);
  const at = () => sim.teams[0].board_tile;
  assert.equal(at(), 0);
  await server.snakesRoll();
  assert.ok(at() >= 1);
  if (!sim.canRoll(me)) await assert.rejects(server.snakesRoll(), /before rolling again/);
  assert.ok(await server.snakesOpenTile());
  sim.finishTile(me);
  assert.ok(sim.canRoll(me));
  // From anywhere, at any point: the next snake or ladder is always a roll away.
  for (let i = 0; i < 80; i += 1) {
    const ladder = i % 2 === 0;
    const s = snakes({ random: seeded((i + 1) * 101) });
    for (let n = 0; n < 6 && s.game.status === 'active'; n += 1) {
      s.landOn(me, ladder);
      const move = s.eventsFor(me).find((e) => e.type === 'team_moved' && e.team_id === me).payload;
      const { from, to } = move.jumps[0];
      assert.equal(to > from, ladder, ladder ? 'a ladder goes up' : 'a snake goes down');
      assert.equal(move.kind, 'roll');
      assert.ok(move.dice[0] >= 1 && move.dice[0] <= 6);
      assert.ok(movePath(move).length > 0);
      if (!s.canRoll(me)) s.finishTile(me);
    }
  }
  const had = sim.teams[0].rollbacks_available;
  sim.giveRollback(me);
  assert.equal(sim.teams[0].rollbacks_available, had + 1);
  await server.snakesSpendRollback();
  assert.equal(sim.teams[0].rollbacks_available, had);
  sim.goTo(me, LAST_TILE);
  assert.equal(at(), LAST_TILE);
  sim.finishTile(me);
  assert.deepEqual([sim.game.status, sim.game.winner_team_id], ['finished', me]);
  assert.ok(sim.jumps.some(isLadder));
}

console.log('practice self-test: all passed');
