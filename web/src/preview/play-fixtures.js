/**
 * One running game of every mode, with the harness's player on a team in it,
 * for /preview-app.html?play=1. The boards are the console's seeded ones; what
 * is made up here is who is where in them. Nothing in it can be acted on.
 */
import { adminRpc, previewBoardGames } from './stub-admin.js';
import { challengeFixtures, previewGames, previewSignups } from './stub-supabase.js';
import { regionAt } from '../lib/regions.js';
import { REGIONS } from '../lib/territoryWorld.js';
import { teamHomes } from '../lib/territory.js';

const ago = (mins) => new Date(Date.now() - mins * 60000).toISOString();
const inHours = (h) => new Date(Date.now() + h * 3600000).toISOString();

const ENDS = { bingo: 26.5, snakes: null, territory: 44, regions: 74, battleships: null, challenge: 53 };
const NAMES = {
  bingo: 'Clan Bingo — Autumn', snakes: 'Snakes and Ladders — Winter', territory: 'Conquest of Gielinor',
  regions: 'Region Bingo — Leagues', battleships: 'Battleships V4', challenge: 'BOTW — Zulrah',
};

function play(mode, board) {
  const { teams } = board;
  const tiles = board.tiles.map((t, i) => (i % 3 === 0 && mode !== 'battleships'
    ? { ...t, claim_id: `c${i}`, claim_status: i % 2 ? 'active' : 'completed', evidence_count: 1 }
    : t));
  const ranked = teams.map((t, i) => ({
    ...t, team_id: t.id, team_name: t.name, place: i + 1,
    points: 12 - i * 3, tiles_completed: 9 - i * 2, tiles_total: 25, completed_tile_ids: [], lines: 0,
    board_tile: 31 - i * 9, rollbacks_available: i === 0 ? 1 : 0,
    regions_open: [REGIONS[i % REGIONS.length].key, REGIONS[4].key], regions_complete: i === 0 ? [REGIONS[4].key] : [],
    picks: i === 1 ? 1 : 0,
  }));
  const done = (i, mins, team) => ({
    id: `ev-${mode}-${i}`, type: 'tile_completed', team_id: teams[team % teams.length].id,
    created_at: ago(mins), team_private: false,
    payload: { tile_name: board.tiles[i]?.name ?? 'Zulrah unique', position: board.tiles[i]?.position ?? i + 1, tiles_completed: 9 - i % 8, tiles_total: 25, worth: 3, points: mode === 'regions' ? 9 : undefined },
  });
  const homes = teamHomes(teams);
  return {
    ...board,
    game: {
      ...board.game, status: 'active', winner_team_id: null, ended_at: null, starts_at: ago(2000),
      ends_at: ENDS[mode] ? inHours(ENDS[mode]) : null,
    },
    teams: teams.map((t, i) => ({ ...t, board_tile: 31 - i * 9 })),
    memberships: [{ team_id: teams[1].id, role: 'member' }],
    tiles: mode === 'regions' ? tiles.filter((t) => regionAt(t.position) === REGIONS[4].key) : tiles,
    standings: ranked,
    events: [done(2, 4, 0), done(5, 19, 1), done(9, 61, 2), done(11, 130, 1)],
    evidence: [],
    territory: { owners: [...homes].map(([team_id, place]) => ({ team_id, place })), attacks: [], captures: [] },
    regions: {
      threshold: 50, team_id: teams[1].id, is_captain: false, needs_start: false, picks: 1, worth: {},
      regions: REGIONS.map((r, i) => (i === 4
        ? { key: r.key, opened: true, opened_at: ago(300), complete: true, funds: false, points: 5, need: 4, total: 8, tiles: 4 }
        : { key: r.key, opened: false })),
    },
  };
}

/**
 * Changes a running game while it is on screen, to see what the page does with
 * it (a ship sinking, an event starting). In the browser console:
 *
 *   __previewTweak.bingo = (board) => ({ ...board, game: { ...board.game, status: 'setup' } })
 *
 * and then come back to the tab, which reads the board again.
 */
const tweaks = {};

export function seedRunningGames() {
  window.__previewTweak = tweaks;
  const modeOf = Object.fromEntries(Object.entries(previewBoardGames).map(([mode, id]) => [id, mode]));
  const seeded = adminRpc.board_for_me;
  adminRpc.board_for_me = (args) => {
    const board = seeded(args);
    const mode = modeOf[args.p_game_id];
    if (!board || !mode) return board;
    // Battleships needs its ships and shots, which only a team's board has.
    const full = mode === 'battleships'
      ? { ...board, ...adminRpc.admin_board_for_team({ ...args, p_team_id: board.teams[1].id }) } : board;
    return tweaks[mode] ? tweaks[mode](play(mode, full)) : play(mode, full);
  };
  const row = (mode) => ({
    game_id: previewBoardGames[mode], name: NAMES[mode], mode, status: 'active',
    starts_at: ago(2000), ends_at: ENDS[mode] ? inHours(ENDS[mode]) : null,
    created_at: ago(3000), joined: true, signups: 12,
  });
  previewSignups.rows = [
    ...['bingo', 'snakes', 'territory', 'regions', 'battleships'].map(row),
    {
      // Only a card for Home's open list: there is no board behind it.
      game_id: 'soon', name: 'New Year Bingo', mode: 'bingo', status: 'setup',
      starts_at: inHours(170), created_at: ago(90), signups: 4, joined: false,
    },
  ];
  previewGames.rows = [{
    ...row('challenge'), entrants: 7, solo: true, ranked_by: 'wom', wom_metric: 'zulrah', wom_metrics: ['zulrah'],
  }];
  challengeFixtures.standings = ['Gunnarican', 'Zezima', 'Jashin', 'B0aty', 'Sub'].map((name, i) => ({
    place: i + 1, name, declared: 0, wom_gained: 402 - i * 71, profile_id: `p${i}`,
  }));
}
