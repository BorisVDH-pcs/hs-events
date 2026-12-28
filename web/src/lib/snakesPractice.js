// A practice game of Snakes and Ladders, by docs/snakes-and-ladders-rules.md, on
// the standard board with four teams. What it is and is not is in
// practiceGame.js; the rules that count are snakes_move and complete_snakes_tile
// in supabase/migrations.

import { PRACTICE } from './practice.js';
import { dealTasks } from './practiceTasks.js';
import { HOUR, STAGES, practiceGame, practiceTeams, practiceTile } from './practiceGame.js';
import { DEFAULT_JUMPS, LAST_TILE, isLadder } from './snakes.js';

const LENGTH = 72 * HOUR;
/** Rolls and finished tiles, all teams together, over a whole event. */
const MOVES = 190;

const JUMPS = [...DEFAULT_JUMPS].sort((a, b) => a.from - b.from);
const TO = new Map(JUMPS.map((j) => [j.from, j.to]));
const SNAKES = new Set(JUMPS.filter((j) => !isLadder(j)).map((j) => j.from));

/** See createPractice in regionsPractice.js for what it is handed. */
export function createPractice({ stage = 'random', random = Math.random, urlFor } = {}) {
  const teams = practiceTeams();
  const squares = Array.from({ length: LAST_TILE }, (_, i) => i + 1).filter((n) => !TO.has(n));
  const tasks = dealTasks(squares.length, random);
  const tiles = squares.map((n, i) => practiceTile(`${PRACTICE}tile-${n}`, { position: n, ...tasks[i] }));
  const tileAt = new Map(tiles.map((t) => [t.position, t]));

  /** Where each team stands, as the columns on its row. */
  const at = new Map(teams.map((t) => [t.id, {
    board_tile: 0, board_moved_at: null, rollbacks_available: 0, rollbacks_used: 0, auto_rollback_earned: false,
  }]));
  const traded = new Set();

  const core = practiceGame({
    mode: 'snakes', teams, tiles, share: STAGES[stage](random), length: LENGTH, timed: false, random, urlFor,
    mayOpen: (teamId, tile) => {
      if (at.get(teamId).board_tile !== tile.position) throw new Error('That is not your team’s current tile');
    },
    onDone: finish,
    onShift: (back) => { for (const s of at.values()) s.board_moved_at = back(s.board_moved_at); },
  });
  const push = (type, teamId, payload) => core.push(type, teamId, { mode: 'snakes', ...payload });
  const d6 = () => 1 + Math.floor(random() * 6);
  const doneAt = (teamId) => (n) => tileAt.has(n) && core.isDone(teamId, tileAt.get(n).id);
  const canRoll = (teamId) => {
    const { board_tile: n } = at.get(teamId);
    return n === 0 || doneAt(teamId)(n);
  };

  /** snakes_shift: on past finished tiles, up to `cap` or where a snake or ladder starts. */
  function shift(n, cap, passed, starts) {
    let t = n;
    while (t < cap && passed(t) && !starts(t)) t += 1;
    return t;
  }

  /**
   * snakes_move. `sure` is a roll that is certain to land where the die says,
   * whether or not the tile the team is on is finished.
   */
  function move(teamId, kind, { dice = null, target = null, by = core.you(teamId), sure = false } = {}) {
    core.mustRun('nobody moves now');
    const team = at.get(teamId);
    const isDone = doneAt(teamId);
    const starts = (n) => TO.has(n);
    const from = team.board_tile;
    let steps = dice?.[0] ?? null;
    let landed;
    let to;
    let bounced = false;
    let long = false;

    if (kind === 'roll') {
      if (!sure && !canRoll(teamId)) throw new Error(`Finish tile ${from} before rolling again`);
      const shut = (n) => isDone(n) || SNAKES.has(n);
      if (!sure && from + 6 <= LAST_TILE && [1, 2, 3, 4, 5, 6].every((k) => shut(from + k))) {
        landed = from + 7;
        while (landed <= LAST_TILE && shut(landed)) landed += 1;
        long = landed <= LAST_TILE;
      }
      if (long) to = landed;
      else {
        landed = from + steps;
        if (landed > LAST_TILE) { landed = 2 * LAST_TILE - landed; bounced = true; }
        to = shift(landed, LAST_TILE, isDone, starts);
      }
    } else if (kind === 'rollback') {
      if (from < 1) throw new Error('Your team has not left Start yet');
      if (team.rollbacks_available < 1) throw new Error('Your team has no rollbacks left');
      if (team.rollbacks_used === 0) steps = ((dice[0] - 1) % 3) + 1;
      else if (team.rollbacks_used > 1) steps = Math.max(...dice);
      landed = Math.max(1, from - steps);
      to = shift(landed, from, isDone, starts);
    } else {
      landed = target;
      to = target;
    }

    const skipped = [];
    for (let n = long ? from + 1 : landed; n < to; n += 1) skipped.push(n);

    // Each snake or ladder takes a team at most once per move.
    const jumps = [];
    const used = new Set();
    while (kind !== 'move' && TO.has(to) && !used.has(to)) {
      const jump = { from: to, to: TO.get(to) };
      used.add(to);
      to = shift(jump.to, LAST_TILE, (n) => isDone(n) || used.has(n), (n) => starts(n) && !used.has(n));
      jumps.push({ ...jump, then: to });
    }

    Object.assign(team, { board_tile: to, board_moved_at: core.nowIso() });
    if (kind === 'rollback') { team.rollbacks_available -= 1; team.rollbacks_used += 1; }
    const payload = {
      kind, from, dice, steps, landed, to, bounced, long_skip: long, skipped, jumps,
      tile_name: tileAt.get(to)?.name ?? null,
      rollbacks_available: team.rollbacks_available, rollbacks_used: team.rollbacks_used, by_name: by,
    };
    push('team_moved', teamId, payload);
    return payload;
  }

  const roll = (teamId, by) => move(teamId, 'roll', { dice: [d6()], by });

  /** snakes_open_tile: the tile the team stands on. */
  function openTile(teamId, by) {
    const tile = tileAt.get(at.get(teamId).board_tile);
    if (!tile) throw new Error('Roll the die first');
    return core.openTile(teamId, tile.id, by);
  }

  /** snakes_standings */
  function standings() {
    const { game } = core;
    const won = (r) => game.ended_reason === 'won' && game.winner_team_id === r.team_id;
    return teams.map((t) => {
      const s = at.get(t.id);
      return {
        team_id: t.id, team_name: t.name, slot: t.slot, board_tile: s.board_tile, board_moved_at: s.board_moved_at,
        tiles_completed: core.done(t.id).length,
        rollbacks_available: s.rollbacks_available, rollbacks_used: s.rollbacks_used,
      };
    }).sort((a, b) => won(b) - won(a) || b.board_tile - a.board_tile || b.tiles_completed - a.tiles_completed
      || (a.board_moved_at ?? '~').localeCompare(b.board_moved_at ?? '~') || a.slot - b.slot)
      .map((r, i) => ({ ...r, place: i + 1 }));
  }

  /** complete_snakes_tile */
  function finish(teamId, t, claim) {
    const team = at.get(teamId);
    const count = core.done(teamId).length;
    push('tile_completed', teamId, {
      tile_id: t.id, position: t.position, tile_name: t.name, early: false, by_name: claim.players.at(-1), tiles_completed: count,
    });
    if (t.position === LAST_TILE) {
      core.end('won', teamId, 'game_ended', { mode: 'snakes', winner_team_id: teamId, tile: LAST_TILE, tiles_completed: count });
    } else if (t.position >= 40 && !team.auto_rollback_earned) {
      team.rollbacks_available += 1;
      team.auto_rollback_earned = true;
      push('rollback_gained', teamId, {
        reason: 'auto', amount: 1, tile: t.position, rollbacks_available: team.rollbacks_available,
      });
    }
  }

  /** What any player does when it is their go: roll, or finish the tile they are on. */
  function takeTurn(teamId, by = core.mate(teamId)) {
    if (canRoll(teamId)) roll(teamId, by); else core.finishTask(teamId, openedTile(teamId), by);
  }
  const openedTile = (teamId) => tileAt.get(at.get(teamId).board_tile).id;

  /** Your team rolls onto a snake's head or a ladder's foot: the next one ahead, or any. */
  function landOn(teamId, ladder) {
    const from = at.get(teamId).board_tile;
    const wanted = JUMPS.filter((j) => isLadder(j) === ladder);
    const jump = wanted.find((j) => j.from > from) ?? core.any(wanted);
    if (jump.from <= from || jump.from - from > 6) {
      // Out of reach of one die: an organiser puts the team nearby first.
      const near = [3, 2, 4, 1, 5, 6].map((k) => jump.from - k).find((n) => n >= 1 && !TO.has(n));
      move(teamId, 'move', { target: near });
    }
    move(teamId, 'roll', { dice: [jump.from - at.get(teamId).board_tile], sure: true });
  }

  /** A team is put just past the one in front. */
  function takeLead(teamId) {
    const front = Math.max(...teams.filter((t) => t.id !== teamId).map((t) => at.get(t.id).board_tile));
    let target = Math.min(LAST_TILE - 1, Math.max(front, at.get(teamId).board_tile) + 1);
    while (TO.has(target) && target < LAST_TILE) target += 1;
    move(teamId, 'move', { target });
  }

  /** admin_snakes_give_rollback */
  function giveRollback(teamId) {
    core.mustRun('no more rollbacks');
    const team = at.get(teamId);
    team.rollbacks_available += 1;
    push('rollback_gained', teamId, { reason: 'admin', amount: 1, rollbacks_available: team.rollbacks_available });
  }

  /** snakes_trade_pet */
  function tradePet(teamId, claimId) {
    core.mustRun('no trades now');
    const [tileId] = [...core.claims.get(teamId)].find(([, c]) => c.claim_id === claimId) ?? [];
    const tile = core.tileById.get(tileId);
    const team = at.get(teamId);
    if (tile?.position !== team.board_tile) throw new Error('A pet can only be traded on the tile your team is standing on');
    if (traded.has(claimId)) throw new Error('Your team already traded a pet on this tile');
    traded.add(claimId);
    team.rollbacks_available += 1;
    push('rollback_gained', teamId, {
      reason: 'pet', amount: 1, tile: tile.position, tile_name: tile.name, claim_id: claimId,
      by_name: core.you(teamId), rollbacks_available: team.rollbacks_available,
    });
    return { rollbacks_available: team.rollbacks_available };
  }

  /** The rest of the event at once: everybody plays on until a team finishes tile 100. */
  function playToEnd() {
    if (core.game.status !== 'active') return;
    core.playOn(20 * LENGTH, 20 * MOVES, () => takeTurn(core.any(teams).id));
  }

  core.at(core.opened0, () => push('game_started', null, {}));
  if (stage !== 'start') {
    core.play(Math.round(((Date.now() - core.opened0) / LENGTH) * MOVES), core.opened0, Date.now(), () => {
      const { id } = core.any(teams);
      // Nobody wins before the practice has begun.
      if (at.get(id).board_tile !== LAST_TILE) takeTurn(id);
    });
  }

  return {
    ...core,
    get game() { return core.game; },
    get teams() { return teams.map((t) => ({ ...t, ...at.get(t.id) })); },
    me: teams[0].id,
    jumps: JUMPS,
    standings, canRoll, takeTurn, landOn, takeLead, giveRollback, playToEnd, openTile,
    goTo: (teamId, target) => move(teamId, 'move', { target }),
    leads: (teamId) => standings()[0].team_id === teamId,
    /** The tile the team is on can take one screenshot and still not be done. */
    canHandInOne: (teamId) => tileAt.has(at.get(teamId).board_tile) && core.needsMore(teamId, tileAt.get(at.get(teamId).board_tile)),
    handInTile: (teamId, by) => core.handInOne(teamId, openedTile(teamId), by),
    finishTile: (teamId) => core.finishTask(teamId, openedTile(teamId)),
    tilesFor: (teamId) => tiles.map((t) => core.row(teamId, t)),

    /** lib/gameServer.js, for one team of this game. */
    serverFor: (teamId) => ({
      ...core.serverFor(teamId),
      snakesRoll: async () => roll(teamId),
      snakesSpendRollback: async () => move(teamId, 'rollback', { dice: [d6(), d6()] }),
      snakesOpenTile: async () => openTile(teamId),
      tradePet: async ({ claimId }) => tradePet(teamId, claimId),
    }),
  };
}
