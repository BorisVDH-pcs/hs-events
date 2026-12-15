/**
 * Home harness. Open /preview-home.html on `npm run preview:evidence`.
 *
 * The REAL Home component against a hand-written games list, so the landing
 * screen can be looked at without a live project, a sign-in, or being rostered
 * into five events at once. Same rules as the other harnesses: the component
 * and the stylesheet are the shipping ones, the data is a fixture.
 *
 * Four states, because they are the ones that go wrong and the ones hardest to
 * reach by hand: a player mid-season, a player with a single running game, a
 * brand new player in nothing at all, and an account Wise Old Man has never
 * found -- which is the whole reason the accounts section is on this screen.
 */
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Home from '../components/Home.jsx';
import Wordmark from '../components/Wordmark.jsx';
import SideNav from '../components/SideNav.jsx';
import { accountFixtures, buyinFixtures } from './stub-supabase.js';
import { BUYIN_SETUP } from './buyin-fixtures.js';
import '../styles.css';
import '../seasons.css';
import '../lib/season.js';
import { defaultBonuses, standings as territoryStandings } from '../lib/territory.js';
import { REGIONS } from '../lib/regions.js';

// ?due=g1,g3 -- those events carry a buy-in this player has not paid yet, so
// their cards wear the "Buy-in due" mark (Home asks buyinDue()).
for (const id of (new URLSearchParams(window.location.search).get('due') ?? '').split(',').filter(Boolean)) {
  buyinFixtures.me = 'me';
  buyinFixtures.setups[id] = { ...BUYIN_SETUP };
  buyinFixtures.players[id] = [{ profile_id: 'me', in_event: true }];
}

const ago = (days) => new Date(Date.now() - days * 86400000).toISOString();
const inDays = (days) => new Date(Date.now() + days * 86400000).toISOString();

/*
 * The rows carry what listMyGames really returns now: the start time, and for
 * a challenge the metric, how it is ranked and how many are in. The cards read
 * all of it, so a fixture without it draws a screen nobody will ever see.
 */
// The tiles on a battleships history board (20261207200000): all hundred,
// `seen` where the shooter uncovered them. Square 4 is a tile nobody has
// drawn yet, which borrows the stand-in.
const BS_ICONS = ['abyssal_sire', 'callisto', 'cerberus', 'coins', 'dragon_pickaxe', 'elvarg',
  'general_graardor', 'kraken', 'nex', 'obor', 'infernal_cape', 'looting_bag', 'kreearra',
  'giant_mole', 'hespori', 'king_black_dragon', 'kalphite_queen', 'dragon_warhammer'];
const bsArt = (...lists) => {
  const seen = new Set(lists.flat());
  return Array.from({ length: 100 }, (_, i) => {
    const icon = i === 4 ? null : BS_ICONS[(i * 7) % BS_ICONS.length];
    const name = icon ? icon.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : 'Undrawn tile';
    return { i, icon, name, seen: seen.has(i) };
  });
};

// A bingo card's tiles and a snakes board's (20261207210000), drawn from the
// same pictures. One bingo tile (square 7) has none yet, and shows its
// initial. Clan Bingo I below has no tiles at all: an older server's row,
// drawn with plain squares.
const iconName = (icon) => icon.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const bingoTiles = (n) => Array.from({ length: n * n }, (_, i) => {
  const icon = i === 7 ? null : BS_ICONS[(i * 5 + 3) % BS_ICONS.length];
  return { i, icon, name: icon ? iconName(icon) : 'Barrows gloves' };
});
const SNAKE_JUMPS = [
  { from: 4, to: 14 }, { from: 9, to: 31 }, { from: 21, to: 42 }, { from: 28, to: 84 },
  { from: 51, to: 67 }, { from: 72, to: 91 },
  { from: 17, to: 7 }, { from: 54, to: 34 }, { from: 62, to: 19 }, { from: 93, to: 73 },
  { from: 95, to: 75 }, { from: 98, to: 79 },
];
const snakesTiles = () => Array.from({ length: 99 }, (_, k) => k + 1)
  .filter((p) => !SNAKE_JUMPS.some((j) => j.from === p))
  .map((position) => {
    const icon = BS_ICONS[(position * 7) % BS_ICONS.length];
    return { position, icon, name: iconName(icon) };
  });

const GAMES = {
  season: [
    { gameId: 'g1', gameName: 'Autumn Raid', mode: 'battleships', status: 'active', teamId: 't1', teamName: 'The Crimson Tide', startsAt: ago(2), createdAt: ago(2) },
    { gameId: 'g2', gameName: 'Clan Bingo IX', mode: 'bingo', status: 'active', teamId: 't2', teamName: 'Blue Watch', startsAt: ago(5), createdAt: ago(5) },
    { gameId: 'g3', gameName: 'Serpent Sprint', mode: 'snakes', status: 'setup', teamId: 't3', teamName: 'Blue Watch', startsAt: inDays(3), createdAt: ago(1) },
    { gameId: 'g4', gameName: 'Summer Raid', mode: 'territory', status: 'finished', teamId: 't4', teamName: 'The Crimson Tide', createdAt: ago(40) },
    { gameId: 'g5', gameName: 'Slayer Week 44', mode: 'challenge', status: 'active', teamId: null, teamName: null, joined: true, metric: 'slayer', rankedBy: 'wom', solo: true, signups: 14, startsAt: ago(3), createdAt: ago(3) },
    { gameId: 'g6', gameName: 'Clues Week 45', mode: 'challenge', status: 'setup', teamId: null, teamName: null, joined: false, metric: 'clue_scrolls_master', rankedBy: 'wom', solo: true, signups: 3, startsAt: inDays(2), createdAt: ago(0) },
    { gameId: 'g9', gameName: 'Winter Snakes', mode: 'snakes', status: 'setup', teamId: null, teamName: null, joined: false, signups: 4, startsAt: inDays(9), createdAt: ago(0) },
    { gameId: 'g7', gameName: 'Spring Raid', mode: 'battleships', status: 'finished', teamId: 't1', teamName: 'The Crimson Tide', createdAt: ago(120) },
    { gameId: 'g8', gameName: 'Clan Bingo VIII', mode: 'bingo', status: 'finished', teamId: 't2', teamName: 'Blue Watch', createdAt: ago(75) },
  ],
  // A season behind them and nothing running. The case the single "You are
  // not in anything yet" used to get wrong, and the reason History had to be
  // somewhere findable rather than just out of the way.
  seasonOver: [
    { gameId: 'g4', gameName: 'Summer Raid', mode: 'territory', status: 'finished', teamId: 't4', teamName: 'The Crimson Tide', createdAt: ago(40) },
    { gameId: 'g7', gameName: 'Spring Raid', mode: 'battleships', status: 'finished', teamId: 't1', teamName: 'The Crimson Tide', createdAt: ago(120) },
    { gameId: 'g8', gameName: 'Clan Bingo VIII', mode: 'bingo', status: 'finished', teamId: 't2', teamName: 'Blue Watch', createdAt: ago(75) },
  ],
  one: [
    { gameId: 'g2', gameName: 'Clan Bingo IX', mode: 'bingo', status: 'active', teamId: 't2', teamName: 'Blue Watch', startsAt: ago(5), createdAt: ago(5) },
  ],
  // Nothing at all. The case the old landing handled by showing a stranger's
  // game, and the reason Home exists.
  nothing: [],
  // In nothing, but something is open -- which is the state Home now leads
  // with rather than apologises for. Two of them, so the soonest-first rule
  // has something to decide: the clue week starts first and takes the lead
  // even though the snakes event was created at the same moment.
  invitesOnly: [
    { gameId: 'g9', gameName: 'Winter Snakes', mode: 'snakes', status: 'setup', teamId: null, teamName: null, joined: false, signups: 4, startsAt: inDays(9), createdAt: ago(0) },
    { gameId: 'g6', gameName: 'Clues Week 45', mode: 'challenge', status: 'setup', teamId: null, teamName: null, joined: false, metric: 'clue_scrolls_master', rankedBy: 'wom', solo: true, signups: 3, startsAt: inDays(2), createdAt: ago(0) },
  ],
  // Signed up and waiting for it to start: the one card that says "You are
  // in", and the only state on this screen that is about the player rather
  // than about the event. No other fixture reaches it -- the mid-season
  // challenge they have joined is already running, so it says "Running".
  signedUp: [
    { gameId: 'g13', gameName: 'Boss of the Week', mode: 'challenge', status: 'setup', teamId: null, teamName: null, joined: true, metric: 'nex', rankedBy: 'declared', declaredLabel: 'Loot value', solo: true, signups: 1, startsAt: inDays(7), createdAt: ago(1) },
    { gameId: 'g9', gameName: 'Winter Snakes', mode: 'snakes', status: 'setup', teamId: null, teamName: null, joined: false, signups: 4, startsAt: inDays(9), createdAt: ago(0) },
  ],
  // EHP and EHB are Wise Old Man's own arithmetic, so there is no picture in
  // the game to draw and the tile is worded. Two metrics out of 112 take this
  // path, and neither of them is reachable from the other fixtures.
  noArtwork: [
    { gameId: 'g10', gameName: 'Efficiency Month', mode: 'challenge', status: 'setup', teamId: null, teamName: null, joined: false, metric: 'ehp', rankedBy: 'wom', solo: true, signups: 6, startsAt: inDays(5), createdAt: ago(0) },
  ],
  // The live site on 2026-12-15, seen by an organiser: HS Leagues starred and
  // undated, a test game they had signed up for, two finished challenges they
  // ran but never entered (challenge_list hands an organiser all of theirs),
  // and one past its end time that nobody had opened to close. HS Leagues must
  // lead, and Open to join must hold none of the three that are over.
  featured: [
    { gameId: 'g20', gameName: 'Bingo test', mode: 'bingo', status: 'setup', teamId: null, teamName: null, joined: true, signups: 1, createdAt: ago(3) },
    { gameId: 'g21', gameName: 'HS Leagues', mode: 'regions', status: 'setup', teamId: null, teamName: null, joined: false, featured: true, signups: 1, createdAt: ago(2) },
    { gameId: 'g22', gameName: 'Boss of the Week', mode: 'challenge', status: 'finished', teamId: null, teamName: null, joined: false, metric: 'nex', rankedBy: 'declared', declaredLabel: 'Loot value', solo: true, signups: 6, startsAt: ago(8), endsAt: ago(1), createdAt: ago(9) },
    { gameId: 'g23', gameName: 'Raid of the Week', mode: 'challenge', status: 'finished', teamId: null, teamName: null, joined: false, metric: 'theatre_of_blood', rankedBy: 'wom', solo: true, signups: 4, startsAt: ago(9), endsAt: ago(2), createdAt: ago(10) },
    { gameId: 'g24', gameName: 'Skill of the Week', mode: 'challenge', status: 'active', teamId: null, teamName: null, joined: false, metric: 'agility', rankedBy: 'wom', solo: true, signups: 9, startsAt: ago(7), endsAt: ago(0.1), createdAt: ago(8) },
    { gameId: 'g9', gameName: 'Winter Snakes', mode: 'snakes', status: 'setup', teamId: null, teamName: null, joined: false, signups: 4, startsAt: inDays(9), createdAt: ago(0) },
  ],
  // No start time anywhere, which is the common case for the board modes: a
  // card with no clock and no "starts" line must still look finished rather
  // than broken.
  undated: [
    { gameId: 'g11', gameName: 'Clan Bingo X', mode: 'bingo', status: 'setup', teamId: 't2', teamName: 'Blue Watch', createdAt: ago(1) },
    { gameId: 'g12', gameName: 'Open Territory', mode: 'territory', status: 'setup', teamId: null, teamName: null, joined: false, signups: 0, createdAt: ago(2) },
  ],
};

/*
 * Game history: what game_history() will hand Home -- every finished event,
 * everybody's, each with its standings in the server's order. Chosen to reach
 * every way a result card can be drawn: two sides (a scoreline), three to six
 * teams (a podium), a solo challenge with fourteen players where Zezima came
 * sixth (the "you were 6th" line), a bingo with a tie on 19 broken by time, an
 * event from last year (the year appears), and one an organiser ended before
 * anybody scored.
 */

// A bingo card's finished squares, made up but the same on every reload: a
// row that changed on each refresh would be impossible to compare by eye.
function filled(size, count, seed) {
  const cells = Array.from({ length: size * size }, (_, i) => i);
  let s = seed;
  for (let i = cells.length - 1; i > 0; i -= 1) {
    s = (s * 9301 + 49297) % 233280;
    const j = Math.floor((s / 233280) * (i + 1));
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  return cells.slice(0, count);
}

// A territory's final map (20261207220000): who held what at the end, by
// region, and the standings worked out from it the way the server works them
// out, so the figures on the card and the colours on the map agree.
const LAND_TEAMS = [
  { id: 't-red', name: 'The Crimson Tide', slot: 1, home: 'lumbridge', players: 6 },
  { id: 't-blue', name: 'Blue Watch', slot: 2, home: 'ardougne', players: 6 },
  { id: 't-iron', name: 'Iron Men', slot: 3, home: 'canifis', players: 5 },
];
const LAND_HELD = {
  't-iron': ['canifis', 'port_phasmatys', 'mort_myre', 'barrows', 'darkmeyer', 'ver_sinhaza',
    'ferox', 'bandit_camp_wild', 'lava_maze', 'mage_arena', 'rogues_castle',
    'musa_point', 'brimhaven', 'al_kharid', 'kalphite_lair', 'pollnivneach'],
  't-red': ['lumbridge', 'draynor', 'wizards_tower', 'varrock', 'barbarian_village', 'edgeville',
    'falador', 'port_sarim', 'rimmington', 'taverley', 'civitas', 'hunter_guild'],
  't-blue': ['catherby', 'seers', 'ardougne', 'yanille', 'gnome_stronghold', 'barbarian_outpost',
    'feldip_hills', 'rellekka', 'weiss', 'prifddinas', 'hosidius', 'arceuus', 'shayzien'],
};
function landGame() {
  const owners = new Map(Object.entries(LAND_HELD).flatMap(([id, keys]) => keys.map((k) => [k, id])));
  const homeOf = new Map(LAND_TEAMS.map((t) => [t.home, t.id]));
  const rows = territoryStandings(LAND_TEAMS, owners, []);
  return {
    territory: {
      owners: [...owners].map(([place, id]) => ({ place, team_id: id, home: homeOf.get(place) === id })),
      bonuses: Object.fromEntries(defaultBonuses()),
    },
    standings: rows.map((r, i) => {
      const t = LAND_TEAMS.find((x) => x.id === r.team_id);
      return { id: t.id, name: t.name, score: r.score, players: t.players, place: i + 1,
        slot: t.slot, places: r.places, bonus: r.bonus };
    }),
  };
}

// A Region Bingo's final maps (20261207220000): every region as each team's
// own map shows it at the end. Points by region, in the order the team
// opened them; each sums to the team's score on the card.
const REALM_TOTALS = {
  misthalin: 40, asgarnia: 36, kandarin: 48, fremennik: 30, wilderness: 44, morytania: 38,
  desert: 42, karamja: 34, tirannwn: 28, kourend: 46, varlamore: 40,
};
function realm(played) {
  const keys = Object.keys(played);
  const need = (key) => Math.floor((REALM_TOTALS[key] * 50 + 99) / 100);
  // Every region opened after the first was paid for by a complete one.
  const payers = keys.filter((k) => played[k] >= need(k)).slice(0, keys.length - 1);
  return {
    regionsOpen: keys,
    regions: REGIONS.map((r) => {
      const opened = r.key in played;
      const points = played[r.key] ?? 0;
      return {
        key: r.key, opened, complete: opened && points >= need(r.key),
        funds: payers.includes(r.key), funded_by: null,
        points, total: REALM_TOTALS[r.key], need: need(r.key),
      };
    }),
  };
}

const lastYear = (month, day) => new Date(new Date().getFullYear() - 1, month, day).toISOString();

const HISTORY_CLAN = [
  {
    gameId: 'h1', gameName: 'Clan Bingo VIII', mode: 'bingo',
    startsAt: ago(30), endedAt: ago(16), createdAt: ago(32),
    boardSize: 5, outOf: 25, winnerId: 'b-blue', myId: 'b-blue',
    tiles: bingoTiles(5),
    standings: [
      { id: 'b-blue', name: 'Blue Watch', score: 19, players: 6, done: filled(5, 19, 11) },
      { id: 'b-iron', name: 'Iron Men', score: 19, players: 5, done: filled(5, 19, 23) },
      { id: 'b-green', name: 'Green Dragons', score: 14, players: 6, done: filled(5, 14, 37) },
      { id: 'b-zammy', name: "Zamorak's Finest", score: 9, players: 4, done: filled(5, 9, 41) },
      { id: 'b-noobs', name: 'The Noobs', score: 0, players: 3, done: [] },
    ],
  },
  {
    gameId: 'h2', gameName: 'Slayer Week 47', mode: 'challenge',
    startsAt: ago(14), endedAt: ago(7), createdAt: ago(15),
    metric: 'slayer', rankedBy: 'wom', solo: true, winnerId: 'p1', myId: 'p6',
    standings: [
      ['p1', 'Lynx Titan', 2412330], ['p2', 'Woox', 1804120], ['p3', 'B0aty', 1288000],
      ['p4', 'Framed', 903400], ['p5', 'Settled', 655010], ['p6', 'Zezima', 412800],
      ['p7', 'Odablock', 380200], ['p8', 'Torvesta', 301000], ['p9', 'Coxie', 222500],
      ['p10', 'Mmorpg', 96000], ['p11', 'Skiddler', 41000], ['p12', 'Dino', 12800],
      ['p13', 'J1mmy', 0], ['p14', 'Sparc Mac', 0],
    ].map(([id, name, score]) => ({ id, name, score })),
  },
  {
    gameId: 'h3', gameName: 'Serpent Sprint', mode: 'snakes',
    startsAt: ago(26), endedAt: ago(19), createdAt: ago(27),
    outOf: 100, winnerId: 's-green', myId: null,
    tiles: snakesTiles(), jumps: SNAKE_JUMPS,
    standings: [
      { id: 's-green', name: 'Green Dragons', score: 100, players: 5, slot: 3 },
      { id: 's-blue', name: 'Blue Watch', score: 87, players: 6, slot: 2 },
      { id: 's-iron', name: 'Iron Men', score: 64, players: 5, slot: 4 },
      { id: 's-red', name: 'The Crimson Tide', score: 52, players: 6, slot: 1 },
    ],
  },
  {
    gameId: 'h4', gameName: 'Summer Raid', mode: 'territory',
    startsAt: ago(48), endedAt: ago(40), createdAt: ago(50),
    winnerId: 't-iron', myId: 't-red',
    ...landGame(),
  },
  {
    gameId: 'h5', gameName: 'Kourend Region Bingo', mode: 'regions',
    startsAt: ago(70), endedAt: ago(56), createdAt: ago(72),
    winnerId: 'r-zammy', myId: null,
    standings: [
      // With the server's own places, as regions_standings sends them: the
      // tie on 128 was broken by time, so Blue Watch is second and Green
      // Dragons third -- not joint second.
      { id: 'r-zammy', name: "Zamorak's Finest", score: 142, players: 5, place: 1, slot: 1,
        ...realm({ misthalin: 40, asgarnia: 36, kandarin: 40, morytania: 26 }) },
      { id: 'r-blue', name: 'Blue Watch', score: 128, players: 6, place: 2, slot: 2,
        ...realm({ kandarin: 48, fremennik: 30, varlamore: 30, kourend: 20 }) },
      { id: 'r-green', name: 'Green Dragons', score: 128, players: 6, place: 3, slot: 3,
        ...realm({ kourend: 46, karamja: 34, desert: 30, tirannwn: 18 }) },
      { id: 'r-iron', name: 'Iron Men', score: 97, players: 5, place: 4, slot: 4,
        ...realm({ wilderness: 44, morytania: 38, desert: 15 }) },
      { id: 'r-red', name: 'The Crimson Tide', score: 61, players: 6, place: 5, slot: 5,
        ...realm({ misthalin: 25, asgarnia: 30, kandarin: 6 }) },
      { id: 'r-noobs', name: 'The Noobs', score: 20, players: 4, place: 6, slot: 6,
        ...realm({ misthalin: 20 }) },
    ],
  },
  {
    gameId: 'h6', gameName: 'Spring Raid', mode: 'battleships',
    startsAt: ago(122), endedAt: ago(115), createdAt: ago(125),
    outOf: 5, winnerId: 'bs-red', myId: 'bs-red', boardSize: 10,
    // Each side's own fleet and the shots taken at it, squares in reading
    // order (20261207170000). The Crimson Tide sank all five of Blue Watch's;
    // Blue Watch sank three, hit the four twice and the five once, and never
    // found the rest.
    standings: [
      {
        id: 'bs-red', name: 'The Crimson Tide', score: 5, players: 7,
        fleet: [[11, 12, 13, 14, 15], [28, 38, 48, 58], [45, 55, 65], [70, 71, 72], [97, 98]],
        hit: [13, 38, 45, 48, 55, 65, 70, 71, 72, 97, 98],
        miss: [0, 4, 9, 18, 22, 27, 31, 33, 36, 41, 50, 52, 57, 61, 63, 67, 77, 81, 84, 89, 92, 94],
        art: bsArt([13, 38, 45, 48, 55, 65, 70, 71, 72, 97, 98],
          [0, 4, 9, 18, 22, 27, 31, 33, 36, 41, 50, 52, 57, 61, 63, 67, 77, 81, 84, 89, 92, 94]),
      },
      {
        id: 'bs-blue', name: 'Blue Watch', score: 3, players: 7,
        fleet: [[0, 10, 20, 30, 40], [7, 8], [23, 24, 25], [59, 69, 79], [83, 84, 85, 86]],
        hit: [0, 7, 8, 10, 20, 23, 24, 25, 30, 40, 59, 69, 79, 83, 84, 85, 86],
        miss: [2, 5, 14, 17, 33, 36, 44, 47, 51, 55, 62, 66, 73, 77, 90, 93, 96, 99],
        // ... and 42, previewed from the pet jar and never fired at.
        art: bsArt([0, 7, 8, 10, 20, 23, 24, 25, 30, 40, 59, 69, 79, 83, 84, 85, 86],
          [2, 5, 14, 17, 33, 36, 44, 47, 51, 55, 62, 66, 73, 77, 90, 93, 96, 99], [42]),
      },
    ],
  },
  {
    // Seen on the live site: a podium where only two of six scored, so the
    // third step stands empty, and the player is second.
    gameId: 'h10', gameName: 'Boss of the Week', mode: 'challenge',
    startsAt: ago(7), endedAt: ago(0), createdAt: ago(8),
    metric: 'nex', rankedBy: 'declared', declaredLabel: 'Loot value', unit: 'gp', solo: true,
    winnerId: 'n1', myId: 'n2',
    standings: [
      ['n1', 'Lynx Titan', 3850, 1], ['n2', 'Zezima', 10, 2], ['n3', 'Woox', 0, null],
      ['n4', 'B0aty', 0, null], ['n5', 'Framed', 0, null], ['n6', 'Settled', 0, null],
    ].map(([id, name, score, place]) => ({ id, name, score, place })),
  },
  {
    // And one where the player entered and never scored: "you didn't score",
    // not "unplaced on 0".
    gameId: 'h11', gameName: 'Skill of the Week', mode: 'challenge',
    startsAt: ago(15), endedAt: ago(8), createdAt: ago(16),
    metric: 'agility', rankedBy: 'wom', solo: true, winnerId: 'a1', myId: 'a9',
    standings: [
      ['a1', 'Woox', 2897758, 1], ['a2', 'Lynx Titan', 2242053, 2], ['a3', 'B0aty', 1918398, 3],
      ['a4', 'Framed', 1406720, 4], ['a5', 'Settled', 1134851, 5], ['a6', 'Odablock', 335712, 6],
      ['a7', 'Torvesta', 137755, 7], ['a8', 'Coxie', 0, null], ['a9', 'Zezima', 0, null],
    ].map(([id, name, score, place]) => ({ id, name, score, place })),
  },
  {
    gameId: 'h7', gameName: 'Nex Loot Race', mode: 'challenge',
    startsAt: ago(130), endedAt: ago(123), createdAt: ago(131),
    metric: 'nex', rankedBy: 'declared', declaredLabel: 'Loot value', unit: 'gp', solo: false,
    winnerId: 'c-iron', myId: null,
    standings: [
      { id: 'c-iron', name: 'Iron Men', score: 41250, players: 8 },
      { id: 'c-blue', name: 'Blue Watch', score: 28400, players: 9 },
    ],
  },
  {
    gameId: 'h8', gameName: 'Clan Bingo I', mode: 'bingo',
    startsAt: lastYear(10, 2), endedAt: lastYear(10, 16), createdAt: lastYear(9, 28),
    boardSize: 7, outOf: 49, winnerId: 'o-red', myId: 'o-red',
    standings: [
      { id: 'o-red', name: 'The Crimson Tide', score: 33, players: 8, done: filled(7, 33, 5) },
      { id: 'o-blue', name: 'Blue Watch', score: 27, players: 8, done: filled(7, 27, 17) },
    ],
  },
  {
    gameId: 'h9', gameName: 'Test territory', mode: 'territory',
    startsAt: ago(150), endedAt: ago(150), createdAt: ago(151),
    winnerId: null, myId: null,
    standings: [
      { id: 'x1', name: 'Team A', score: 0, players: 1 },
      { id: 'x2', name: 'Team B', score: 0, players: 1 },
    ],
  },
];

const HISTORY = {
  clan: HISTORY_CLAN,
  // Never played in anything: no "Yours" filter, no "You" badges, no "Open
  // the board" links -- the history is somebody else's.
  others: HISTORY_CLAN.map((g) => ({ ...g, myId: null })),
  // A database without game_history() (listGameHistory answers null): Home
  // falls back to the player's own finished games, as bare cards, which is
  // what the old History tab showed.
  fallback: null,
  none: [],
};

const ACCOUNTS = {
  typical: [
    { id: 'a1', rsn: 'Zezima', is_primary: true, wom_found: true },
    { id: 'a2', rsn: 'Zezima Alt', is_primary: false, wom_found: true },
  ],
  broken: [
    { id: 'a1', rsn: 'Zezima', is_primary: true, wom_found: true },
    { id: 'a2', rsn: 'Zezimah Alt', is_primary: false, wom_found: false },
    { id: 'a3', rsn: 'Brand New', is_primary: false, wom_found: null },
  ],
  none: [],
};

function Harness() {
  const [games, setGames] = useState('season');
  const [accounts, setAccounts] = useState('typical');
  const [history, setHistory] = useState('clan');
  const [rail, setRail] = useState(true);
  // Home reads its accounts once, on mount, so the switch has to remount it.
  accountFixtures.length = 0;
  accountFixtures.push(...ACCOUNTS[accounts]);

  return (
    <main className="app game-app">
      <header className="top" id="app-header">
        <Wordmark mode={null} />
        <div className="who">
          <span className="name">Zezima</span>
          <select value={games} onChange={(e) => setGames(e.target.value)}>
            <option value="season">Mid-season</option>
            <option value="one">One running game</option>
            <option value="seasonOver">Season over, nothing running</option>
            <option value="invitesOnly">Invitations only</option>
            <option value="signedUp">Signed up, not started</option>
            <option value="noArtwork">A metric with no artwork</option>
            <option value="undated">No start times</option>
            <option value="featured">Featured, and three that are over</option>
            <option value="nothing">In nothing at all</option>
          </select>
          <button className="link" onClick={() => setRail((v) => !v)}>
            {rail ? 'Rail: in a game' : 'Rail: no game'}
          </button>
          <select value={history} onChange={(e) => setHistory(e.target.value)} aria-label="History fixture">
            <option value="clan">History: clan season</option>
            <option value="others">History: never played</option>
            <option value="fallback">History: no game_history()</option>
            <option value="none">History: nothing finished</option>
          </select>
          <select value={accounts} onChange={(e) => setAccounts(e.target.value)}>
            <option value="typical">Accounts: found</option>
            <option value="broken">Accounts: one never found</option>
            <option value="none">Accounts: none saved</option>
          </select>
        </div>
      </header>
      <div className="app-split">
        <SideNav
          atHome
          gameName={rail ? 'Clan Bingo IX' : null}
          gameMode="bingo"
          onHome={() => {}}
          onGame={() => window.alert('Would open the game')}
          onAccounts={() => window.alert('Would open My accounts')}
          onConsole={() => window.alert('Would open the console')}
          isOrganiser
        />
        <div className="app-body">
      <Home
        key={`${games}-${accounts}-${history}`}
        games={GAMES[games]}
        history={HISTORY[history]}
        onPick={(id) => window.alert(`Would open ${id}`)}
        displayName="Zezima"
        isOrganiser
        onConsole={() => window.alert('Would open the console')}
        onOpenAccounts={() => window.alert('Would open My accounts')}
      />
        </div>
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode><Harness /></StrictMode>
);
