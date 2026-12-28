// A practice game of Battleships, by docs/battleships-rules.md: two teams, five
// ships each, a hundred tasks. What it is and is not is in practiceGame.js; the
// rules that count are place_fleet, claim_tile, fire_tile and the pet jar in
// supabase/migrations.
//
// Started from the beginning it is still being prepared: the captain places the
// fleet, and the game starts when whoever is practising says so.

import { PRACTICE } from './practice.js';
import { dealTasks } from './practiceTasks.js';
import { HOUR, STAGES, practiceGame, practiceTeams, practiceTile } from './practiceGame.js';
import { GRID, allCells, fromPosition, placementError, shipFootprint, toPosition } from './board.js';

const LENGTH = 72 * HOUR;
const FLEET = [5, 4, 3, 3, 2];
const MAX_ACTIVE = 3;
/** Shots by both teams together over a whole event. */
const SHOTS = 88;

/** A fleet put down at random: [[{ row, col }, …], …], one list per ship. */
function randomFleet(random) {
  for (;;) {
    const ships = [];
    for (const size of FLEET) {
      const spots = allCells().flatMap(({ row, col }) => ['h', 'v'].map((dir) => shipFootprint(row, col, size, dir)))
        .filter((cells) => !placementError(cells, ships.flat()));
      if (spots.length) ships.push(spots[Math.floor(random() * spots.length)]);
    }
    if (ships.length === FLEET.length) return ships;
  }
}

/** See createPractice in regionsPractice.js for what it is handed. */
export function createPractice({ stage = 'random', random = Math.random, urlFor } = {}) {
  const teams = practiceTeams(2).map((t) => ({ ...t, pet_jar_count: 0 }));
  const tiles = dealTasks(GRID * GRID, random)
    .map((task, i) => practiceTile(`${PRACTICE}tile-${i + 1}`, { position: i + 1, ...task }));
  const tileAt = new Map(tiles.map((t) => [t.position, t]));
  /** team -> [{ id, cells: positions }] */
  const fleets = new Map(teams.map((t) => [t.id, []]));
  const previews = new Map(teams.map((t) => [t.id, new Set()]));

  const placing = stage === 'start';
  const core = practiceGame({
    mode: 'battleships', teams, tiles, share: STAGES[stage](random), length: LENGTH, timed: false, random, urlFor,
    game: {
      grid_size: GRID, fleet: FLEET, max_active_tiles: MAX_ACTIVE,
      ...(placing ? { status: 'placement', started_at: null, starts_at: new Date(Date.now() + 2 * HOUR).toISOString() } : {}),
    },
    onDone: fire,
  });
  const { push, claimOf, isDone } = core;
  const other = (teamId) => teams.find((t) => t.id !== teamId).id;
  const idOf = (teamId, name) => `${teamId}-${core.teamOf(teamId).players.indexOf(name)}`;
  const active = (teamId) => tiles.filter((t) => claimOf(teamId, t.id) && !isDone(teamId, t.id));

  // ---- ships ----
  const hit = (shooter, position) => claimOf(shooter, tileAt.get(position).id)?.result === 'hit';
  const shipAt = (teamId, position) => fleets.get(teamId).find((s) => s.cells.includes(position));
  const sunk = (teamId, ship) => ship.cells.every((p) => hit(other(teamId), p));
  const afloat = (teamId) => fleets.get(teamId).filter((s) => !sunk(teamId, s));
  const near = (position) => {
    const { row, col } = fromPosition(position);
    return allCells().filter((c) => Math.abs(c.row - row) <= 1 && Math.abs(c.col - col) <= 1).map((c) => toPosition(c.row, c.col));
  };

  /** place_fleet: the whole fleet at once, over any there was. */
  function placeFleet(teamId, ships) {
    if (core.game.status !== 'placement') throw new Error('The fleets are locked');
    const sizes = (list) => [...list].sort().join();
    if (sizes(ships.map((s) => s.length)) !== sizes(FLEET)) throw new Error('That is not the whole fleet');
    ships.forEach((cells, i) => {
      const why = placementError(cells, ships.slice(0, i).flat());
      if (why) throw new Error(why);
    });
    setFleet(teamId, ships);
    push('fleet_placed', teamId, { ships: ships.length });
  }
  const setFleet = (teamId, ships) => fleets.set(teamId, ships.map((cells) => ({
    id: core.nextId('ship'), cells: cells.map((c) => toPosition(c.row, c.col)).sort((a, b) => a - b),
  })));

  /** admin_start_game */
  function startGame() {
    if (core.game.status !== 'placement') return;
    if (!teams.every((t) => fleets.get(t.id).length)) throw new Error('Place your fleet first');
    const now = core.nowIso();
    core.game = { ...core.game, status: 'active', starts_at: now, started_at: now };
    push('game_started', null, { mode: 'battleships' });
  }

  // ---- shooting ----
  /** claim_tile. `extra` is a lock-in past the limit, for the shots a control fires. */
  function claimTile(teamId, tileId, by = core.you(teamId), extra = false) {
    core.mustRun('no more shots');
    const claim = claimOf(teamId, tileId);
    if (claim?.doneAt) throw new Error('Your team has already fired at that square');
    if (claim) throw new Error('Your team already has that tile locked in');
    if (!extra && active(teamId).length >= MAX_ACTIVE) throw new Error(`Your team already has ${MAX_ACTIVE} active tiles`);
    core.openTile(teamId, tileId, by);
    push('tile_claimed', teamId, { tile_id: tileId, position: core.tileById.get(tileId).position, by: idOf(teamId, by) });
  }

  /** fire_tile, for the screenshot that finished the tile. */
  function fire(teamId, t, claim) {
    const enemy = other(teamId);
    const ship = shipAt(enemy, t.position);
    claim.result = ship ? 'hit' : 'miss';
    push('shot_fired', teamId, {
      tile_id: t.id, position: t.position, result: claim.result, by: idOf(teamId, claim.players.at(-1)),
    });
    if (ship && sunk(enemy, ship)) {
      push('ship_sunk', teamId, { ship_id: ship.id, size: ship.cells.length, victim_team_id: enemy });
      // The squares around it are water, and cost nobody a lock-in.
      for (const p of new Set(ship.cells.flatMap(near))) {
        const tile = tileAt.get(p);
        if (ship.cells.includes(p) || isDone(teamId, tile.id)) continue;
        if (claimOf(teamId, tile.id)) push('slot_freed', teamId, { tile_id: tile.id, position: p, reason: 'ring_revealed' }, true);
        core.claims.get(teamId).set(tile.id, {
          claim_id: core.nextId('claim'), by: null, openedAt: core.nowIso(), doneAt: core.nowIso(), order: core.nextOrder(),
          count: 0, points: 0, got: {}, players: [], result: 'miss',
        });
      }
      if (!afloat(enemy).length) core.end(null, teamId, 'game_won', { loser_team_id: enemy });
    }
    push('slot_freed', teamId, { claim_id: claim.claim_id, position: t.position }, true);
    return { fired: true, result: claim.result };
  }

  /** Locked in, if it was not, and finished. */
  function shoot(teamId, tileId, by = core.you(teamId)) {
    if (!claimOf(teamId, tileId)) claimTile(teamId, tileId, by, true);
    return core.finishTask(teamId, tileId, by);
  }

  /** Where a team would shoot next: along a ship it has hit, or else anywhere new. */
  function aim(teamId) {
    const enemy = other(teamId);
    const open = (p) => !isDone(teamId, tileAt.get(p).id);
    const hurt = afloat(enemy).map((s) => s.cells.filter((p) => hit(teamId, p))).find((cells) => cells.length);
    if (hurt) {
      const spots = hurt.map(fromPosition);
      const line = spots.length > 1 ? (spots[0].row === spots[1].row ? 'row' : 'col') : null;
      const next = spots.flatMap(({ row, col }) => [
        ...(line !== 'col' ? [{ row, col: col - 1 }, { row, col: col + 1 }] : []),
        ...(line !== 'row' ? [{ row: row - 1, col }, { row: row + 1, col }] : []),
      ]).filter((c) => c.row >= 1 && c.col >= 1 && c.row <= GRID && c.col <= GRID)
        .map((c) => toPosition(c.row, c.col)).filter(open);
      if (next.length) return core.any(next);
    }
    return core.any(tiles.map((t) => t.position).filter(open));
  }

  /** Somebody on a team fires where it would shoot next. */
  const fires = (teamId, by = core.any(core.teamOf(teamId).players)) => shoot(teamId, tileAt.get(aim(teamId)).id, by);

  /** A teammate finishes the tile the team has had longest, or any. */
  function mateFinishes(teamId) {
    const [t] = active(teamId);
    return t ? shoot(teamId, t.id, core.mate(teamId)) : fires(teamId, core.mate(teamId));
  }

  /** A shot that hits, and sinks nothing where that can be helped. */
  function hits(teamId, by = core.mate(teamId)) {
    const left = afloat(other(teamId)).map((s) => s.cells.filter((p) => !hit(teamId, p)));
    const cells = left.filter((c) => c.length > 1).flat();
    return shoot(teamId, tileAt.get(core.any(cells.length ? cells : left.flat())).id, by);
  }

  /** A teammate hands in one of several screenshots for a locked-in tile. */
  function mateHandsIn(teamId) {
    let t = active(teamId).find((x) => core.needsMore(teamId, x));
    if (!t) {
      t = tiles.find((x) => !claimOf(teamId, x.id) && core.needsMore(teamId, x));
      if (!t) return;
      claimTile(teamId, t.id, core.mate(teamId), true);
    }
    core.handInOne(teamId, t.id, core.mate(teamId));
  }

  /** A team sinks the ship it is closest to sinking, in one go. */
  function sinks(teamId, by = core.you(teamId)) {
    core.mustRun('no more shots');
    const left = afloat(other(teamId)).map((s) => s.cells.filter((p) => !hit(teamId, p)));
    let last = null;
    for (const p of left.reduce((a, b) => (b.length < a.length ? b : a))) last = shoot(teamId, tileAt.get(p).id, by);
    return last;
  }

  /** The rest of the event at once: both teams fire until a fleet is gone. */
  function playToEnd() {
    if (core.game.status !== 'active') return;
    core.playOn(LENGTH, GRID * GRID * 2, () => fires(core.any(teams).id));
  }

  // ---- the pet jar ----
  function addPet(teamId, by = core.you(teamId)) {
    core.mustRun('no more submissions');
    const team = core.teamOf(teamId);
    team.pet_jar_count += 1;
    push('pet_jar_submitted', teamId, { submitted_by_name: by, pet_jar_count: team.pet_jar_count }, true);
    return { pet_jar_count: team.pet_jar_count };
  }
  function spendPet(teamId, tileId) {
    core.mustRun('no more previews');
    const team = core.teamOf(teamId);
    const tile = core.tileById.get(tileId);
    if (team.pet_jar_count < 1) throw new Error('No pet jar previews left to spend');
    if (claimOf(teamId, tileId)) throw new Error('Your team has already claimed that tile');
    if (previews.get(teamId).has(tileId)) throw new Error('Your team has already previewed that tile');
    team.pet_jar_count -= 1;
    previews.get(teamId).add(tileId);
    push('pet_jar_spent', teamId, {
      tile_id: tile.id, position: tile.position, tile_name: tile.name, pet_jar_count: team.pet_jar_count,
    }, true);
    return { name: tile.name, icon: tile.icon, pet_jar_count: team.pet_jar_count };
  }

  // ---- what a team is sent ----
  /** tiles_for_team: a square says nothing until the team has locked it in, previewed it, or the game is over. */
  function tilesFor(teamId) {
    const all = core.game.status === 'finished';
    return tiles.map((t) => {
      const claim = claimOf(teamId, t.id);
      const previewed = previews.get(teamId).has(t.id);
      const revealed = all || Boolean(claim);
      const row = core.row(teamId, t);
      if (!revealed && !previewed) return { id: t.id, position: t.position, revealed, previewed, name: null, icon: null, options: [], claim_id: null, claim_status: null };
      const ship = claim?.result === 'hit' ? shipAt(other(teamId), t.position) : null;
      return {
        ...row, revealed, previewed, paused: false,
        claim_status: claim?.doneAt ? 'fired' : row.claim_status,
        claim_result: claim?.result ?? null,
        ship_sunk: Boolean(ship) && sunk(other(teamId), ship),
        claimed_at: claim?.openedAt ?? null,
      };
    });
  }

  const shipCells = (teamId) => fleets.get(teamId).flatMap((s) => s.cells.map((p) => ({ ship_id: s.id, team_id: teamId, ...fromPosition(p) })));

  // ---- before the practice begins ----
  const [me, enemy] = teams.map((t) => t.id);
  if (placing) {
    core.at(Date.now() - HOUR, () => placeFleet(enemy, randomFleet(random)));
  } else {
    for (const t of teams) setFleet(t.id, randomFleet(random));
    core.at(core.opened0, () => push('game_started', null, { mode: 'battleships' }));
    core.play(Math.round(((Date.now() - core.opened0) / LENGTH) * SHOTS), core.opened0, Date.now(), () => {
      const { id } = core.any(teams);
      const position = aim(id);
      // Nobody wins before the practice has begun.
      const left = afloat(other(id)).flatMap((s) => s.cells.filter((p) => !hit(id, p)));
      if (left.length === 1 && left[0] === position) return;
      shoot(id, tileAt.get(position).id, core.any(core.teamOf(id).players));
    });
    // Two tiles on the go and room for a third, and a preview to spend.
    core.at(Date.now() - HOUR / 3, () => {
      for (let i = 0; i < 2; i += 1) {
        const free = tiles.filter((t) => !claimOf(me, t.id));
        if (free.length) claimTile(me, core.any(free).id, core.mate(me));
      }
      addPet(me, core.mate(me));
    });
  }

  return {
    ...core,
    get game() { return core.game; },
    get teams() { return teams.map((t) => ({ ...t })); },
    me,
    placeFleet, startGame, claimTile, shoot, fires, hits, mateFinishes, mateHandsIn, sinks, playToEnd, addPet, spendPet, tilesFor, shipCells,
    placeForMe: (teamId) => placeFleet(teamId, randomFleet(random)),
    fleetReady: (teamId) => fleets.get(teamId).length > 0,
    fleetFor: (teamId) => fleets.get(teamId).map((s) => ({ ship_id: s.id, team_id: teamId, size: s.cells.length, hits: 0, sunk: false })),
    enemyShots: (teamId) => tiles.filter((t) => isDone(other(teamId), t.id))
      .map((t) => ({ tile_id: t.id, result: claimOf(other(teamId), t.id).result, status: 'fired' })),
    afloat: (teamId) => afloat(teamId).length,

    /** lib/gameServer.js, for one team of this game. */
    serverFor: (teamId) => ({
      ...core.serverFor(teamId),
      placeFleet: async (id, ships) => placeFleet(id, ships.map((s) => s.cells)),
      claimTile: async (tileId) => claimTile(teamId, tileId),
      // The screenshot that finishes a tile fires it, so there is never one left to fire.
      fireTile: async () => { throw new Error('That tile has already been fired'); },
      uploadPetJar: async () => addPet(teamId),
      spendPetJar: async (tileId) => spendPet(teamId, tileId),
      gameHistory: async () => ({
        events: [...core.allEvents()].reverse(),
        profiles: Object.fromEntries(teams.flatMap((t) => t.players.map((name) => [idOf(t.id, name), name]))),
      }),
      watchGame: (_gameId, fn) => core.subscribe(fn),
    }),
  };
}
