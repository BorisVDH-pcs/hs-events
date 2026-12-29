/**
 * An in-memory stand-in for every call the admin console makes, used ONLY by
 * the admin harness (/preview-admin.html). Re-exported through
 * stub-supabase.js, which vite.preview.config.js swaps in for lib/supabase.js.
 *
 * Unlike the evidence fixtures this one keeps state, so the console can be
 * driven: create a game, add teams, draft players, fill the card, start it.
 * It mirrors the server's refusals where the console relies on them to explain
 * itself (start a bingo with an empty team, end time in the past, ...), but it
 * is a sketch of the rules, not the rules -- nothing here tests the SQL.
 *
 * Reload the page to start over.
 */

import { DEFAULT_JUMPS, checkJumps } from '../lib/snakes.js';
import { TASK_GRID, homesProblem, placeByKey, placePosition, standings, teamHomes } from '../lib/territory.js';
import { THEMED_TASKS, writeBoard } from './territory-tasks.js';
import { LAST_SQUARE, REGIONS, regionAt, squaresOf } from '../lib/regions.js';

const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const inHours = (h) => new Date(Date.now() + h * 3600000).toISOString();
const pos = (row, col) => (row - 1) * 10 + col;
const cardSquares = (size) => Array.from({ length: size * size }, (_, i) => pos(Math.floor(i / size) + 1, (i % size) + 1));
const wait = (v) => new Promise((resolve) => setTimeout(() => resolve(v), 120));

// How many times each reader has been called, for window.__previewRealtime.reads
// (stub-supabase.js): watching it tick is how the slow poll a tracking screen
// runs while its live channel is down can be seen working.
export const previewReads = {};
const counted = (name, fn) => (...args) => {
  previewReads[name] = (previewReads[name] ?? 0) + 1;
  return fn(...args);
};
const fail = (msg) => new Promise((_, reject) => setTimeout(() => reject(new Error(msg)), 120));

// ---- seed ---------------------------------------------------------------

const CATALOGUE = [
  ['Zulrah unique', 'zulrah'], ['Vorkath head', 'vorkath'], ['Any Nex unique', 'nex'],
  ['Kraken tentacle', 'kraken'], ['Cerberus crystal', 'cerberus'], ['Corp sigil', 'corporeal_beast'],
  ['Giant Mole pet', 'giant_mole'], ['Hespori seed', 'hespori'], ['500 Tempoross permits', 'tempoross'],
  ['Dragon warhammer', 'dragon_warhammer'], ['Infernal cape', 'infernal_cape'], ['Twisted bow', 'twisted_bow'],
  ['Sarachnis cudgel', 'sarachnis'], ['Vardorvis axe piece', 'vardorvis'], ['Araxxor fang', 'araxxor'],
  ['Venator shard', 'phantom_muspah'], ['Scurrius spine', 'scurrius'], ['KQ head', 'kalphite_queen'],
  ['Hill giant club', 'obor'], ['Tormented synapse', 'tormented_demon'], ['Zamorak hilt', 'zamorak_hilt'],
  ['Skotizo jar', 'skotizo'], ['Blood fury', 'amulet_of_blood_fury'], ['Avernic treads', 'avernic_treads'],
  ['Bottomless compost bucket', 'bottomless_compost_bucket'], ['Craw\'s bow', 'craws_bow'],
  ['Dagannoth Rex ring', 'dagannoth_rex'], ['Dragon hunter wand', 'dragon_hunter_wand'],
  ['Duke Sucellus unique', 'duke_sucellus'], ['Elidinis\' ward', 'elidinis_ward'],
  ['Enhanced weapon seed', 'enhanced_crystal_weapon_seed'], ['Firemaking pet', 'firemaking_skill'],
  ['Great Olm unique', 'great_olm'], ['Justiciar faceguard', 'justiciar_faceguard'], ['Kephri unique', 'kephri'],
  ['Sanguinesti staff', 'sanguinesti_staff'], ['Slayer helmet', 'slayer_helmet'],
  ['Leviathan unique', 'the_leviathan'], ['Whisperer unique', 'the_whisperer'], ['Voidwaker piece', 'voidwaker'],
  ['Zenyte shard', 'zenyte_shard'], ['Ancestral colour kit', 'twisted_ancestral_colour_kit'],
  ['Barrows: full Verac set', 'verac_the_defiled'], ['Prince black dragon pet', 'prince_black_dragon'],
];

// Two entries with an "Only from", so the preview shows a filled box.
const ONLY_FROM = { 'KQ head': ['Kalphite Queen'], 'Great Olm unique': ['Chambers of Xeric'] };

const library = CATALOGUE.map(([name, icon], i) => ({
  id: uid(), name, icon, description: null,
  required_evidence: i % 4 === 0 ? 2 : 1, completion: 'points', per_set: null,
  times_used: (i * 7) % 11, last_used_at: null, options: [],
  drop_from: ONLY_FROM[name] ?? [],
}));

const PLAYERS = [
  'Sanchez', 'Thammaron', 'Lil Sod', 'Iron Pyro', 'Gim Rocky', 'Zezima Jr', 'B0aty Fan',
  'Mazzy', 'Odablock Lite', 'Skill Specs', 'Moonfang', 'Crab Slayer', 'Barrows Bart',
  'Pet Hunter', 'Rune Rhi', 'Velma', 'Tbow Tom', 'Raid Ronnie', 'Granite Gwen', 'Nexling',
];
const profiles = [
  { id: uid(), display_name: 'HS Organiser', is_admin: true },
  ...PLAYERS.map((display_name) => ({ id: uid(), display_name, is_admin: false })),
];

const games = [];
const teams = [];
const members = [];
const tilesByGame = {};
const webhooks = [];
const presets = [];
// Snakes and Ladders: the jumps per game, and per team where it stands.
const jumpsByGame = {};
const race = {};   // teamId -> { tile, done: Set, rb, used, movedAt }
const raceOf = (teamId) => (race[teamId] ??= { tile: 0, done: new Set(), rb: 0, used: 0, movedAt: null });

function tileFromPayload(gameId, row, col, p, libraryId = null) {
  return {
    id: uid(), row, col, position: pos(row, col),
    name: p.name, icon: p.icon || null,
    required_evidence: p.amount ?? null,
    options: (p.options ?? []).map((o) => ({
      id: uid(), label: o.label, points: o.points ?? 1, grp: o.grp ?? null, max_times: o.maxTimes ?? null,
    })),
    description: p.description ?? null,
    completion: p.rule ?? 'points', per_set: p.perSet ?? null,
    library_id: p.libraryId ?? libraryId, claimed: false,
    // As the wrapper and the trigger do: the payload's list if it has one,
    // else the catalogue entry's (only_from.sql).
    drop_from: 'dropFrom' in p ? [...p.dropFrom]
      : [...(library.find((e) => e.id === (p.libraryId ?? libraryId))?.drop_from ?? [])],
  };
}

const fromLibrary = (entry, row, col) => ({
  id: uid(), row, col, position: pos(row, col),
  name: entry.name, icon: entry.icon, required_evidence: entry.required_evidence,
  options: entry.options, description: entry.description, completion: entry.completion,
  per_set: entry.per_set, library_id: entry.id, claimed: false,
  drop_from: [...(entry.drop_from ?? [])],
});

function addGame({ name, mode, grid, status, teamNames, startsAt = null, endsAt = null, fill = 0 }) {
  const id = uid();
  games.unshift({
    id, name, mode, grid_size: grid, status, is_featured: false,
    starts_at: startsAt, ends_at: endsAt, ended_reason: null, winner_team_id: null,
    fleet: mode === 'battleships' ? [5, 4, 3, 3, 2] : [],
    max_active_tiles: mode === 'battleships' ? 3 : 1,
    line_bonus: 0, remind_minutes: null,
    // Every game row has it (default 50); only Region Bingo reads it.
    region_threshold: 50,
    region_passive: null,
    // Dink on or off (plugin_drops.sql, 6e): off until an organiser turns it on.
    plugin_drops: false,
    // Hidden or not (20261121140000_hidden_games.sql): not, until an organiser says so.
    hidden: false,
    created_at: now(),
  });
  teamNames.forEach((n, i) => teams.push({ id: uid(), game_id: id, name: n, slot: i + 1 }));
  tilesByGame[id] = [];
  let k = 0;
  for (let row = 1; row <= grid && k < fill; row++) {
    for (let col = 1; col <= grid && k < fill; col++) {
      tilesByGame[id].push(fromLibrary(library[k % library.length], row, col));
      k++;
    }
  }
  return id;
}

// A finished battleships game, so the list shows both modes side by side.
const bs = addGame({
  name: 'Battleships V4', mode: 'battleships', grid: 10, status: 'finished',
  teamNames: ['Team Alpha', 'Team Bravo'], fill: 100,
});
games.find((g) => g.id === bs).winner_team_id = teams.find((t) => t.game_id === bs).id;
Object.assign(games.find((g) => g.id === bs), { ended_at: now(), ended_reason: 'won' });

// How it ended, so Game history and a spectator have something to show
// (20261207170000, 20261207190000). Squares in reading order, 0..99. Alpha sank
// all five of Bravo's ships; Bravo sank three of Alpha's.
const BS_END = (() => {
  const [alpha, bravo] = teams.filter((t) => t.game_id === bs);
  return {
    [alpha.id]: {
      fleet: [[11, 12, 13, 14, 15], [28, 38, 48, 58], [45, 55, 65], [70, 71, 72], [97, 98]],
      // Bravo's shots at Alpha.
      hit: [13, 38, 45, 48, 55, 65, 70, 71, 72, 97, 98],
      miss: [0, 4, 9, 18, 22, 27, 31, 33, 36, 41, 50, 52, 57, 61, 63, 67, 77, 81, 84, 89, 92, 94],
    },
    [bravo.id]: {
      fleet: [[0, 10, 20, 30, 40], [7, 8], [23, 24, 25], [59, 69, 79], [83, 84, 85, 86]],
      hit: [0, 7, 8, 10, 20, 23, 24, 25, 30, 40, 59, 69, 79, 83, 84, 85, 86],
      miss: [2, 5, 14, 17, 33, 36, 44, 47, 51, 55, 62, 66, 73, 77, 90, 93, 96, 99],
    },
  };
})();

/**
 * One battleships team's screen at the end, as admin_board_for_team answers
 * it: this team's shots on the enemy board, its own fleet, and the enemy's
 * shots at it.
 */
function bsBoardFor(teamId) {
  const enemy = teams.find((t) => t.game_id === bs && t.id !== teamId);
  const mine = BS_END[teamId];
  const theirs = BS_END[enemy.id];
  const sunkAt = (end, i) => end.fleet.some((s) => s.includes(i) && s.every((c) => end.hit.includes(c)));
  const tiles = tilesOf(bs).map((t) => {
    const i = t.position - 1;
    const result = theirs.hit.includes(i) ? 'hit' : theirs.miss.includes(i) ? 'miss' : null;
    // The game is over, so every tile is revealed (20261207200000); only the
    // ones fired at carry a claim.
    return {
      ...structuredClone(t),
      revealed: true,
      claim_id: result ? `c-${teamId}-${i}` : null, claim_status: result ? 'fired' : null,
      claim_result: result, ship_sunk: result === 'hit' && sunkAt(theirs, i),
      evidence_count: 0, previewed: false, paused: false,
    };
  });
  const tileAt = (i) => tilesOf(bs).find((t) => t.position === i + 1);
  return {
    myShipCells: mine.fleet.flatMap((cells, s) => cells.map((i) => ({
      ship_id: `s-${teamId}-${s}`, team_id: teamId, row: Math.floor(i / 10) + 1, col: (i % 10) + 1,
    }))),
    myFleet: mine.fleet.map((cells, s) => ({
      ship_id: `s-${teamId}-${s}`, team_id: teamId, game_id: bs, size: cells.length, hits: 0, sunk: false,
    })),
    enemyShots: [
      ...mine.hit.map((i) => ({ tile_id: tileAt(i)?.id, result: 'hit', status: 'fired' })),
      ...mine.miss.map((i) => ({ tile_id: tileAt(i)?.id, result: 'miss', status: 'fired' })),
    ],
    tiles,
  };
}

// A bingo being set up: half a card, four teams, one of them still empty.
const bingo = addGame({
  name: 'Clan Bingo — Autumn', mode: 'bingo', grid: 5, status: 'setup',
  teamNames: ['Kandarin', 'Misthalin', 'Asgarnia', 'Morytania'],
  startsAt: inHours(48), endsAt: inHours(48 + 24 * 7), fill: 13,
});
teams.filter((t) => t.game_id === bingo).slice(0, 3).forEach((t, i) => {
  PLAYERS.slice(i * 4, i * 4 + 4).forEach((name, j) => {
    const p = profiles.find((x) => x.display_name === name);
    members.push({ team_id: t.id, profile_id: p.id, role: j === 0 ? 'captain' : 'member' });
  });
});

// A Snakes and Ladders game being set up: the standard board, most squares
// filled, three teams with players.
const snk = addGame({
  name: 'Snakes and Ladders — Winter', mode: 'snakes', grid: 10, status: 'setup',
  teamNames: ['Varrock', 'Falador', 'Ardougne'], startsAt: inHours(30),
});
jumpsByGame[snk] = structuredClone(DEFAULT_JUMPS);
{
  const starts = new Set(DEFAULT_JUMPS.map((j) => j.from));
  let k = 0;
  for (let n = 1; n <= 100; n++) {
    if (starts.has(n) || n % 9 === 0) continue;   // leave a few gaps to fill
    const row = Math.floor((n - 1) / 10) + 1;
    const col = ((n - 1) % 10) + 1;
    tilesByGame[snk].push(fromLibrary(library[k++ % library.length], row, col));
  }
  tilesByGame[snk].push(fromLibrary(library[3], 2, 7));   // a task stranded on 17, a snake head
}
teams.filter((t) => t.game_id === snk).forEach((t, i) => {
  PLAYERS.slice(12 + i * 2, 14 + i * 2).forEach((name, j) => {
    const p = profiles.find((x) => x.display_name === name);
    members.push({ team_id: t.id, profile_id: p.id, role: j === 0 ? 'captain' : 'member' });
  });
});

// Sign-ups for the bingo, and deliberately NONE for the snakes game.
//
// That contrast is the change itself, one game switch apart: Roster opens on a
// three-name shortlist for the bingo, and on every registered account for the
// snakes game, which is how every mode worked before this existed. An event
// filled from Discord has to keep working, so the fallback is not a corner
// case to be tidied away -- it is half of what the picker does.
//
// Everyone already on a bingo team signed up, and three more have not been
// placed yet: shortlist of three, five further accounts behind "Show everyone".
const signups = [];
{
  // Most people register under the name they play under, so the profile's
  // own name is the default. SAME says so out loud, because `undefined` and
  // `null` have to stay tellable apart here: null is a real sign-up with no
  // name on it, which the column allows and the console has to draw.
  const SAME = Symbol('same as the profile');
  const signUp = (gameId, profileId, hoursAgo, rsn = SAME) => signups.push({
    game_id: gameId,
    profile_id: profileId,
    rsn: rsn === SAME
      ? (profiles.find((p) => p.id === profileId)?.display_name ?? null)
      : rsn,
    created_at: new Date(Date.now() - hoursAgo * 3600000).toISOString(),
  });
  members
    .filter((m) => teams.some((t) => t.id === m.team_id && t.game_id === bingo))
    .forEach((m, i) => signUp(bingo, m.profile_id, 72 - i));
  // The three still to be placed stand for the three shapes this column
  // takes, so the Sign-ups list can be looked at rather than reasoned about:
  // a name that matches the profile, one that does not, and none at all.
  const byName = (name) => profiles.find((p) => p.display_name === name).id;
  signUp(bingo, byName('Velma'), 6);
  signUp(bingo, byName('Tbow Tom'), 5, 'Tbow Tommy');
  signUp(bingo, byName('Raid Ronnie'), 4, null);
}

// What an organiser is shown when they ask which names a player goes by.
// Four shapes, so the dialog can be looked at rather than reasoned about: a
// main Wise Old Man found, an alt it never did -- the one the dialog exists
// for -- a name nothing has checked yet, and a player who has told the site
// nothing at all.
const playerAccounts = {};
{
  const since = (days) => new Date(Date.now() - days * 86400000).toISOString();
  const byName = (name) => profiles.find((p) => p.display_name === name).id;

  playerAccounts[byName('Sanchez')] = [
    {
      id: uid(), rsn: 'Sanchez', is_primary: true, label: null,
      created_at: since(90), wom_found: true, last_seen: since(4),
    },
    {
      // A label nobody can write any more, on a row that still shows one.
      id: uid(), rsn: 'Sanchez Alt', is_primary: false, label: 'the slayer alt',
      created_at: since(60), wom_found: false, last_seen: since(11),
    },
    {
      id: uid(), rsn: 'Sanchez HC', is_primary: false, label: null,
      created_at: since(12), wom_found: null, last_seen: null,
    },
  ];
  playerAccounts[byName('Tbow Tom')] = [
    {
      id: uid(), rsn: 'Tbow Tommy', is_primary: true, label: null,
      created_at: since(30), wom_found: true, last_seen: since(2),
    },
  ];
  // Playing under another name, with the player name itself as the alt.
  playerAccounts[byName('Barrows Bart')] = ['IronBartholo', 'Barrows Bart'].map((rsn, i) => ({
    id: uid(), rsn, is_primary: i === 0, label: null,
    created_at: since(50 - i), wom_found: true, last_seen: null,
  }));
  // Raid Ronnie is deliberately absent: the empty state is a real answer.
  // Everybody else plays under the name they registered with, as most do.
  for (const p of profiles) {
    if (p.is_admin || playerAccounts[p.id] || p.display_name === 'Raid Ronnie') continue;
    playerAccounts[p.id] = [{
      id: uid(), rsn: p.display_name, is_primary: true, label: null,
      created_at: since(40), wom_found: true, last_seen: null,
    }];
  }
}

// Territory: the themed tasks as a saved 8x8 board, one per place, so
// "load a template" has something to load. A task for every place, homes
// included -- loading it onto a game skips that game's homes.
presets.push({
  id: uid(), name: 'OSRS themed (template)', grid_size: TASK_GRID,
  squares: Object.keys(THEMED_TASKS).length,
  tiles: Object.entries(THEMED_TASKS).map(([key, [name, icon, need]]) => {
    const position = placePosition(key);
    return {
      id: uid(), row: Math.floor((position - 1) / 10) + 1, col: ((position - 1) % 10) + 1, position,
      name, icon, required_evidence: need, options: [],
      description: `The task for ${placeByKey.get(key).name}.`,
      completion: 'points', per_set: null, library_id: null, claimed: false,
    };
  }),
  created_at: now(), updated_at: now(), created_by_name: 'HS Organiser',
});

// A Territory game being set up: no tasks yet, four teams with players.
const terr = addGame({
  name: 'Conquest of Gielinor', mode: 'territory', grid: TASK_GRID, status: 'setup',
  teamNames: ['Lumby Lads', 'Ardy Knights', 'Canifis Howlers', 'Hosidius Harvest'],
  startsAt: inHours(24), endsAt: inHours(24 + 24 * 7),
});
teams.filter((t) => t.game_id === terr).forEach((t, i) => {
  PLAYERS.slice(i * 3, i * 3 + 3).forEach((name, j) => {
    const p = profiles.find((x) => x.display_name === name);
    members.push({ team_id: t.id, profile_id: p.id, role: j === 0 ? 'captain' : 'member' });
  });
});

// A Region Bingo being set up: eight of the eleven regions have tiles, with
// points already varied, and the third team has players but no captain -- so
// the checklist has both of this mode's own refusals to show.
const regionGame = addGame({
  name: 'Region Bingo — Leagues', mode: 'regions', grid: 10, status: 'setup',
  teamNames: ['Lumby Lads', 'Port Sarim Pirates', 'Canifis Howlers'],
  startsAt: inHours(36), endsAt: inHours(36 + 24 * 5),
});
{
  const counts = [3, 4, 2, 3, 2, 4, 3, 2];   // Misthalin .. Karamja; the last three empty
  let k = 20;
  counts.forEach((n, i) => {
    squaresOf(REGIONS[i].key).slice(0, n).forEach((position, j) => {
      const tile = fromLibrary(library[k++ % library.length], Math.floor((position - 1) / 10) + 1, ((position - 1) % 10) + 1);
      tile.worth = 1 + ((i + j * 3) % 5) * (j === 0 ? 1 : 2);
      if (j === 1 && i < 4) Object.assign(tile, { name: ['4M Cooking XP', 'Earn 80 EHB', '1M Fishing XP', '2M Woodcutting XP'][i], icon: ['cooking_skill', 'slayer_helmet', 'fishing_skill', 'woodcutting_skill'][i] });
      if (i === 5 && j < 3) Object.assign(tile, { name: `${[50, 200, 600][j]}M in loot`, icon: 'coins', completion: 'value', options: [], required_evidence: [500, 2000, 6000][j] });
      tilesByGame[regionGame].push(tile);
    });
  });
}
teams.filter((t) => t.game_id === regionGame).forEach((t, i) => {
  PLAYERS.slice(8 + i * 3, 11 + i * 3).forEach((name, j) => {
    const p = profiles.find((x) => x.display_name === name);
    members.push({ team_id: t.id, profile_id: p.id, role: j === 0 && i < 2 ? 'captain' : 'member' });
  });
});

// And one already running, for the Track pane.
const live = addGame({
  name: 'Snakes and Ladders — Live', mode: 'snakes', grid: 10, status: 'active',
  teamNames: ['Lumbridge', 'Draynor', 'Al Kharid', 'Edgeville'],
});
jumpsByGame[live] = structuredClone(DEFAULT_JUMPS);
{
  const starts = new Set(DEFAULT_JUMPS.map((j) => j.from));
  let k = 5;
  for (let n = 1; n <= 100; n++) {
    if (starts.has(n)) continue;
    tilesByGame[live].push(fromLibrary(library[k++ % library.length], Math.floor((n - 1) / 10) + 1, ((n - 1) % 10) + 1));
  }
  const at = [[34, [2, 3, 5, 14, 15, 31, 34], 1], [22, [3, 14, 22], 0], [8, [1, 2, 3, 6, 8], 2], [0, [], 0]];
  teams.filter((t) => t.game_id === live).forEach((t, i) => {
    const [tile, done, rb] = at[i];
    Object.assign(raceOf(t.id), { tile, done: new Set(done), rb, movedAt: now() });
    const p = profiles.find((x) => x.display_name === PLAYERS[i]);
    members.push({ team_id: t.id, profile_id: p.id, role: 'captain' });
  });
}

/**
 * A challenge in flight, so Track's ladder and entries have something to draw.
 *
 * Only the game row and its teams live here. The setup row, the entrants and
 * the Wise Old Man link are the harness's fixture (preview/admin-main.jsx),
 * because challenge_setup is not one of this stub's tables -- the console
 * reads it through challenge_list, which stub-supabase.js answers.
 *
 * grid 0 on purpose: a challenge has no board, and a grid of 1 would have
 * adminGameReadiness reporting the Games list one tile short forever.
 */
const ch = addGame({
  name: 'BOTW — Zulrah', mode: 'challenge', grid: 0, status: 'active',
  teamNames: ['The Crimson Tide', 'Wise Old Men'],
  endsAt: inHours(72),
});

/**
 * A solo challenge nobody has entered yet: the Games list row that used to
 * say "no teams · needs two teams". Its setup row is in admin-main.jsx.
 */
const soloCh = addGame({
  name: 'Boss of the Week', mode: 'challenge', grid: 0, status: 'setup',
  teamNames: [], endsAt: inHours(24 * 7),
});

/**
 * The two board events the App harness hangs its sign-up fixture on.
 *
 * It has to be the real ids: a sign-up row for a game this stub has never
 * heard of draws a card on Home that opens on "No game yet", because
 * board_for_me above answers from these same tables.
 */
export const previewBoardGames = {
  bingo, snakes: snk, territory: terr, regions: regionGame, battleships: bs, challenge: ch,
};

/** The ids the harness needs to hang its challenge fixture on. */
export const previewChallenge = {
  gameId: ch,
  teams: teams.filter((t) => t.game_id === ch).map(({ id, name }) => ({ id, name })),
  soloGameId: soloCh,
};

// ---- helpers --------------------------------------------------------------

const game = (id) => games.find((g) => g.id === id);
const teamsOf = (id) => teams.filter((t) => t.game_id === id);
const tilesOf = (id) => (tilesByGame[id] ??= []);
const isBingo = (g) => g?.mode === 'bingo';
const isSnakes = (g) => g?.mode === 'snakes';
const isTerritory = (g) => g?.mode === 'territory';
const isRegions = (g) => g?.mode === 'regions';
const startsOf = (id) => new Set((jumpsByGame[id] ?? []).map((j) => Number(j.from)));
// Territory: the squares of the teams' homes, which need no task. The
// suggested homes by slot, as the console shows them.
const homeSquaresOf = (id) => (isTerritory(game(id))
  ? new Set([...teamHomes(teamsOf(id)).values()].map(placePosition))
  : new Set());
// The squares that need no task, in whichever mode.
const skippedOf = (id) => new Set([...startsOf(id), ...homeSquaresOf(id)]);
// Region Bingo: the last square belongs to no region, so the deal skips it.
// Only the deal: as on the server, a tile can still be put or moved there by
// hand, and it is start_game that refuses it.

/**
 * Hand a territory game's board to the player harness (/preview-territory.html)
 * through this browser's storage, so a board built here is the one played
 * there. The most recently changed territory game wins.
 */
function syncTerritory(gameId) {
  const g = game(gameId);
  if (!isTerritory(g)) return;
  const tiles = tilesOf(gameId);
  const homes = teamHomes(teamsOf(gameId));
  writeBoard(tiles.length
    ? {
      name: g.name,
      savedAt: now(),
      tiles: tiles.map(({ position, name, icon, required_evidence }) => ({ position, name, icon, required_evidence })),
      teams: [...teamsOf(gameId)].sort((a, b) => a.slot - b.slot)
        .map((t) => ({ name: t.name, slot: t.slot, home: homes.get(t.id) })),
    }
    : null);
}

const teamNameOf = (id) => teams.find((t) => t.id === id)?.name ?? 'A team';

/** admin_set_territory_homes: { teamId: placeKey }, refused if it walls land off. */
export function adminSetTerritoryHomes(gameId, picked) {
  const g = game(gameId);
  if (!isTerritory(g)) return fail('Only a Territory game has homes');
  if (g.status !== 'setup' && g.status !== 'placement') return fail('Homes are fixed once the game has started');
  const homes = teamHomes(teamsOf(gameId).map((t) => ({ ...t, home: picked[t.id] ?? t.home })));
  const problem = homesProblem(homes, teamNameOf);
  if (problem) return fail(problem);
  for (const t of teamsOf(gameId)) t.home = homes.get(t.id);
  syncTerritory(gameId);
  return wait(homes.size);
}

/**
 * territory_standings. Nothing is ever captured in the console's harness, so
 * every team holds its home and nothing else.
 */
export function territoryStandings(gameId) {
  const list = teamsOf(gameId);
  const owners = new Map([...teamHomes(list)].map(([teamId, place]) => [place, teamId]));
  return wait(standings(list, owners, []).map((r) => ({
    ...r, team_name: teamNameOf(r.team_id), place: null,
  })));
}

function removeTeam(teamId) {
  const i = teams.findIndex((t) => t.id === teamId);
  if (i >= 0) teams.splice(i, 1);
  for (let j = members.length - 1; j >= 0; j--) if (members[j].team_id === teamId) members.splice(j, 1);
}

// ---- the table reads Admin.jsx makes directly ------------------------------

const TABLES = {
  games: () => games,
  teams: () => [...teams].sort((a, b) => a.slot - b.slot),
  profiles: () => [...profiles].sort((a, b) => a.display_name.localeCompare(b.display_name)),
  team_members: () => members,
};

/**
 * Canned rows for a table, in place of the console's seeded ones. The login
 * harness (login-main.jsx) uses it to put events on the front page.
 */
export const tableFixtures = {};

/**
 * `supabase.from(t).select(...).order(...)`, resolved straight from memory.
 * `in`, `eq` and `limit` are honoured because the login page's list depends
 * on them; `order` stays a no-op, as the console never needed more. `eq`
 * passes a row that has no such column, as the database's default would.
 */
export function adminFrom(table) {
  const filters = [];
  let max = Infinity;
  const rowsNow = () => {
    const rows = tableFixtures[table] ?? TABLES[table]?.() ?? [];
    return structuredClone(rows.filter((r) => filters.every((f) => f(r))).slice(0, max));
  };
  const q = {
    select: () => q, order: () => q,
    eq: (col, value) => { filters.push((r) => !(col in r) || r[col] === value); return q; },
    in: (col, values) => { filters.push((r) => values.includes(r[col])); return q; },
    limit: (n) => { max = n; return q; },
    // PostgREST's one-row forms. Added for the App harness (app-main.jsx),
    // which boots the real App: it reads its own profile row this way, and a
    // builder without them fails inside an effect rather than at the call.
    maybeSingle: () => Promise.resolve({ data: rowsNow()[0] ?? null, error: null }),
    single: () => {
      const row = rowsNow()[0] ?? null;
      return Promise.resolve(row
        ? { data: row, error: null }
        : { data: null, error: { message: 'no rows' } });
    },
    then: (resolve) => {
      const rows = tableFixtures[table] ?? TABLES[table]?.() ?? [];
      const data = rows.filter((r) => filters.every((f) => f(r))).slice(0, max);
      return resolve({ data: structuredClone(data), error: null });
    },
  };
  return q;
}

/** RPCs the Track pane calls through `supabase.rpc`. */
export const adminRpc = {
  /**
   * The one call every mode's board comes through, so the App harness can open
   * a game at all rather than stopping at "stub: no board_for_me".
   *
   * `memberships` is always empty, which is not a shortcut: the App harness
   * signs in as an id no seeded profile has, so nobody here is on a team, and
   * a game opened from Home lands on the waiting-and-sign-up screen. That is
   * the screen this answer exists to reach. Only what useGame reads off the
   * top -- the game row, its teams, the card -- is filled in; everything else
   * it defaults, and a mode that needs more than that is not clickable here.
   */
  board_for_me: ({ p_game_id }) => {
    const g = game(p_game_id);
    return !g ? null : {
      game: structuredClone(g),
      teams: teamsOf(p_game_id).map(({ id, name, slot }) => ({ id, name, slot })),
      memberships: [],
      tiles: structuredClone(tilesOf(p_game_id)),
    };
  },
  /**
   * A team's screen, read only: the organiser's "View as team", and since
   * 20261207190000 anybody's look at a finished game. A spectator gets no
   * screenshots and is always a member; the stub answers every caller that
   * way, which is the spectator's answer. Battleships V4 is filled in to the
   * end; any other game is its card with nothing on it.
   */
  admin_board_for_team: ({ p_game_id, p_team_id }) => {
    const g = game(p_game_id);
    if (!g) return null;
    const ts = teamsOf(p_game_id);
    const filled = p_game_id === bs ? bsBoardFor(p_team_id) : {};
    const scores = p_game_id === bs ? ts.map((t) => {
      const enemy = ts.find((x) => x.id !== t.id);
      const e = BS_END[enemy.id];
      return {
        team_id: t.id, team_name: t.name, hits: e.hit.length,
        ships_sunk: e.fleet.filter((s) => s.every((c) => e.hit.includes(c))).length,
      };
    }) : [];
    return {
      game: structuredClone(g),
      teams: ts.map(({ id, name, slot }) => ({ id, name, slot })),
      memberships: [{ team_id: p_team_id, role: 'member' }],
      tiles: structuredClone(tilesOf(p_game_id)),
      evidence: [],
      events: [],
      scores,
      ...filled,
    };
  },
  /** The call the page makes since 20261225140000: always the whole board here. */
  board_if_new: ({ p_game_id, p_team_id }) => {
    const board = p_team_id
      ? adminRpc.admin_board_for_team({ p_game_id, p_team_id }) : adminRpc.board_for_me({ p_game_id });
    const { tiles = [], ...parts } = board ?? {};
    return { have: { stub: String(Math.random()) }, parts, tiles };
  },
  /**
   * Game history: the finished battleships, as game_history() returns it.
   * The App harness signs in as nobody on a team, so it is somebody else's
   * game -- the spectator's way in.
   */
  game_history: () => {
    const g = game(bs);
    const ts = teamsOf(bs);
    return [{
      game_id: g.id, name: g.name, mode: g.mode, starts_at: null, ended_at: g.ended_at,
      created_at: g.created_at, winner_id: g.winner_team_id, my_id: null, out_of: 5, board_size: 10,
      unreadable: false,
      standings: ts.map((t, i) => {
        const enemy = BS_END[ts.find((x) => x.id !== t.id).id];
        // Every tile of this board, and whether the other side uncovered it
        // (20261207200000): here, the squares it fired at.
        const own = BS_END[t.id];
        const fired = new Set([...own.hit, ...own.miss]);
        const art = tilesOf(bs).map((tile) => ({
          i: tile.position - 1, icon: tile.icon ?? null, name: tile.name, seen: fired.has(tile.position - 1),
        })).sort((a, b) => a.i - b.i);
        return {
          id: t.id, name: t.name, place: i + 1, players: 0,
          score: enemy.fleet.filter((s) => s.every((c) => enemy.hit.includes(c))).length,
          ...own,
          art,
        };
      }),
    }];
  },
  admin_tile_progress: ({ p_game_id }) => teamsOf(p_game_id).flatMap((t) => tilesOf(p_game_id).map((tile) => ({
    team_id: t.id, team_name: t.name, tile_id: tile.id, position: tile.position,
    tile_name: tile.name, required_evidence: tile.required_evidence ?? 1,
    claim_id: null, status: null, result: null,
    evidence_count: 0, evidence_points: 0, option_count: tile.options.length, completion: tile.completion,
  }))),
  bingo_standings: ({ p_game_id }) => teamsOf(p_game_id).map((t, i) => ({
    team_id: t.id, team_name: t.name, slot: t.slot, tiles_completed: 0,
    tiles_total: tilesOf(p_game_id).length, last_completed_at: null, completed_tile_ids: [], place: i + 1,
  })),
};

// ---- games ---------------------------------------------------------------

export const adminCreateGame = (name, a, b) =>
  wait(addGame({ name, mode: 'battleships', grid: 10, status: 'setup', teamNames: [a, b] }));

export function adminNewGame({ name, mode, teams: names, gridSize = 10, endsAt = null }) {
  if (mode === 'battleships') return adminCreateGame(name, names[0], names[1]);
  if (mode === 'territory') {
    if (!names.length) return fail('Territory needs at least one team');
    if (names.length > 6) return fail('Territory has six homes, so at most six teams');
    if (endsAt && Date.parse(endsAt) <= Date.now()) return fail('The end time is in the past');
    // Starts with no tasks: the organiser deals, loads or picks them.
    return wait(addGame({ name, mode, grid: TASK_GRID, status: 'setup', teamNames: names, endsAt }));
  }
  if (mode === 'regions') {
    // Always the 10x10 card the regions are cut from, whatever was asked.
    if (!names.length) return fail('Region Bingo needs at least one team');
    if (endsAt && Date.parse(endsAt) <= Date.now()) return fail('The end time is in the past');
    return wait(addGame({ name, mode, grid: 10, status: 'setup', teamNames: names, endsAt }));
  }
  if (mode === 'snakes') {
    if (!names.length) return fail('Snakes and Ladders needs at least one team');
    if (endsAt) return fail('Snakes and Ladders has no end time — it ends when a team finishes tile 100');
    return wait(addGame({ name, mode, grid: 10, status: 'setup', teamNames: names }));
  }
  if (!names.length) return fail('A bingo needs at least one team');
  if (gridSize < 3 || gridSize > 10) return fail('A bingo card is 3×3 to 10×10');
  if (endsAt && Date.parse(endsAt) <= Date.now()) return fail('The end time is in the past');
  return wait(addGame({ name, mode, grid: gridSize, status: 'setup', teamNames: names, endsAt }));
}

export function adminDeleteGame(id) {
  const i = games.findIndex((g) => g.id === id);
  // A challenge with a competition and its code asks WOM to delete it too,
  // the way admin_delete_game does since 20261221130000.
  if (i >= 0) womAsk(id, games[i].name);
  if (i >= 0) games.splice(i, 1);
  teamsOf(id).forEach((t) => removeTeam(t.id));
  delete tilesByGame[id];
  return wait(null);
}

export function adminSetFeaturedGame(id) {
  games.forEach((g) => { g.is_featured = g.id === id; });
  return wait(null);
}

export function adminOpenPlacement(id) {
  const g = game(id);
  if (g.status !== 'setup') return fail(`Game is already ${g.status}`);
  g.status = 'placement';
  return wait(null);
}

export function adminSetStartTime(id, iso) { game(id).starts_at = iso; return wait(null); }

export function adminSetEndTime(id, iso) {
  if (iso && Date.parse(iso) <= Date.now()) {
    return fail('The end time is in the past — use "End game now" to end it');
  }
  game(id).ends_at = iso;
  return wait(null);
}

export function startGame(id) {
  const g = game(id);
  const ts = teamsOf(id);
  const need = g.grid_size * g.grid_size;
  if (isSnakes(g)) {
    const starts = startsOf(id);
    const missing = [];
    for (let n = 1; n <= 100; n++) {
      if (!starts.has(n) && !tilesOf(id).some((t) => t.position === n)) missing.push(n);
    }
    if (missing.length) {
      return fail(`Game needs a tile on every square except snake heads and ladder bottoms — ${missing.length} missing (${missing.join(', ')})`);
    }
    const empty = ts.find((t) => !members.some((m) => m.team_id === t.id));
    if (!ts.length) return fail('Game needs at least one team before it can start');
    if (empty) return fail(`${empty.name} has no players yet — add them in the roster`);
  } else if (isTerritory(g)) {
    const homes = homeSquaresOf(id);
    const missing = cardSquares(g.grid_size)
      .filter((n) => !homes.has(n) && !tilesOf(id).some((t) => t.position === n));
    if (missing.length) {
      return fail(`Every place but the homes needs a task — ${missing.length} still have none`);
    }
    const problem = homesProblem(teamHomes(ts), teamNameOf);
    if (problem) return fail(problem);
    if (!ts.length) return fail('Territory needs at least one team');
    const empty = ts.find((t) => !members.some((m) => m.team_id === t.id));
    if (empty) return fail(`${empty.name} has no players yet — add them in the roster`);
    if (g.ends_at && Date.parse(g.ends_at) <= Date.now()) return fail('The end time has already passed');
  } else if (isRegions(g)) {
    // regions_start_problem's three, in its order and its words.
    const problem = regionsStartProblem(id);
    if (problem) return fail(problem);
    if (!ts.length) return fail('Game needs at least one team before it can start');
    const empty = ts.find((t) => !members.some((m) => m.team_id === t.id));
    if (empty) return fail(`${empty.name} has no players yet — add them in the roster`);
    if (g.ends_at && Date.parse(g.ends_at) <= Date.now()) {
      return fail('The end time has already passed — move it or clear it first');
    }
  } else if (tilesOf(id).length !== need) {
    return fail(`The board has ${tilesOf(id).length} of ${need} tiles`);
  }
  if (isSnakes(g) || isTerritory(g) || isRegions(g)) {
    // checked above
  } else if (isBingo(g)) {
    if (!ts.length) return fail('A bingo needs at least one team');
    const empty = ts.find((t) => !members.some((m) => m.team_id === t.id));
    if (empty) return fail(`${empty.name} has no players yet — add them in the roster`);
    if (g.ends_at && Date.parse(g.ends_at) <= Date.now()) return fail('The end time has already passed');
  } else if (g.status !== 'placement') {
    return fail('Open preparation first');
  }
  g.status = 'active';
  g.started_at = now();
  return wait(null);
}

export function adminEndGame(id) {
  const g = game(id);
  if (g.status !== 'active') return fail('Only a running game can be ended');
  if (isRegions(g)) {
    // Most points wins; nobody scored, nobody wins.
    const top = regionsRows(id)[0];
    Object.assign(g, {
      status: 'finished',
      ended_reason: g.ends_at && Date.parse(g.ends_at) <= Date.now() ? 'time_up' : 'admin',
      winner_team_id: top && top.points > 0 ? top.team_id : null,
      ended_at: now(),
    });
    return wait(null);
  }
  Object.assign(g, { status: 'finished', ended_reason: 'admin', winner_team_id: null, ended_at: now() });
  return wait(null);
}

export function adminResetGame(id) {
  Object.assign(game(id), { status: 'placement', winner_team_id: null, ended_reason: null });
  teamsOf(id).forEach((t) => { race[t.id] = undefined; });
  return wait(null);
}

export const adminGameReadiness = () => wait(games.map((g) => ({
  game_id: g.id,
  tile_count: tilesOf(g.id).filter((t) => !homeSquaresOf(g.id).has(t.position)).length,
  tiles_needed: g.grid_size * g.grid_size - homeSquaresOf(g.id).size,

  teams_with_full_fleet: 0, webhook_count: webhooks.filter((w) => w.game_id === g.id).length,
})));

// ---- teams and roster -------------------------------------------------------

export function adminAddTeam(gameId, name) {
  const ts = teamsOf(gameId);
  if (ts.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
    return fail(`There is already a team called ${name}`);
  }
  teams.push({ id: uid(), game_id: gameId, name, slot: Math.max(0, ...ts.map((t) => t.slot)) + 1 });
  return wait(null);
}

export function adminDeleteTeam(teamId) { removeTeam(teamId); return wait(null); }

export function renameTeam(teamId, name) {
  teams.find((t) => t.id === teamId).name = name;
  return wait(null);
}

export function adminSetMember(teamId, profileId, role) {
  const m = members.find((x) => x.team_id === teamId && x.profile_id === profileId);
  if (m) m.role = role;
  else members.push({ team_id: teamId, profile_id: profileId, role });
  return wait(null);
}

/**
 * Who put their hand up for this event, and whether each is on a team yet --
 * the shortlist the Roster picker opens on. Mirrors admin_game_signups: oldest
 * first, and `rostered` worked out against THIS game's teams, so somebody on a
 * team in another game still counts as unplaced here.
 */
export const adminGameSignups = (gameId) => wait(
  signups
    .filter((s) => s.game_id === gameId)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((s) => ({
      profile_id: s.profile_id,
      display_name: profiles.find((p) => p.id === s.profile_id)?.display_name ?? 'unknown',
      rsn: s.rsn,
      created_at: s.created_at,
      rostered: members.some((m) => m.profile_id === s.profile_id
        && teams.some((t) => t.id === m.team_id && t.game_id === gameId)),
    }))
);

/**
 * Mirrors admin_profile_accounts. The four players below stand for the four
 * things this list can say: a main that WOM found, an alt it never did (the
 * one worth opening the dialog for), a name nothing has checked yet, and a
 * player who has told the site nothing at all.
 */
export function adminProfileAccounts(profileId) {
  return wait(playerAccounts[profileId] ?? []);
}

/** Mirrors adminAllProfileAccounts: the same fixtures, flattened, names only. */
export function adminAllProfileAccounts() {
  return wait(Object.entries(playerAccounts).flatMap(([profileId, rows]) =>
    rows.map((a) => ({
      profile_id: profileId, rsn: a.rsn, is_primary: a.is_primary, created_at: a.created_at,
    }))));
}

/**
 * Mirrors admin_game_signup_remove: the sign-up row and nothing else. A
 * rostered player loses their place in this list and keeps their team, which
 * is the case the confirm dialog is worded for and so the one worth being
 * able to click through here.
 */
export function adminGameSignupRemove(gameId, profileId) {
  const i = signups.findIndex((s) => s.game_id === gameId && s.profile_id === profileId);
  if (i >= 0) signups.splice(i, 1);
  return wait(null);
}

export function adminRemoveMember(teamId, profileId) {
  const i = members.findIndex((x) => x.team_id === teamId && x.profile_id === profileId);
  if (i >= 0) members.splice(i, 1);
  return wait(null);
}

// ---- the board -------------------------------------------------------------

// Without `worth`, as admin_list_tiles answers: the points come beside the
// tiles (admin_tile_worths), and a console that read them off the row would
// work here and nowhere else.
// With `drop_from` on every row, as lib/supabase.js hands them over once it
// has read the lists beside them.
export const adminListTiles = (id) => wait(structuredClone(tilesOf(id))
  .map(({ worth: _worth, ...t }) => ({ ...t, drop_from: t.drop_from ?? [] })));

export function adminSetTile(gameId, row, col, payload) {
  const list = tilesOf(gameId);
  const i = list.findIndex((t) => t.row === row && t.col === col);
  const tile = tileFromPayload(gameId, row, col, payload);
  // admin_set_tile updates a filled square in place and leaves its worth
  // alone, so a replaced tile keeps the square's points.
  if (i >= 0 && list[i].worth != null) tile.worth = list[i].worth;
  // And its "Only from", unless the payload brings one or the square now
  // comes from another catalogue entry.
  if (i >= 0 && !('dropFrom' in payload) && list[i].library_id === tile.library_id) {
    tile.drop_from = list[i].drop_from ?? [];
  }
  if (i >= 0) list[i] = tile; else list.push(tile);
  syncTerritory(gameId);
  return wait(tile.id);
}

export function adminSwapTiles(gameId, from, to) {
  const list = tilesOf(gameId);
  const a = list.find((t) => t.row === from.row && t.col === from.col);
  const b = list.find((t) => t.row === to.row && t.col === to.col);
  if (!a) return fail('There is no tile on that square');
  if (skippedOf(gameId).has(pos(to.row, to.col))) return fail('That square needs no task');
  Object.assign(a, { row: to.row, col: to.col, position: pos(to.row, to.col) });
  if (b) Object.assign(b, { row: from.row, col: from.col, position: pos(from.row, from.col) });
  syncTerritory(gameId);
  return wait({ moved: a.name, swapped: b?.name ?? null, changed: b ? 2 : 1 });
}

export function adminClearTile(gameId, row, col) {
  const list = tilesOf(gameId);
  const i = list.findIndex((t) => t.row === row && t.col === col);
  if (i >= 0) list.splice(i, 1);
  syncTerritory(gameId);
  return wait(null);
}

export function adminClearBoard(gameId) {
  const n = tilesOf(gameId).length;
  tilesByGame[gameId] = [];
  syncTerritory(gameId);
  return wait(n);
}

export function adminAutofillBoard(gameId) {
  const g = game(gameId);
  // Region Bingo: tasks go in region by region, never dealt (20261116150000).
  if (isRegions(g)) return wait({ filled: 0, empty: 0, pool: library.length, similar: 0 });
  const list = tilesOf(gameId);
  const used = new Set(list.map((t) => t.library_id));
  const pool = library.filter((e) => !used.has(e.id)).sort(() => Math.random() - .5);
  let empty = 0;
  let filled = 0;
  for (let row = 1; row <= g.grid_size; row++) {
    for (let col = 1; col <= g.grid_size; col++) {
      if (list.some((t) => t.row === row && t.col === col)) continue;
      if (skippedOf(gameId).has(pos(row, col))) continue;   // snake heads, ladder feet, homes
      empty++;
      const entry = pool.shift();
      if (entry) { list.push(fromLibrary(entry, row, col)); filled++; }
    }
  }
  syncTerritory(gameId);
  return wait({ filled, empty, pool: filled + pool.length, similar: 0 });
}

export function adminShuffleBoard(gameId) {
  const list = tilesOf(gameId);
  const spots = list.map((t) => [t.row, t.col]).sort(() => Math.random() - .5);
  let moved = 0;
  list.forEach((t, i) => {
    const [row, col] = spots[i];
    if (row !== t.row || col !== t.col) moved++;
    Object.assign(t, { row, col, position: pos(row, col) });
  });
  syncTerritory(gameId);
  return wait({ moved, tiles: list.length });
}

export const adminListBoardPresets = () => wait(presets.map(({ tiles, ...p }) => p));

export function adminSaveBoardPreset(gameId, name) {
  const g = game(gameId);
  const existing = presets.find((p) => p.name === name);
  const snap = structuredClone(tilesOf(gameId));
  const regions = isRegions(g);
  if (existing) Object.assign(existing, { tiles: snap, squares: snap.length, grid_size: g.grid_size, regions, updated_at: now() });
  else presets.unshift({ id: uid(), name, grid_size: g.grid_size, squares: snap.length, tiles: snap, regions,
                         created_at: now(), updated_at: now(), created_by_name: 'HS Organiser' });
  return wait({ name, squares: snap.length });
}

export function adminApplyBoardPreset(gameId, presetId) {
  const p = presets.find((x) => x.id === presetId);
  if (p.regions && !isRegions(game(gameId))) {
    return fail('That is a Region Bingo board — it only loads into a Region Bingo game');
  }
  if (!p.regions && isRegions(game(gameId))) {
    return fail('That board is a card, not a Region Bingo board — build a region game on its map');
  }
  if (p.grid_size !== game(gameId).grid_size) {
    return fail(`That board is ${p.grid_size}×${p.grid_size}; this game is not`);
  }
  // Nothing lands on a home: a template made for other homes leaves that
  // place's task out rather than putting it where nobody can play it.
  const homes = homeSquaresOf(gameId);
  const placed = structuredClone(p.tiles).filter((t) => !homes.has(t.position)).map((t) => ({ ...t, id: uid() }));
  tilesByGame[gameId] = placed;
  syncTerritory(gameId);
  return wait({ name: p.name, placed: placed.length });
}

export function adminDeleteBoardPreset(id) {
  presets.splice(presets.findIndex((p) => p.id === id), 1);
  return wait(null);
}

export const adminTestTile = () => fail('Test submit needs the database — not available in the harness.');

// ---- Region Bingo ------------------------------------------------------------
// The organiser's half. Nobody plays in this harness, so no region is ever
// opened and every team stands on nothing: the standings are what a game
// looks like the moment it starts, and that is all Track can show here.

function regionsStartProblem(gameId) {
  const list = tilesOf(gameId);
  if (list.some((t) => t.position > LAST_SQUARE)) return 'A tile sits past Varlamore’s last square, in no region — clear it first';
  const filled = new Set(list.map((t) => regionAt(t.position)).filter(Boolean));
  const empty = REGIONS.filter((r) => !filled.has(r.key)).map((r) => r.name);
  if (empty.length) return `Every region needs at least one tile. Still empty: ${empty.join(', ')}`;
  const leaderless = [...teamsOf(gameId)].sort((a, b) => a.slot - b.slot)
    .filter((t) => !members.some((m) => m.team_id === t.id && m.role === 'captain'));
  if (leaderless.length) {
    return `${leaderless.map((t) => t.name).join(' and ')}`
      + `${leaderless.length === 1 ? ' needs a captain' : ' each need a captain'}`
      + ' — the captain picks the first region. Set one in the roster';
  }
  return null;
}

function regionsRows(gameId) {
  return [...teamsOf(gameId)]
    .sort((a, b) => a.slot - b.slot)
    .map((t, i) => ({
      team_id: t.id, team_name: t.name, slot: t.slot, points: 0, tiles_completed: 0,
      last_completed_at: null, regions_open: [], regions_complete: [], picks: 0,
      needs_start: true, place: i + 1,
    }));
}

export const regionsStandings = counted('regions_standings', (gameId) => wait(regionsRows(gameId)));

function regionsSetupOnly(gameId, what) {
  const g = game(gameId);
  if (!g) return 'No such game';
  if (!isRegions(g)) return what === 'line' ? 'Only a Region Bingo has a region threshold' : 'Only Region Bingo tiles have points';
  if (g.status !== 'setup' && g.status !== 'placement') {
    return what === 'line' ? 'The threshold is fixed once the game has started' : 'Points are fixed once the game has started';
  }
  return null;
}

export function adminSetRegionThreshold(gameId, threshold) {
  const refused = regionsSetupOnly(gameId, 'line');
  if (refused) return fail(refused);
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > 100) {
    return fail('The threshold is a percentage from 1 to 100');
  }
  game(gameId).region_threshold = threshold;
  return wait(null);
}

export function adminSetRegionPassive(gameId, region) {
  const g = game(gameId);
  if (g.status !== 'setup' && g.status !== 'placement') {
    return fail('The region open to everyone is fixed once the game has started');
  }
  g.region_passive = region;
  return wait(null);
}

export function adminSetPluginDrops(gameId, on) {
  const g = game(gameId);
  if (on && !isRegions(g)) return fail('Drops from Dink are for Region Bingo only, for now');
  g.plugin_drops = Boolean(on);
  return wait(on);
}

export function adminSetGameHidden(gameId, hidden) {
  const g = game(gameId);
  if (hidden && g.mode === 'challenge') return fail('A challenge cannot be hidden: its list is the only way in');
  g.hidden = Boolean(hidden);
  return wait(hidden);
}

// ---- group fun and hosting (20261225100100 to 20261225100600) ----

export function adminSetLineBonus(gameId, points) { game(gameId).line_bonus = points; return wait(null); }
export function adminSetReminders(gameId, minutes) { game(gameId).remind_minutes = minutes; return wait(null); }

/** Newest first, per game. The harnesses put theirs in here. */
export const announcements = [];
export const listAnnouncements = (ids) => wait(announcements.filter((a) => ids.includes(a.game_id)));
export function adminAnnounce(gameId, message) {
  const id = uid();
  announcements.unshift({
    id, game_id: gameId, created_at: new Date().toISOString(), payload: { message, by_name: 'Boris' },
  });
  return wait(id);
}
export function adminRemoveAnnouncement(id) {
  const i = announcements.findIndex((a) => a.id === id);
  if (i >= 0) announcements.splice(i, 1);
  return wait(null);
}

/** Mirrors admin_deal_signups, without the shuffle: always the smallest team. */
export function adminDealSignups(gameId, again = false) {
  const ts = teamsOf(gameId);
  const mine = (m) => ts.some((t) => t.id === m.team_id);
  const wanted = signups.filter((s) => s.game_id === gameId).map((s) => s.profile_id);
  if (again) {
    for (let i = members.length - 1; i >= 0; i--) {
      const m = members[i];
      if (mine(m) && m.role !== 'captain' && wanted.includes(m.profile_id)) members.splice(i, 1);
    }
  }
  const free = wanted.filter((id) => !members.some((m) => mine(m) && m.profile_id === id));
  for (const id of free) {
    const size = (t) => members.filter((m) => m.team_id === t.id).length;
    const team = [...ts].sort((a, b) => size(a) - size(b))[0];
    members.push({ team_id: team.id, profile_id: id, role: 'member' });
  }
  return wait(free.length);
}

export function adminSetTileWorth(gameId, position, worth) {
  const refused = regionsSetupOnly(gameId, 'worth');
  if (refused) return fail(refused);
  if (!Number.isInteger(worth) || worth < 1 || worth > 100) return fail('A tile is worth 1 to 100 points');
  const tile = tilesOf(gameId).find((t) => t.position === position);
  if (!tile) return fail('There is no tile on that square');
  tile.worth = worth;
  return wait(null);
}

export const adminTileWorths = (gameId) => wait(
  [...tilesOf(gameId)]
    .sort((a, b) => a.position - b.position)
    .map((t) => ({ position: t.position, worth: t.worth ?? 1 }))
);

// Region Bingo's XP tiles: what each counts is kept, the counts are made up.
export function adminSetTileCounter(gameId, tileId, metric, target) {
  const tile = tilesOf(gameId).find((t) => t.id === tileId);
  if (!tile) return fail('No such tile in this game');
  Object.assign(tile, { wom_metric: metric, wom_target: metric ? target : null });
  return wait(null);
}

const lootOn = new Map(); // region -> dink_min, for the one region bingo being set up
export const adminSetRegionLoot = (_gameId, region, shared, min) => {
  if (shared) lootOn.set(region, min); else lootOn.delete(region);
  return wait(null);
};

// The region bingo's competition: `?wom=linked` and `?wom=lost` show the states after the start.
const womState = new URLSearchParams(globalThis.location?.search ?? '').get('wom');
const regionWom = {
  enabled: true, metrics: ['overall', 'ehb'], competition_id: womState === 'linked' ? 171850 : null, has_code: true,
  tried: womState === 'lost', stopped: womState === 'lost' ? 'lost' : null, skipped: womState === 'linked' ? ['shy one'] : [],
  problem: womState === 'lost' ? 'Wise Old Man did not answer. It may have made the competition: look for the game there by name.' : null,
};
export const adminRegionWom = () => wait({ ...regionWom });
export const adminSetRegionWom = (_gameId, enabled, metrics) => {
  Object.assign(regionWom, { enabled, metrics }, enabled ? {} : { competition_id: null });
  return wait({ ...regionWom });
};
export const adminRegionWomRetry = () => {
  Object.assign(regionWom, { stopped: null, tried: false, problem: null, skipped: [] });
  return wait({ ...regionWom });
};

export const adminXpTiles = (gameId) => {
  const ts = teams.filter((t) => t.game_id === gameId);
  const counting = tilesOf(gameId).filter((t) => t.wom_metric);
  return wait({
    tiles: counting.map((t) => ({
      tile_id: t.id, metric: t.wom_metric, target: t.wom_target,
      teams: ts.slice(0, 2).map((team, i) => ({ team_id: team.id, gained: t.wom_target * [0.66, 1.1][i], done: i === 1 })),
    })),
    loot: [...lootOn].map(([region, dink_min]) => ({ region, dink_min, teams: ts.slice(0, 2).map((t, i) => ({ team_id: t.id, total: [1260, 420][i] })) })),
    problems: ts.length ? [{ team_id: ts[0].id, rsn: 'Zezmia', player: 'Zezima', problem: 'Not on the hiscores. Check the spelling.' }] : [],
    no_name: ts.length > 1 ? [{ team_id: ts[1].id, player: 'Nieve' }] : [],
  });
};

// ---- the catalogue -------------------------------------------------------

export const adminListLibrary = () => wait(structuredClone(library)
  .map((e) => ({ ...e, drop_from: e.drop_from ?? [] })));

export function adminSaveLibraryTile(id, p) {
  const row = {
    name: p.name, icon: p.icon || null, description: p.description ?? null,
    required_evidence: p.amount ?? null, completion: p.rule ?? 'points', per_set: p.perSet ?? null,
    options: (p.options ?? []).map((o) => ({ label: o.label, points: o.points ?? 1, grp: o.grp ?? null, max_times: o.maxTimes ?? null })),
    // Without the key the list is left as it is, as on the server.
    ...('dropFrom' in p ? { drop_from: [...p.dropFrom] } : {}),
  };
  if (id) { Object.assign(library.find((e) => e.id === id), row); return wait(id); }
  const entry = { id: uid(), times_used: 0, last_used_at: null, ...row };
  library.unshift(entry);
  return wait(entry.id);
}

export function adminDeleteLibraryTile(id) {
  library.splice(library.findIndex((e) => e.id === id), 1);
  return wait(null);
}

// ---- everything else the console touches -----------------------------------

export const adminListWebhooks = (gameId) => wait(webhooks.filter((w) => w.game_id === gameId));
export function adminSetWebhook(gameId, teamId, url, enabled = true) {
  const w = webhooks.find((x) => x.game_id === gameId && x.team_id === (teamId ?? null));
  if (w) Object.assign(w, { url, enabled });
  else webhooks.push({ id: uid(), game_id: gameId, team_id: teamId ?? null, url, enabled, created_at: now() });
  return wait(null);
}
export function adminDeleteWebhook(id) {
  webhooks.splice(webhooks.findIndex((w) => w.id === id), 1);
  return wait(null);
}

// ---- Snakes and Ladders ------------------------------------------------------
// A sketch of the organiser's controls: positions and completions change the
// way the console expects, but none of snakes_move's rules (skips, bounces,
// chains) run here. That is the SQL's job and the smoke test's.

export const listBoardJumps = (gameId = null) => wait(Object.entries(jumpsByGame)
  .filter(([id]) => !gameId || id === gameId)
  .flatMap(([id, list]) => list.map((j) => ({ game_id: id, from_tile: j.from, to_tile: j.to })))
  .sort((a, b) => a.from_tile - b.from_tile));

export function adminSetSnakes(gameId, list) {
  const g = game(gameId);
  if (g.status !== 'setup' && g.status !== 'placement') return fail('The snakes and ladders are fixed once the game starts');
  const problem = checkJumps(list);
  if (problem) return fail(problem.replace(/\.$/, ''));
  jumpsByGame[gameId] = list.map((j) => ({ from: Number(j.from), to: Number(j.to) }));
  return wait(list.length);
}

function standingsOf(gameId) {
  const g = game(gameId);
  return teamsOf(gameId)
    .map((t) => {
      const r = raceOf(t.id);
      return {
        team_id: t.id, team_name: t.name, slot: t.slot, board_tile: r.tile, board_moved_at: r.movedAt,
        tiles_completed: r.done.size, rollbacks_available: r.rb, rollbacks_used: r.used,
        completed_tiles: [...r.done].sort((a, b) => a - b),
      };
    })
    .sort((a, b) => (Number(g.ended_reason === 'won' && g.winner_team_id === b.team_id)
                    - Number(g.ended_reason === 'won' && g.winner_team_id === a.team_id))
      || b.board_tile - a.board_tile || b.tiles_completed - a.tiles_completed || a.slot - b.slot)
    .map((s, i) => ({ ...s, place: i + 1 }));
}

export const snakesStandings = counted('snakes_standings', (gameId) => wait(standingsOf(gameId)));

const teamGame = (teamId) => game(teams.find((t) => t.id === teamId).game_id);
const nameOf = (teamId) => teams.find((t) => t.id === teamId).name;

function land(teamId, to, kind) {
  const r = raceOf(teamId);
  const from = r.tile;
  const jump = (jumpsByGame[teamGame(teamId).id] ?? []).find((j) => j.from === to);
  r.tile = jump ? jump.to : to;
  r.movedAt = now();
  return { kind, from, landed: to, to: r.tile, jumps: jump ? [{ from: jump.from, to: jump.to }] : [] };
}

export function adminSnakesPunish(teamId) {
  if (teamGame(teamId).status !== 'active') return fail('The game is not running');
  const die = 1 + Math.floor(Math.random() * 6);
  return wait({ ...land(teamId, Math.max(1, raceOf(teamId).tile - die), 'punish'), dice: [die] });
}

export function adminSnakesMove(teamId, tile) {
  const g = teamGame(teamId);
  if (g.status !== 'active') return fail('The game is not running');
  const jump = (jumpsByGame[g.id] ?? []).find((j) => j.from === tile);
  if (jump && jump.to < tile) return fail(`Tile ${tile} is a snake head — pick another tile`);
  if (jump) return fail(`Tile ${tile} is the bottom of a ladder — pick another tile`);
  if (tile < 1 || tile > 100) return fail('Pick a tile from 1 to 100');
  return wait(land(teamId, tile, 'move'));
}

export function adminSnakesGiveRollback(teamId, amount) {
  const r = raceOf(teamId);
  if (teamGame(teamId).status === 'finished') return fail('The game is over');
  if (r.rb + amount < 0) return fail(`${nameOf(teamId)} only has ${r.rb} rollback(s)`);
  r.rb += amount;
  return wait(r.rb);
}

export function adminSnakesCompleteTile(teamId) {
  const g = teamGame(teamId);
  const r = raceOf(teamId);
  if (g.status !== 'active') return fail(`The game is ${g.status} — nothing to complete now`);
  if (r.tile < 1) return fail(`${nameOf(teamId)} has not left Start yet`);
  if (r.done.has(r.tile)) return fail(`${nameOf(teamId)} has already completed tile ${r.tile}`);
  r.done.add(r.tile);
  if (r.tile === 100) Object.assign(g, { status: 'finished', ended_reason: 'won', winner_team_id: teamId, ended_at: now() });
  return wait(uid());
}

export function adminSnakesUncompleteTile(teamId, tile) {
  const g = teamGame(teamId);
  const r = raceOf(teamId);
  if (!r.done.has(tile)) return fail(`${nameOf(teamId)} has not completed tile ${tile}`);
  r.done.delete(tile);
  let reopened = false;
  if (g.status === 'finished' && g.ended_reason === 'won' && g.winner_team_id === teamId && tile === 100) {
    Object.assign(g, { status: 'active', ended_reason: null, winner_team_id: null, ended_at: null });
    reopened = true;
  }
  return wait({ mode: 'snakes', position: tile, game_reopened: reopened, winner_changed: false });
}

export function adminSnakesEndGame(gameId, winnerId) {
  const g = game(gameId);
  if (g.status !== 'active') return fail(`The game is ${g.status} — it is not running`);
  const lead = standingsOf(gameId).find((s) => s.board_tile > 0);
  if (lead?.team_id !== winnerId) {
    return fail(`The standings changed — ${lead?.team_name ?? 'nobody'} is in front now. Check again before ending.`);
  }
  Object.assign(g, { status: 'finished', ended_reason: 'admin', winner_team_id: winnerId, ended_at: now() });
  return wait(winnerId);
}

export const adminListPetJars = () => wait([]);
// Tile suggestions from players: none in the harness.
export const adminListTileSubmissions = () => wait([]);
export const adminAcceptTileSubmission = () => fail('Not available in the harness.');
export const adminRefuseTileSubmission = () => fail('Not available in the harness.');
export const adminRevokePetJar = () => fail('Not available in the harness.');
export const adminResetPassword = () => fail('Passwords are not available in the harness.');
export const adminListPasswordResets = () => wait([]);
export const adminDeleteAccount = () => fail('Accounts are not available in the harness.');
export const adminListAccountDeletions = () => wait([]);

// ---- who runs what ----
//
// Real state, unlike the two above: granting a mode is the one account action
// that is reversible, says nothing secret and is worth clicking through.
// Seeded with two moderators so the screen does not open empty.
const grants = new Map([
  [profiles[1].id, ['bingo']],
  [profiles[2].id, ['battleships', 'bingo', 'snakes', 'territory', 'regions', 'challenge']],
]);

export const adminListModerators = () => wait(
  [...grants.entries()]
    .filter(([, modes]) => modes.length)
    .map(([profile_id, modes]) => ({
      profile_id,
      display_name: profiles.find((p) => p.id === profile_id)?.display_name,
      modes: [...modes].sort(),
      granted_at: now(),
    }))
    .sort((a, b) => a.display_name.localeCompare(b.display_name))
);

export function adminSetModeratorModes(profileId, modes) {
  const p = profiles.find((x) => x.id === profileId);
  if (!p) return fail('No such account');
  // The same refusal the function raises, so the harness shows what an admin
  // would actually meet rather than quietly accepting it.
  if (p.is_admin) return fail('That account is an admin, which already covers every mode');
  grants.set(profileId, [...new Set(modes ?? [])]);
  return wait(null);
}

// ---- Wise Old Man deletes (20261221130000) --------------------------------
//
// Deleting a challenge that has a competition and its code sends WOM a delete.
// Here WOM "answers" a couple of seconds later, so the card's polling can be
// watched turning Waiting into Deleted. admin-main.jsx says which game has
// which competition (`competitionOf`) and how WOM answers a new delete
// (`answer`, `?wom=refused`); a retry is always answered with a delete, so a
// refusal can be worked through to the end.
export const previewWom = { competitionOf: {}, deletions: [], answer: 'deleted' };
let womRequest = 1000;

function womAnswerLater(row, answer) {
  setTimeout(() => {
    const refused = answer === 'refused';
    Object.assign(row, {
      answered_at: now(),
      status_code: refused ? 403 : 200,
      outcome: refused ? 'refused' : 'deleted',
      detail: refused ? 'Incorrect verification code' : null,
      has_code: refused,
    });
  }, 2500);
}

function womAsk(gameId, name) {
  const competition = previewWom.competitionOf[gameId];
  if (!competition) return;
  const row = {
    request_id: ++womRequest, competition_id: competition, game_name: name,
    requested_at: now(), requested_by: 'You', attempts: 1,
    answered_at: null, status_code: null, outcome: null, detail: null, has_code: true,
  };
  previewWom.deletions.unshift(row);
  womAnswerLater(row, previewWom.answer);
}

const womRow = (requestId) => previewWom.deletions.find((r) => r.request_id === requestId && !r.set_aside);

export const adminWomDeletions = counted('admin_wom_deletions', () => wait(
  previewWom.deletions.filter((r) => !r.set_aside).map((r) => ({ ...r }))));

export function adminWomDeletionCode(requestId) {
  const r = womRow(requestId);
  if (!r) return fail('No such delete');
  return wait(r.has_code ? 'HS-PREVIEW-0000' : null);
}

export function adminWomDeletionRetry(requestId) {
  const r = womRow(requestId);
  if (!r) return fail('No such delete');
  if (r.outcome === 'deleted' || r.outcome === 'already_gone') {
    return fail('That competition is already gone from Wise Old Man');
  }
  if (r.outcome === null) return fail('Wise Old Man has not answered that one yet');
  if (!r.has_code) return fail('There is no code left to send');
  Object.assign(r, {
    request_id: ++womRequest, requested_at: now(), requested_by: 'You',
    attempts: r.attempts + 1, answered_at: null, status_code: null, outcome: null, detail: null,
  });
  womAnswerLater(r, 'deleted');
  return wait(r.request_id);
}

export function adminWomDeletionSetAside(requestId) {
  const r = womRow(requestId);
  if (!r) return fail('No such delete');
  Object.assign(r, { set_aside: true, has_code: false });
  return wait(null);
}
