// A practice game of Bingo, by docs/bingo-rules.md: one 5x5 card, four teams, and a
// clock. Every tile counts by itself: no line bonus. What it is and is not
// is in practiceGame.js; the rules that count are bingo_standings,
// complete_bingo_tile and bingo_settle in supabase/migrations.

import { PRACTICE } from './practice.js';
import { dealTasks } from './practiceTasks.js';
import { HOUR, STAGES, practiceGame, practiceTeams, practiceTile } from './practiceGame.js';
import { cardCells } from './bingo.js';

const SIZE = 5;
const LENGTH = 72 * HOUR;
/** What all teams finish together over a whole event. */
const TILES_DONE = 56;

/** See createPractice in regionsPractice.js for what it is handed. */
export function createPractice({ stage = 'random', random = Math.random, urlFor } = {}) {
  const teams = practiceTeams();
  const cells = cardCells(SIZE);
  const tiles = dealTasks(cells.length, random)
    .map((task, i) => practiceTile(`${PRACTICE}tile-${i + 1}`, { position: cells[i].position, ...task }));

  const core = practiceGame({
    mode: 'bingo', game: { grid_size: SIZE, line_bonus: 0 }, teams, tiles,
    share: STAGES[stage](random), length: LENGTH, random, urlFor, onDone: finish,
  });
  const { isDone, done, claimOf } = core;
  const todo = (teamId) => tiles.filter((t) => !isDone(teamId, t.id));

  /** bingo_standings */
  function standings() {
    const rows = teams.map((t) => {
      const mine = done(t.id).sort((a, b) => claimOf(t.id, a.id).order - claimOf(t.id, b.id).order);
      const last = mine.length ? claimOf(t.id, mine.at(-1).id) : null;
      return {
        team_id: t.id, team_name: t.name, slot: t.slot,
        tiles_completed: mine.length, tiles_total: tiles.length,
        last_completed_at: last?.doneAt ?? null, reached: last?.order ?? Infinity,
        completed_tile_ids: mine.map((x) => x.id),
        lines: 0, points: mine.length,
      };
    });
    // A tie goes to whoever got there first.
    return rows.sort((a, b) => b.points - a.points || a.reached - b.reached || a.slot - b.slot)
      .map((r, i) => ({ ...r, place: i + 1 }));
  }

  /** finish_bingo */
  function finishGame(reason) {
    const top = standings().find((r) => r.tiles_completed > 0);
    core.end(reason, top?.team_id, 'game_ended', {
      tiles_completed: top?.tiles_completed ?? 0, tiles_total: tiles.length,
    });
  }

  /** complete_bingo_tile */
  function finish(teamId, t) {
    const row = standings().find((r) => r.team_id === teamId);
    core.push('tile_completed', teamId, {
      tile_id: t.id, position: t.position, tile_name: t.name,
      tiles_completed: row.tiles_completed, tiles_total: tiles.length,
    });
    if (row.tiles_completed === tiles.length) finishGame('full_card');
  }

  /** bingo_settle: the result, once the time is up. */
  function settle() {
    if (!core.timeIsUp()) return false;
    finishGame('time_up');
    return true;
  }

  function mateFinishes(teamId) {
    const open = todo(teamId);
    if (open.length) core.finishTask(teamId, core.any(open).id, core.mate(teamId));
  }

  /** You finish everything that is left, which wins. */
  function finishCard(teamId) {
    for (const t of todo(teamId)) core.finishTask(teamId, t.id);
  }

  /** The other way round from the one in front now: a team plays its way to first place at once. */
  function takeLead(teamId, by = undefined) {
    const place = () => standings().find((r) => r.team_id === teamId).place;
    while ((place() > 1 || !done(teamId).length) && todo(teamId).length > 1) core.finishTask(teamId, core.any(todo(teamId)).id, by);
  }
  const leads = (teamId) => standings()[0].team_id === teamId && done(teamId).length > 0;
  /** A teammate hands in one of several. */
  function mateHandsIn(teamId) {
    const some = tiles.filter((t) => core.needsMore(teamId, t));
    if (some.length) core.handInOne(teamId, core.any(some).id, core.mate(teamId));
  }

  const someTeam = () => mateFinishes(core.any(teams).id);

  /** The rest of the event at once: everybody plays on until the time is up, or a card is full. */
  function playToEnd() {
    if (core.game.status !== 'active') return;
    const left = Math.max(0, Date.parse(core.game.ends_at) - Date.now());
    core.playOn(left, Math.ceil((left / LENGTH) * TILES_DONE), someTeam);
    settle();
  }

  core.at(core.opened0, () => core.push('game_started', null, { mode: 'bingo' }));
  if (stage !== 'start') {
    core.play(Math.round(((Date.now() - core.opened0) / LENGTH) * TILES_DONE), core.opened0, Date.now(), someTeam);
  }

  return {
    ...core,
    get game() { return core.game; },
    teams,
    me: teams[0].id,
    standings, settle, mateFinishes, finishCard, takeLead, leads, mateHandsIn, playToEnd,
    tilesFor: (teamId) => tiles.map((t) => core.row(teamId, t)),

    /** lib/gameServer.js, for one team of this game. */
    serverFor: (teamId) => ({
      ...core.serverFor(teamId),
      openBingoTile: async (tileId) => core.openTile(teamId, tileId),
      settleBingo: async () => settle(),
    }),
  };
}
