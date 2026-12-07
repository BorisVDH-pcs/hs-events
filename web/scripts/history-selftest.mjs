import assert from 'node:assert/strict';
import {
  barShare, battleBoards, bingoCards, boardSquare, competitorWord, filterHistory, fromServer, gameLink, ordinal, regionMaps, snakesBoard, territoryFinal,
  placeStandings, restText, resultKind, scoreText, sortHistory,
} from '../src/lib/history.js';

// ---- The server's row, in the cards' shape ----
//
// game_history() (20261207150000) speaks snake_case and jsonb; the cards read
// camelCase. A field dropped here does not throw -- the card just quietly
// loses its unit, its winner or its "you" badge -- so the mapping is pinned.

{
  const row = fromServer({
    game_id: 'g', name: 'Clan Bingo', mode: 'bingo',
    starts_at: '2026-11-01T00:00Z', ended_at: '2026-11-14T00:00Z', created_at: '2026-10-30T00:00Z',
    winner_id: 'red', my_id: 'blue', out_of: 9, board_size: 3,
    solo: null, ranked_by: null, metric: null, metrics: null, declared_label: null, unit: null,
    unreadable: false,
    standings: [
      { id: 'red', name: 'Red', score: 4, place: 1, players: 2, done: [0, 1, 2, 3] },
      { id: 'blue', name: 'Blue', score: 2, place: 2, players: 2, done: [0, 5] },
    ],
  });
  assert.equal(row.gameId, 'g');
  assert.equal(row.gameName, 'Clan Bingo');
  assert.equal(row.endedAt, '2026-11-14T00:00Z');
  assert.equal(row.winnerId, 'red');
  assert.equal(row.myId, 'blue');
  assert.equal(row.outOf, 9);
  assert.equal(row.boardSize, 3);
  assert.deepEqual(row.standings[1], { id: 'blue', name: 'Blue', score: 2, place: 2, players: 2, done: [0, 5] });
  assert.deepEqual(placeStandings(row).map((r) => [r.place, r.winner, r.mine]),
    [[1, true, false], [2, false, true]], 'and the places, winner and "you" survive the trip');
}

{
  // A challenge, with the figures as the jsonb bigints they arrive as.
  const row = fromServer({
    game_id: 'c', name: 'Loot race', mode: 'challenge', solo: true, ranked_by: 'declared',
    declared_label: 'Loot', unit: 'gp', metric: null, metrics: [],
    standings: [{ id: 'p1', name: 'Zezima', score: 2500, place: 1, players: 1 }],
  });
  assert.equal(row.unit, 'gp');
  assert.equal(row.metrics, null, 'an empty metrics list is no list: the single metric names it');
  assert.equal(scoreText(row, row.standings[0].score), '250m');
}

{
  // Whatever arrives, a card can be drawn from it.
  const row = fromServer({ game_id: 'x', mode: 'territory', unreadable: true });
  assert.deepEqual(row.standings, []);
  assert.equal(row.unreadable, true);
  assert.equal(resultKind(row), 'empty');
  assert.equal(fromServer({ standings: [{ score: '7' }] }).standings[0].score, 7);
}

// ---- Places ----
//
// The rules that decide who a history card calls first. They go quietly wrong
// rather than loudly: a wrong place still draws, it just contradicts the
// Discord post that announced the result.

const places = (game) => placeStandings(game).map((r) => r.place);

// The server's own place is taken as it is. Every standings function breaks
// a tie on points by time, so 128 and 128 are second and third.
assert.deepEqual(places({
  winnerId: 'a',
  standings: [
    { id: 'a', score: 142, place: 1 },
    { id: 'b', score: 128, place: 2 },
    { id: 'c', score: 128, place: 3 },
  ],
}), [1, 2, 3], 'server places win over equal scores');

// Without places, equal scores share one -- but never first, once the server
// has named a winner: the tie was broken by something the score cannot show.
assert.deepEqual(places({
  winnerId: 'a',
  standings: [
    { id: 'a', score: 19 }, { id: 'b', score: 19 }, { id: 'c', score: 14 },
    { id: 'd', score: 14 }, { id: 'e', score: 9 },
  ],
}), [1, 2, 3, 3, 5], 'level with the winner is second; level below shares');

// Nobody is placed on nothing.
assert.deepEqual(places({
  winnerId: 'a',
  standings: [{ id: 'a', score: 3 }, { id: 'b', score: 0 }],
}), [1, null], 'a zero score gets no place');

// No winner named (nobody scored, or an older row): first by score is first.
{
  const rows = placeStandings({ winnerId: null, standings: [{ id: 'a', score: 5 }, { id: 'b', score: 2 }] });
  assert.equal(rows[0].winner, true, 'the top scorer wins when the server named nobody');
  assert.equal(rows[1].winner, false);
}

// "Mine" comes from myId alone.
{
  const rows = placeStandings({ myId: 'b', standings: [{ id: 'a', score: 5 }, { id: 'b', score: 2 }] });
  assert.deepEqual(rows.map((r) => r.mine), [false, true]);
}

// ---- How a card is drawn ----

assert.equal(resultKind({ standings: [] }), 'empty', 'no standings: said, not drawn');
assert.equal(resultKind({ standings: [{ score: 0 }, { score: 0 }] }), 'empty',
  'teams on it but nobody scored is the same story');
assert.equal(resultKind({ standings: [{ score: 5 }, { score: 3 }] }), 'duel', 'two sides: a scoreline');
assert.equal(resultKind({ standings: [{ score: 5 }, { score: 3 }, { score: 1 }] }), 'podium');

assert.equal(competitorWord({ mode: 'bingo' }, 5), '5 teams');
assert.equal(competitorWord({ mode: 'challenge', solo: true }, 14), '14 players');
assert.equal(competitorWord({ mode: 'challenge', solo: false }, 1), '1 team');

// ---- Scores in their own words ----

assert.equal(scoreText({ mode: 'bingo' }, 1), '1 tile');
assert.equal(scoreText({ mode: 'bingo' }, 19), '19 tiles');
assert.equal(scoreText({ mode: 'bingo' }, 19, { short: true }), '19');
assert.equal(scoreText({ mode: 'snakes' }, 87), 'square 87');
// territory_standings' score is places + region bonus: points, not places.
assert.equal(scoreText({ mode: 'territory' }, 31), '31 points');
assert.equal(scoreText({ mode: 'battleships' }, 1), '1 ship sunk');
assert.equal(scoreText({ mode: 'challenge' }, 412800), '413k');
assert.equal(scoreText({ mode: 'challenge' }, 2412330), '2.4M');
assert.equal(scoreText({ mode: 'challenge' }, 950), '950');
// gp is stored in tenths of a million (lib/millions.js).
assert.equal(scoreText({ mode: 'challenge', unit: 'gp' }, 2505), '250.5m');
assert.equal(scoreText({ mode: 'challenge', unit: 'gp' }, 41250), '4.1b');

// ---- Bars ----

assert.equal(barShare({ outOf: 25 }, { score: 19 }, []), 19 / 25, 'against the mode ceiling');
assert.equal(barShare({}, { score: 50 }, [{ score: 200 }, { score: 50 }]), 0.25, 'or the leader');
assert.equal(barShare({}, { score: 0 }, [{ score: 0 }]), 0, 'and never NaN');

// ---- Order and filter ----

{
  const list = sortHistory([
    { gameId: 'old', endedAt: '2026-01-01' },
    { gameId: 'new', endedAt: '2026-11-01' },
    { gameId: 'undated', createdAt: '2026-06-01' },
  ]);
  assert.deepEqual(list.map((g) => g.gameId), ['new', 'undated', 'old'],
    'newest first, falling back to the day it was made');
  assert.deepEqual(
    filterHistory([{ gameId: 'a', myId: 't1' }, { gameId: 'b', myId: null }], 'mine').map((g) => g.gameId),
    ['a'],
  );
}

assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 103].map(ordinal),
  ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '103rd']);

// ---- A battleships' boards (20261207170000) ----
//
// Each board is drawn from the shooter's chair: the one under a team's name
// is the OTHER side's fleet with this team's shots on it, so it lines up with
// this team's figure in the scoreline. Getting that backwards draws every
// board under the wrong name, and nothing would throw.

{
  const row = fromServer({
    game_id: 'b', mode: 'battleships', board_size: 3, winner_id: 'red', my_id: 'blue', out_of: 2,
    standings: [
      // Red's own fleet, and Blue's shots at it: one hit, one miss. Blue
      // uncovered three tiles on it: the two it fired at and one it
      // previewed; the fourth it never went for.
      { id: 'red', name: 'Red', score: 2, place: 1, fleet: [[0, 1], [8]], hit: [0], miss: [4],
        art: [{ i: 0, icon: 'aggy', name: 'Aggy', seen: true },
              { i: 4, icon: null, name: 'Undrawn', seen: true },
              { i: 7, icon: 'artio', name: 'Artio', seen: true },
              { i: 3, icon: 'obor', name: 'Obor', seen: false },
              { icon: 'junk' }] },
      // Blue's fleet, every square of it hit by Red.
      { id: 'blue', name: 'Blue', score: 1, place: 2, fleet: [[2, 5], [6]], hit: [2, 5, 6], miss: [] },
    ],
  });
  assert.deepEqual(row.standings[0].fleet, [[0, 1], [8]], 'the fleet survives fromServer');
  const [red, blue] = battleBoards(row);
  assert.equal(red.shooter.name, 'Red');
  assert.equal(red.target.name, 'Blue', 'Red’s board is the fleet Red was firing at');
  assert.equal(red.sunk, 2, 'both of Blue’s ships went down');
  assert.equal(red.shots, 3);
  assert.equal(blue.target.name, 'Red');
  assert.equal(blue.sunk, 0, 'one hit on a two is not a sunk ship');
  assert.equal(blue.shots, 2);
  assert.ok(red.shooter.winner && blue.shooter.mine, 'and the winner and "you" ride along');

  assert.deepEqual(boardSquare(blue, 0),
    { hull: true, sunk: false, shot: 'hit', tile: { icon: 'aggy', name: 'Aggy', seen: true } },
    'Blue’s board is Red’s fleet, with its tiles on it');
  assert.deepEqual(boardSquare(blue, 3).tile, { icon: 'obor', name: 'Obor', seen: false },
    'a tile Blue never went for is there too, not seen');
  assert.deepEqual(boardSquare(blue, 1), { hull: true, sunk: false, shot: null, tile: null },
    'a square never fired at still shows its hull: the reveal');
  assert.deepEqual(boardSquare(blue, 4),
    { hull: false, sunk: false, shot: 'miss', tile: { icon: null, name: 'Undrawn', seen: true } },
    'a tile with no picture yet is still a tile');
  assert.deepEqual(boardSquare(blue, 7).tile, { icon: 'artio', name: 'Artio', seen: true },
    'a previewed tile, never fired at, was seen');
  assert.equal(blue.art.size, 4, 'an entry with no square is dropped');
  assert.deepEqual(boardSquare(red, 6), { hull: true, sunk: true, shot: 'hit', tile: null },
    'Red uncovered nothing: an older server, or no art sent, draws plain squares');
  assert.deepEqual(boardSquare(red, 3), { hull: false, sunk: false, shot: null, tile: null });
}

{
  // Nothing to draw: no fleets from an older server, another mode, a size.
  const old = fromServer({ mode: 'battleships', board_size: 10,
    standings: [{ id: 'a', score: 5 }, { id: 'b', score: 3 }] });
  assert.equal(battleBoards(old), null, 'an older server sent no fleets');
  assert.equal(battleBoards(fromServer({ mode: 'battleships',
    standings: [{ id: 'a', fleet: [] }, { id: 'b', fleet: [] }] })), null, 'no board size');
  assert.equal(battleBoards({ mode: 'bingo', boardSize: 5, standings: [] }), null);
}

// ---- A bingo's cards and a snakes' board, with their tiles ----
//
// 20261207210000 sends a bingo's card tile by tile and a snakes' board with
// its snakes and ladders. Every team's card is the same card; only what it
// finished differs.

{
  const row = fromServer({
    game_id: 'k', mode: 'bingo', board_size: 2, winner_id: 'a', my_id: 'b', out_of: 4,
    tiles: [{ i: 0, icon: 'aggy', name: 'Aggy' }, { i: 1, icon: null, name: 'Undrawn' },
            { i: 3, icon: 'obor', name: 'Obor' }, null],
    standings: [
      { id: 'a', name: 'A', score: 3, place: 1, done: [0, 1, 3] },
      { id: 'b', name: 'B', score: 1, place: 2, done: [3] },
    ],
  });
  assert.equal(row.tiles.length, 3, 'a broken tile entry is dropped');
  const [a, b] = bingoCards(row);
  assert.equal(a.row.name, 'A', 'in finishing order');
  assert.equal(a.done, 3);
  assert.deepEqual(a.squares.map((q) => q.done), [true, true, false, true]);
  assert.deepEqual(b.squares[0], { i: 0, tile: { icon: 'aggy', name: 'Aggy' }, done: false },
    'the same card for every team, finished or not');
  assert.equal(b.squares[2].tile, null, 'a square with no tile is drawn empty');
  assert.ok(b.row.mine && a.row.winner, 'the winner and "you" ride along');
  assert.equal(bingoCards({ ...row, tiles: null }), null, 'an older server: the plain squares');
  assert.equal(bingoCards({ ...row, mode: 'snakes' }), null);
}

{
  const row = fromServer({
    game_id: 's', mode: 'snakes', winner_id: 'g', my_id: 'r', out_of: 100,
    tiles: [{ position: 2, icon: 'kraken', name: 'Kraken' }, { name: 'no square' }],
    jumps: [{ from: 4, to: 14 }, { from: 62, to: 19 }, { from: 'x', to: 1 }],
    standings: [
      { id: 'g', name: 'Green', score: 100, place: 1, slot: 2 },
      { id: 'r', name: 'Red', score: 52, place: 2, slot: 1 },
    ],
  });
  const board = snakesBoard(row);
  assert.deepEqual(board.tiles, [{ position: 2, icon: 'kraken', name: 'Kraken' }], 'tasks by square');
  assert.deepEqual(board.jumps, [{ from: 4, to: 14 }, { from: 62, to: 19 }], 'its snakes and ladders');
  assert.deepEqual(board.teams.map((t) => [t.id, t.slot, t.board_tile]), [['g', 2, 100], ['r', 1, 52]],
    'every team in its own colour, on the square it ended on');
  assert.deepEqual(board.shown, { g: 100, r: 52 });
  assert.equal(board.myTeamId, 'r', 'and "you" picked out');
  assert.equal(snakesBoard({ ...row, jumps: null }), null, 'an older server: no board');
  assert.equal(snakesBoard({ ...row, mode: 'bingo' }), null);
}

// ---- The line under the podium ----

{
  const game = {
    mode: 'challenge', winnerId: 'a', myId: 'me',
    standings: [
      { id: 'a', name: 'A', score: 30 }, { id: 'b', name: 'B', score: 20 },
      { id: 'c', name: 'C', score: 10 }, { id: 'd', name: 'D', score: 5 },
      { id: 'me', name: 'Me', score: 0 },
    ],
  };
  const rows = placeStandings(game);
  const top = rows.slice(0, 3);
  assert.equal(restText(game, rows, top), 'and 2 more · you didn’t score',
    'never "unplaced on 0"');
  const scored = { ...game, standings: game.standings.map((s) => (s.id === 'me' ? { ...s, score: 4 } : s)) };
  const rows2 = placeStandings(scored);
  assert.equal(restText(scored, rows2, rows2.slice(0, 3)), 'and 2 more · you came 5th with 4');
  const outsider = { ...game, myId: null };
  const rows3 = placeStandings(outsider);
  assert.equal(restText(outsider, rows3, rows3.slice(0, 3)), 'and 2 more');
  assert.equal(restText(game, rows, rows), null, 'nobody left out, no line');
}

// ---- Where a card's link goes (20261207190000) ----
//
// Everybody may look at a finished board game now, read only. The link opens
// it on the player's own team when they played, otherwise on the winner's.

{
  const bingo = {
    gameId: 'g', mode: 'bingo', winnerId: 'red', myId: null,
    standings: [{ id: 'red', name: 'Red', score: 4 }, { id: 'blue', name: 'Blue', score: 2 }],
  };
  assert.deepEqual(gameLink(bingo),
    { kind: 'spectate', label: 'View the game', teamId: 'red', teamName: 'Red', myTeamId: null },
    'an outsider starts on the winner');
  assert.deepEqual(gameLink({ ...bingo, myId: 'blue' }),
    { kind: 'spectate', label: 'View the game', teamId: 'blue', teamName: 'Blue', myTeamId: 'blue' },
    'a player starts on their own team, and it is known to be theirs');
  assert.deepEqual(gameLink({ gameId: 'c', mode: 'challenge', myId: null, standings: [] }),
    { kind: 'open', label: 'View the event' }, 'a challenge is just opened: its page is anybody’s');
  assert.deepEqual(gameLink({ gameId: 'f', mode: 'bingo', myId: 'me', standings: [] }),
    { kind: 'open', label: 'Open the board' }, 'the fallback row is the player’s own game');
  assert.equal(gameLink({ gameId: 'x', mode: 'bingo', myId: null, standings: [] }), null,
    'nothing to start on, nowhere to go');
}

// ---- A territory's and a Region Bingo's final map (20261207220000) ----

{
  const row = fromServer({
    game_id: 'land', mode: 'territory', winner_id: 'iron', my_id: 'red',
    territory: {
      owners: [
        { place: 'lumbridge', team_id: 'red', home: true },
        { place: 'canifis', team_id: 'iron', home: true },
        { place: 'barrows', team_id: 'iron', home: false },
        { place: 'nowhere' },
      ],
      bonuses: { misthalin: 3, morytania: '4' },
      captures: [{ place: 'barrows' }],
    },
    standings: [
      { id: 'iron', name: 'Iron Men', score: 2, place: 1, slot: 2, places: 2, bonus: 0 },
      { id: 'red', name: 'Red', score: 1, place: 2, slot: 1, places: 1, bonus: 0 },
    ],
  });
  assert.equal(row.territory.owners.length, 3, 'an owner with no place or team is dropped');
  assert.equal(row.standings[0].places, 2);
  assert.equal(row.standings[0].bonus, 0);
  const map = territoryFinal(row);
  assert.equal(map.owners.get('barrows'), 'iron');
  assert.equal(map.owners.get('lumbridge'), 'red', 'homes are held too');
  assert.deepEqual([...map.homes], [['red', 'lumbridge'], ['iron', 'canifis']]);
  assert.equal(map.bonuses.get('morytania'), 4, 'bonuses as numbers');
  assert.equal(map.myTeamId, 'red');
  assert.deepEqual(map.teams.map((t) => [t.id, t.slot, t.home, t.initial]),
    [['iron', 2, 'canifis', 'I'], ['red', 1, 'lumbridge', 'R']], 'each team with its colour, home and crest');
  assert.equal(territoryFinal({ ...row, territory: null }), null, 'an older server: no map');
  assert.equal(territoryFinal({ ...row, mode: 'regions' }), null);
  assert.equal(fromServer({ mode: 'bingo' }).territory, null);
}

{
  const region = (key, opened, points, extra = {}) => ({
    key, opened, points, complete: points >= 10, funds: false, funded_by: null, total: 20, need: 10, ...extra,
  });
  const row = fromServer({
    game_id: 'realm', mode: 'regions', winner_id: 'zam', my_id: null,
    standings: [
      { id: 'zam', name: 'Zammy', score: 25, place: 1, slot: 1,
        regions_open: ['misthalin', 'asgarnia'],
        regions: [region('misthalin', true, 15, { funds: true }), region('asgarnia', true, 10), { opened: true }] },
      { id: 'sara', name: 'Sara', score: 4, place: 2, slot: 2,
        regions_open: ['misthalin'], regions: [region('misthalin', true, 4)] },
    ],
  });
  assert.equal(row.standings[0].regions.length, 2, 'a region with no key is dropped');
  assert.deepEqual(row.standings[0].regionsOpen, ['misthalin', 'asgarnia']);
  const maps = regionMaps(row);
  assert.equal(maps.start, 'zam', 'an outsider starts on the winner');
  assert.equal(regionMaps({ ...row, myId: 'sara' }).start, 'sara', 'a player on their own team');
  const zam = maps.teams[0].view.regions;
  assert.equal(zam.size, 11, 'every region on the map');
  assert.equal(zam.get('misthalin').points, 15);
  assert.equal(zam.get('misthalin').funds, true);
  assert.equal(zam.get('asgarnia').complete, true);
  assert.equal(zam.get('kandarin').opened, false, 'a region the server did not send is unopened');
  assert.equal(maps.teams[1].view.regions.get('misthalin').complete, false);
  assert.deepEqual(maps.presence.get('misthalin').map((t) => t.id), ['zam', 'sara'], 'the dots: who opened it');
  assert.deepEqual(maps.presence.get('asgarnia').map((t) => t.id), ['zam']);
  assert.deepEqual(maps.presence.get('kandarin'), []);
  assert.equal(regionMaps({ ...row, standings: row.standings.map(({ regions, ...s }) => s) }), null,
    'an older server: no map');
  assert.equal(regionMaps({ ...row, mode: 'territory' }), null);
}

console.log('history self-test passed');
