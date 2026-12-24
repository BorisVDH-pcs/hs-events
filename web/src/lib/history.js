/**
 * Game history: every finished event, for everybody, as a result first.
 * (Every board game adds its board when a card is opened: a battleships' two
 * fleets, a bingo's cards, a snakes board, a territory's or a Region Bingo's
 * map -- see battleBoards and the helpers after it.)
 *
 * WHY RESULTS AND NOT BOARDS. A finished bingo with six teams is six cards; a
 * territory is one map coloured six ways; a battleships is two hidden fleets.
 * There is no single picture of "how it ended" that works for all of them, and
 * a list of past events is read by somebody scanning for one thing -- who won
 * -- not studying a board. So every mode is reduced to the same shape here: a
 * ranked list of competitors with a number each. The card on Home draws that
 * one shape; the board itself stays one press away for anybody who played.
 *
 * Pure on purpose, like homeGames.js: nothing in here fetches, so the rules
 * below can be asserted by scripts/history-selftest.mjs without Vite.
 *
 * Where each mode's numbers come from (all security definer, readable by any
 * signed-in player, which is what lets strangers see a result at all):
 *
 *   battleships  team_scores        ships_sunk, out of the fleet
 *   bingo        bingo_standings    tiles_completed of tiles_total; the
 *                                   completed_tile_ids draw the mini cards
 *   snakes       snakes_standings   board_tile, 0..100
 *   territory    territory_standings  score = places + region bonus
 *   regions      regions_standings  points
 *   challenge    challenge_standings  ranked (wom_gained or declared)
 *
 * and `games.ended_at`, which every finisher sets, says when it ended.
 *
 * A history row looks like this (what game_history() will return, camelCased
 * in games.js):
 *
 *   {
 *     gameId, gameName, mode, startsAt, endedAt, createdAt,
 *     solo, metric, rankedBy, declaredLabel, unit,   // challenge only
 *     boardSize,                                     // bingo: the card is n x n
 *     outOf,          // what a full bar means (25 tiles, square 100, 64 places);
 *                     // null when there is no ceiling -- bars are then drawn
 *                     // against the leader
 *     winnerId,       // games.winner_team_id, or the top entry of a challenge
 *     myId,           // the team or entry that is this player, or null
 *     standings: [{ id, name, score, players, done }]  // in the server's order
 *   }
 *
 * `standings` arrives in the server's order, and that order is trusted over
 * the scores: two bingo teams on 14 tiles are not tied, the one that got there
 * first won (bingo_standings), and only the server knows who that was.
 */

import { teamInitials } from './snakes.js';
import { defaultBonuses } from './territory.js';
import { REGIONS, fromServer as regionsFromServer } from './regions.js';

/** How many competitors a card shows before "and N more". */
export const PODIUM = 3;

/**
 * One row of game_history() (20261207150000), in the shape the cards read.
 *
 * Here rather than in games.js so the self-test can feed it the server's own
 * shape: games.js imports the Supabase client, which only exists inside Vite.
 * Every field is defaulted, so a row from an older or newer function draws a
 * card rather than throwing.
 */
export function fromServer(r) {
  return {
    gameId: r?.game_id,
    gameName: r?.name ?? 'Untitled event',
    mode: r?.mode,
    startsAt: r?.starts_at ?? null,
    endedAt: r?.ended_at ?? null,
    createdAt: r?.created_at ?? null,
    winnerId: r?.winner_id ?? null,
    myId: r?.my_id ?? null,
    outOf: r?.out_of ?? null,
    boardSize: r?.board_size ?? null,
    // Bingo: points per full row or column (20261225100500). With one, the
    // scores are points rather than a count of tiles.
    lineBonus: Number(r?.line_bonus ?? 0),
    solo: r?.solo ?? null,
    rankedBy: r?.ranked_by ?? null,
    metric: r?.metric ?? null,
    // Several metrics per challenge (20261207120000) where the database has
    // them; null otherwise, and the single `metric` names it.
    metrics: Array.isArray(r?.metrics) && r.metrics.length > 0 ? r.metrics : null,
    declaredLabel: r?.declared_label ?? null,
    unit: r?.unit ?? null,
    unreadable: r?.unreadable === true,
    // A bingo's card or a snakes' board, tile by tile (20261207210000), and
    // a snakes' snakes and ladders. null on an older server, and for every
    // other mode: the card then draws as it did.
    tiles: Array.isArray(r?.tiles) ? r.tiles.filter((t) => t && typeof t === 'object') : null,
    jumps: Array.isArray(r?.jumps) ? r.jumps.filter((j) => j && typeof j === 'object') : null,
    // A territory's final map (20261207220000): who held every place, and
    // what a whole region was worth. null on an older server and for every
    // other mode.
    territory: Array.isArray(r?.territory?.owners) ? {
      owners: r.territory.owners.filter((o) => typeof o?.place === 'string' && o?.team_id != null),
      bonuses: r.territory.bonuses && typeof r.territory.bonuses === 'object' ? r.territory.bonuses : null,
    } : null,
    standings: (Array.isArray(r?.standings) ? r.standings : []).map((s) => ({
      id: s?.id,
      name: s?.name ?? '—',
      score: Number(s?.score ?? 0),
      place: Number.isInteger(s?.place) ? s.place : null,
      players: Number(s?.players ?? 0),
      ...(Array.isArray(s?.done) ? { done: s.done } : {}),
      // A snakes team's colour on the board (20261207210000).
      ...(Number.isInteger(s?.slot) ? { slot: s.slot } : {}),
      // A battleships team's own fleet and the shots taken at it
      // (20261207170000). Absent on an older server: the card then has no
      // boards to draw and says the result alone.
      ...(Array.isArray(s?.fleet) ? { fleet: s.fleet.filter(Array.isArray) } : {}),
      ...(Array.isArray(s?.hit) ? { hit: s.hit } : {}),
      ...(Array.isArray(s?.miss) ? { miss: s.miss } : {}),
      // Every tile of the board the other side fired at, and whether it had
      // uncovered each (20261207200000). Absent on an older server: the
      // squares are then drawn plain.
      ...(Array.isArray(s?.art) ? { art: s.art.filter((a) => Number.isInteger(a?.i)) } : {}),
      // A territory team's score in parts (20261207220000).
      ...(Number.isInteger(s?.places) ? { places: s.places, bonus: Number(s?.bonus ?? 0) } : {}),
      // A Region Bingo team's map: every region as its own map shows it once
      // the game is over, and the regions it opened (20261207220000).
      ...(Array.isArray(s?.regions)
        ? { regions: s.regions.filter((g) => typeof g?.key === 'string') } : {}),
      ...(Array.isArray(s?.regions_open)
        ? { regionsOpen: s.regions_open.filter((k) => typeof k === 'string') } : {}),
    })),
  };
}

/**
 * A finished battleships as two boards, one per side, each drawn from the
 * shooter's chair: the board under a team's name is the one it was firing
 * at -- the other side's fleet, with this team's hits and misses on it. So
 * the left board belongs to the left figure of the scoreline: "5 - 3" is five
 * ships sunk on the first board and three on the second.
 *
 * A ship is sunk when every square of it was hit; that is the server's own
 * rule (ship_status), worked out here from the same squares.
 *
 * `art` is the tiles on it, by square: { icon, name, seen }. Every tile, once
 * the game is over (20261207200000); `seen` is whether the shooter uncovered
 * it during the game -- locked it in or previewed it -- so the ones it never
 * went for can be drawn dimmed.
 *
 * null when there is nothing to draw -- another mode, an older server that
 * sent no fleets, or anything but exactly two sides.
 */
export function battleBoards(game, rows = placeStandings(game)) {
  if (game?.mode !== 'battleships' || !(Number(game?.boardSize) > 0)) return null;
  if (rows.length !== 2 || !rows.every((r) => Array.isArray(r.fleet))) return null;
  return rows.map((shooter, i) => {
    const target = rows[1 - i];
    const hit = new Set(target.hit ?? []);
    const miss = new Set(target.miss ?? []);
    const art = new Map((target.art ?? []).map((a) => [a.i, {
      icon: a.icon ?? null, name: a.name ?? null, seen: a.seen !== false,
    }]));
    const ships = target.fleet.map((cells) => ({
      cells,
      sunk: cells.length > 0 && cells.every((c) => hit.has(c)),
    }));
    return {
      shooter,
      target,
      size: Number(game.boardSize),
      ships,
      hit,
      miss,
      art,
      shots: hit.size + miss.size,
      sunk: ships.filter((s) => s.sunk).length,
    };
  });
}

/**
 * What one square of a battleships board shows: water or hull, what was
 * fired at it, and the tile on it if the shooter uncovered one. Hull and shot
 * are separate facts -- a hull that was never found is still drawn, which is
 * the reveal the end of a game is for.
 */
export function boardSquare(board, i) {
  const ship = board.ships.find((s) => s.cells.includes(i)) ?? null;
  const shot = board.hit.has(i) ? 'hit' : board.miss.has(i) ? 'miss' : null;
  return { hull: ship !== null, sunk: ship?.sunk === true, shot, tile: board.art?.get(i) ?? null };
}

/**
 * A finished bingo's cards, one per team in finishing order, each tile with
 * its picture and whether that team finished it. Every team's card is the
 * same card; only what they finished differs.
 *
 * null when there is nothing to draw: another mode, no card size, or an older
 * server that sent no tiles -- the card then draws its plain squares.
 */
export function bingoCards(game, rows = placeStandings(game)) {
  const n = Number(game?.boardSize);
  if (game?.mode !== 'bingo' || !(n > 0) || !Array.isArray(game?.tiles)) return null;
  if (!rows.some((r) => Array.isArray(r.done))) return null;
  const byIndex = new Map(game.tiles.filter((t) => Number.isInteger(t.i))
    .map((t) => [t.i, { icon: t.icon ?? null, name: t.name ?? null }]));
  return rows.map((row) => {
    const done = new Set(row.done ?? []);
    return {
      row,
      size: n,
      done: done.size,
      squares: Array.from({ length: n * n }, (_, i) => ({ i, tile: byIndex.get(i) ?? null, done: done.has(i) })),
    };
  });
}

/**
 * A finished snakes and ladders as SnakesBoard draws it: its tasks by square,
 * its snakes and ladders, and every team's marker on the square it ended on.
 *
 * null for another mode, or an older server that sent no board.
 */
export function snakesBoard(game, rows = placeStandings(game)) {
  if (game?.mode !== 'snakes' || !Array.isArray(game?.tiles) || !Array.isArray(game?.jumps)) return null;
  const teams = rows.map((r, k) => ({
    id: r.id, name: r.name, slot: Number.isInteger(r.slot) ? r.slot : k + 1, board_tile: r.score,
  }));
  return {
    tiles: game.tiles.filter((t) => Number.isInteger(t.position)),
    jumps: game.jumps.filter((j) => Number.isInteger(j.from) && Number.isInteger(j.to)),
    teams,
    shown: Object.fromEntries(teams.map((t) => [t.id, t.board_tile])),
    myTeamId: rows.find((r) => r.mine)?.id ?? null,
  };
}

/**
 * A finished territory's map as TerritoryMap draws it: every place in the
 * colour of the team that held it at the end, each home with its crest.
 *
 *   teams    [{ id, name, slot, home, initial }] -- `initial` is the letter
 *            on a team's crest, worked out the way the game works it out
 *   owners   Map place -> team id, homes included
 *   homes    Map team id -> place
 *   bonuses  Map region -> points for holding it whole
 *
 * null for another mode, or an older server that sent no map.
 */
export function territoryFinal(game, rows = placeStandings(game)) {
  if (game?.mode !== 'territory' || !Array.isArray(game?.territory?.owners)) return null;
  const owners = new Map(game.territory.owners.map((o) => [o.place, o.team_id]));
  const homes = new Map(game.territory.owners.filter((o) => o.home === true).map((o) => [o.team_id, o.place]));
  const listed = rows.map((r, k) => ({
    id: r.id, name: r.name, slot: Number.isInteger(r.slot) ? r.slot : k + 1, home: homes.get(r.id) ?? null,
  }));
  const initials = teamInitials(listed);
  const bonuses = game.territory.bonuses
    ? new Map(Object.entries(game.territory.bonuses).map(([k, v]) => [k, Number(v)]))
    : defaultBonuses();
  return {
    teams: listed.map((t) => ({ ...t, initial: initials.get(t.id) })),
    owners,
    homes,
    bonuses,
    myTeamId: rows.find((r) => r.mine)?.id ?? null,
  };
}

/**
 * A finished Region Bingo's map, once per team: each `view` is that team's
 * own map as RegionMap draws it (lib/regions.js fromServer), every region
 * with its points out of its total, lit where the team opened it and gold
 * where it went over the line. `presence` is the dots under a region's name:
 * every team that opened it, the same for every team's map.
 *
 * `start` is the team the card opens on: the player's own, when they played,
 * otherwise the winner (first in the standings).
 *
 * null for another mode, or an older server that sent no regions.
 */
export function regionMaps(game, rows = placeStandings(game)) {
  if (game?.mode !== 'regions' || !rows.some((r) => Array.isArray(r.regions))) return null;
  const teams = rows.map((r, k) => ({
    id: r.id,
    name: r.name,
    slot: Number.isInteger(r.slot) ? r.slot : k + 1,
    view: regionsFromServer({ tiles: [], regions: { regions: r.regions ?? [] } }),
  }));
  const presence = new Map(REGIONS.map((g) => [g.key, []]));
  rows.forEach((r, k) => {
    for (const key of r.regionsOpen ?? []) presence.get(key)?.push(teams[k]);
  });
  return {
    teams,
    presence,
    start: (rows.find((r) => r.mine) ?? rows[0])?.id ?? null,
  };
}

/**
 * Where a card's link goes, and what it says.
 *
 *   spectate -- a board game: its real screen, read only, for anybody
 *               (20261207190000). Opens on the player's own team when they
 *               played, otherwise on the winner's; the banner flips between
 *               the rest.
 *   open     -- a challenge, whose page anybody may read already; or the
 *               fallback row (no game_history() on the database), which has
 *               no teams to start on, and is only ever the player's own game.
 *
 * null when there is nowhere to go.
 */
export function gameLink(game, rows = placeStandings(game)) {
  if (!game?.gameId) return null;
  if (game.mode === 'challenge') return { kind: 'open', label: 'View the event' };
  if (rows.length > 0 && rows.every((r) => r.id != null)) {
    const mine = rows.find((r) => r.mine) ?? null;
    const start = mine ?? rows[0];
    return {
      kind: 'spectate', label: 'View the game',
      teamId: start.id, teamName: start.name, myTeamId: mine?.id ?? null,
    };
  }
  if (game.myId != null) return { kind: 'open', label: 'Open the board' };
  return null;
}

/**
 * The line under the podium, about everybody it left out and -- when the
 * player is one of them -- where they ended up.
 *
 * "unplaced on 0" was the first try at a player who never scored. Nobody is
 * placed on nothing, so that player is simply told they did not score.
 */
export function restText(game, rows, shown) {
  const more = rows.length - shown.length;
  if (more <= 0) return null;
  const me = rows.find((r) => r.mine && !shown.includes(r)) ?? null;
  if (!me) return `and ${more} more`;
  if (me.place === null) return `and ${more} more · you didn’t score`;
  return `and ${more} more · you came ${ordinal(me.place)} with ${scoreText(game, me.score)}`;
}

/**
 * Places: the server's own, when it sent them.
 *
 * Every standings function already returns a `place`, and every one of them
 * breaks a tie on points by time (whoever got there first), so two teams on
 * 128 are second and third, not joint second. That is the answer the board
 * gave while it was live and the Discord post gave when it ended; history
 * must not quietly disagree with both. A row with a place is taken as it is.
 *
 * Without one -- a fixture, or a mode whose function has no place column
 * (team_scores) -- places come from the order and the scores:
 *
 * Equal scores share a place (1, 2, 2, 4) -- except first. If the server has
 * named a winner, the winner is first alone and anybody level with them is
 * second: the tie was broken by something the score does not show (time, for
 * bingo; reaching square 100 first, for snakes), and a history that called two
 * teams first would contradict the Discord post that named one.
 *
 * Nobody is placed on nothing. A score of zero gets no place at all, the same
 * rule the challenge ranking and the bingo standings already follow: a team
 * that never scored did not come fourth, it did not take part in the scoring.
 */
export function placeStandings(game) {
  const rows = game?.standings ?? [];
  const winnerId = game?.winnerId ?? null;
  const out = [];
  rows.forEach((row, i) => {
    const score = Number(row.score ?? 0);
    let place;
    if (!(score > 0) && row.id !== winnerId) {
      place = null;
    } else if (Number.isInteger(row.place) && row.place > 0) {
      place = row.place;
    } else if (i === 0) {
      place = 1;
    } else {
      const prev = out[i - 1];
      const tiedWithPrev = prev.place !== null && Number(prev.score ?? 0) === score;
      // Level with the one above shares its place, unless that place is the
      // winner's, which is never shared.
      const prevIsWinner = winnerId !== null && prev.id === winnerId;
      place = tiedWithPrev && !(prevIsWinner && prev.place === 1) ? prev.place : i + 1;
    }
    out.push({
      ...row,
      score,
      place,
      winner: winnerId !== null ? row.id === winnerId : i === 0 && place === 1,
      mine: game?.myId != null && row.id === game.myId,
    });
  });
  return out;
}

/**
 * How the result is drawn on the card.
 *
 *   duel   -- exactly two sides: a scoreline, "Red 5 – 3 Blue". Battleships is
 *             always this, and so is any other mode that was played by two.
 *   podium -- three or more: the top three, then "and N more".
 *   empty  -- nobody on it at all, which happens to an event an organiser
 *             ended before anybody scored. Said, rather than drawn as nothing.
 */
export function resultKind(game) {
  const rows = game?.standings ?? [];
  const n = rows.length;
  // Teams on it but not one point between them is the same story as no
  // teams at all, and a podium of three dashes is a worse way to tell it.
  if (n === 0 || !rows.some((r) => Number(r.score ?? 0) > 0)) return 'empty';
  if (n === 2) return 'duel';
  return 'podium';
}

/**
 * What a competitor is called: a team, or -- in a challenge played alone --
 * a player. The word is used in the counts ("6 teams", "14 players").
 */
export function competitorWord(game, n) {
  const solo = game?.mode === 'challenge' && game?.solo === true;
  const word = solo ? 'player' : 'team';
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/**
 * A score in the words of its own mode.
 *
 * The number on its own means nothing across modes -- 14 is a lot of bingo
 * tiles and very few hits of xp -- so every score carries its unit. `short` is
 * for the scoreline and the podium, where the unit is already said once in the
 * card's meta line and repeating it on every figure is noise.
 */
export function scoreText(game, score, { short = false } = {}) {
  const n = Number(score ?? 0);
  switch (game?.mode) {
    case 'bingo':
      if (game.lineBonus > 0) return short ? `${n}` : `${n} ${n === 1 ? 'point' : 'points'}`;
      return short ? `${n}` : `${n} ${n === 1 ? 'tile' : 'tiles'}`;
    case 'snakes':
      // The square they ended on. 100 is the finish, and a team on it won.
      return short ? `${n}` : `square ${n}`;
    case 'territory':
      // territory_standings' `score`: places held plus the bonus for every
      // whole region, so it is points, not a count of places.
      return short ? `${n}` : `${n} ${n === 1 ? 'point' : 'points'}`;
    case 'regions':
      return short ? `${n}` : `${n} ${n === 1 ? 'point' : 'points'}`;
    case 'battleships':
      return short ? `${n}` : `${n} ${n === 1 ? 'ship' : 'ships'} sunk`;
    case 'challenge':
      return figureText(game, n);
    default:
      return `${n}`;
  }
}

/**
 * The unit a whole card is scored in, said once in its meta line so the
 * figures below it can be bare numbers.
 */
export function scoredOn(game) {
  switch (game?.mode) {
    case 'bingo': return game.lineBonus > 0 ? 'most points' : 'most tiles';
    case 'snakes': return 'first to 100';
    case 'territory': return 'biggest empire';
    case 'regions': return 'most points';
    case 'battleships': return 'ships sunk';
    case 'challenge':
      if (game?.rankedBy === 'declared') return game?.declaredLabel || 'declared figure';
      return 'gained on the hiscores';
    default: return null;
  }
}

/**
 * A challenge figure: gp in tenths of a million (lib/millions.js), anything
 * else a count. Large counts are shortened the way players say them -- 1.2M
 * xp, not 1,204,331 -- because a podium has room for six characters.
 */
function figureText(game, n) {
  if (game?.unit === 'gp') {
    const m = n / 10;
    // A team's loot over a week runs into billions, and "4125m" is a number
    // nobody in the clan says out loud.
    if (m >= 1000) return `${trim(m / 1000)}b`;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}m`;
  }
  if (n >= 1e6) return `${trim(n / 1e6)}M`;
  if (n >= 1e4) return `${trim(n / 1e3)}k`;
  return n.toLocaleString('en-GB');
}

const trim = (v) => (v >= 100 ? Math.round(v).toString() : v.toFixed(1).replace(/\.0$/, ''));

/**
 * How full a competitor's bar is, 0..1.
 *
 * Against the mode's own ceiling where it has one -- 25 tiles on a 5x5 card,
 * square 100, 64 places -- so a bar says how close they came, not just who
 * was ahead. A challenge has no ceiling and is drawn against the leader.
 */
export function barShare(game, row, rows) {
  const score = Number(row?.score ?? 0);
  const ceiling = Number(game?.outOf) > 0
    ? Number(game.outOf)
    : Math.max(0, ...(rows ?? []).map((r) => Number(r.score ?? 0)));
  if (!(ceiling > 0)) return 0;
  return Math.max(0, Math.min(1, score / ceiling));
}

/** 1st, 2nd, 3rd, 4th … 11th, 12th, 13th … 21st. */
export function ordinal(n) {
  const v = Math.abs(n) % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  switch (n % 10) {
    case 1: return `${n}st`;
    case 2: return `${n}nd`;
    case 3: return `${n}rd`;
    default: return `${n}th`;
  }
}

/**
 * When it ended, for ordering.
 *
 * `endedAt` where the server knows it (ends_at for a timed event, or the
 * game_finished event's own time). Failing that the start, and failing that
 * the day it was made -- the only date every row is sure to have.
 */
export function endedTime(game) {
  for (const iso of [game?.endedAt, game?.startsAt, game?.createdAt]) {
    const t = iso ? Date.parse(iso) : NaN;
    if (!Number.isNaN(t)) return t;
  }
  return 0;
}

/** Newest first, by when it ended. */
export function sortHistory(games) {
  return [...(games ?? [])].sort((a, b) => endedTime(b) - endedTime(a));
}

/**
 * All of it, or only the ones this player was in. "Yours" is decided by
 * `myId` -- a team they were rostered on or an entry they made -- which the
 * server fills in per caller, so the same list answers both questions.
 */
export function filterHistory(games, which) {
  const all = games ?? [];
  return which === 'mine' ? all.filter((g) => g?.myId != null) : all;
}
