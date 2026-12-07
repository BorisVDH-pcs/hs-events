// Game history (Boris, 2026-12-07; supabase/migrations/20261207150000_game_history.sql).
//
// Every finished event, everybody's, as a result: game_history() reads each
// mode's own standings function and hands Home one list. Offline, on the
// replay of every migration.
//
// Bingo is finished the way the console finishes it (admin_end_game) and
// Region Bingo through its own finisher, so the winner is the one the real
// rules pick. The other modes have their end state written directly: what is
// under test is the reading, and playing a battleships fleet to the bottom
// through the RPCs would test fire_tile, not this.
//
//   node history.test.mjs

import { addBingo, buildGame } from './fixture.mjs';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  cond ? pass++ : fail++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond ? '' : '  -- ' + extra}`);
};
const S = (v) => JSON.stringify(v);

const base = await buildGame({ dink: false });
const { db, ids, site, g: regions, team: rTeam, T } = base;
const { gb: bingo, teamB, TB, solo } = await addBingo(base);

const history = async (who, limit) => (await site(who,
  limit ? 'select game_history($1) j' : 'select game_history() j', limit ? [limit] : []))[0].j;
const find = (list, id) => list.find((r) => r.game_id === id);
const complete = (teamId, tileId, at) => db.query(
  `insert into tile_claims (team_id, tile_id, status, fired_at) values ($1, $2, 'completed', $3)`,
  [teamId, tileId, at]);
const endedAt = (game, at) => db.query('update games set ended_at = $2 where id = $1', [game, at]);

// ------------------------------------------------------------- nothing yet
ok('nothing finished yet: an empty list', S(await history(ids.out)) === '[]');

// ------------------------------------------------------------------- bingo
// Red finishes the top row and the first square of the second; Blue the
// first square and the third of the second row. Ended by the organiser.
await site(ids.org, 'select start_game($1)', [bingo]);
await complete(teamB.Red, TB.whip, '2026-12-01T10:00Z');
await complete(teamB.Red, TB.pickaxe, '2026-12-01T11:00Z');
await complete(teamB.Red, TB.zulrah, '2026-12-01T12:00Z');
await complete(teamB.Red, TB.bones, '2026-12-01T13:00Z');
await complete(teamB.Blue, TB.whip, '2026-12-01T10:30Z');
await complete(teamB.Blue, TB.visage, '2026-12-01T10:45Z');
ok('a running bingo is not history', !find(await history(ids.out), bingo));
await site(ids.org, 'select admin_end_game($1)', [bingo]);
await endedAt(bingo, '2026-12-02T20:00Z');

{
  const row = find(await history(ids.out), bingo);
  ok('a finished bingo is history, to somebody who was not in it', Boolean(row));
  ok('with its card size and what a full bar means', row?.board_size === 3 && row?.out_of === 9, S(row));
  ok('the winner is the one admin_end_game picked', row?.winner_id === teamB.Red, S(row?.winner_id));
  ok('and the outsider is in none of it', row?.my_id === null);
  const [first, second] = row?.standings ?? [];
  ok('standings come by place, with their score',
     first?.name === 'Red' && first?.score === 4 && first?.place === 1
     && second?.name === 'Blue' && second?.score === 2 && second?.place === 2, S(row?.standings));
  ok('each team says how many played', first?.players === 2 && second?.players === 2);
  ok('the squares done are the card in reading order, not tiles.position',
     S(first?.done) === S([0, 1, 2, 3]) && S(second?.done) === S([0, 5]), S([first?.done, second?.done]));
  // The card itself (20261207210000): every tile, in the same reading order.
  const tiles = row?.tiles ?? [];
  ok('the card comes with its tiles, every one, in reading order',
     tiles.length === 9 && S(tiles.map((t) => t.i)) === S([0, 1, 2, 3, 4, 5, 6, 7, 8]), S(tiles));
  ok('named, so a square done is a task you can read',
     tiles.find((t) => t.i === 0)?.name === 'Whip' && 'icon' in (tiles[0] ?? {}), S(tiles[0]));
  ok('and no snakes and ladders on a bingo', row?.jumps === null, S(row?.jumps));
}
ok('a player on Red finds Red is theirs', find(await history(ids.red), bingo)?.my_id === teamB.Red);
ok('a player on Blue finds Blue', find(await history(solo.id), bingo)?.my_id === teamB.Blue);

// ------------------------------------------------------------ region bingo
await complete(rTeam.Red, T.barrows, '2026-12-03T10:00Z');  // worth 5
await complete(rTeam.Red, T.whip, '2026-12-03T11:00Z');     // worth 2
await complete(rTeam.Blue, T.helmet, '2026-12-03T10:30Z');  // worth 3
await db.query(`select finish_regions($1, 'admin')`, [regions]);
await endedAt(regions, '2026-12-04T20:00Z');
{
  const row = find(await history(ids.out), regions);
  ok('a finished Region Bingo is history, scored in points',
     row?.standings?.[0]?.name === 'Red' && row?.standings?.[0]?.score === 7
     && row?.standings?.[1]?.score === 3, S(row?.standings));
  ok('its winner is finish_regions’ pick', row?.winner_id === rTeam.Red);
  ok('and there is no ceiling to draw against', row?.out_of === null && row?.board_size === null);
}
{
  // The final map (20261207220000): every region as each team's own map
  // shows it once the game is over. Red opened Misthalin; Blue never opened
  // anything, and its helmet still counts where it lies.
  await db.query(`insert into region_unlocks (game_id, team_id, region, opened_by_name, opened_at)
                  values ($1, $2, 'misthalin', 'Red Cap', '2026-12-03T09:00Z')`, [regions, rTeam.Red]);
  const row = find(await history(ids.out), regions);
  const red = row?.standings?.find((s) => s.id === rTeam.Red);
  const blue = row?.standings?.find((s) => s.id === rTeam.Blue);
  const totals = Object.fromEntries((await db.query(
    'select region, total, need from regions_totals($1)', [regions])).rows.map((t) => [t.region, t]));
  ok('a Region Bingo team has every region, in map order',
     red?.regions?.length === 11 && red.regions[0].key === 'misthalin' && blue?.regions?.length === 11,
     S(red?.regions?.map((r) => r.key)));
  const redM = red?.regions?.[0];
  const blueM = blue?.regions?.[0];
  ok('Red’s Misthalin: opened, its points, out of the whole region, over the line',
     redM?.opened === true && redM?.points === 7 && redM?.total === totals.misthalin.total
     && redM?.need === totals.misthalin.need && redM?.complete === (7 >= totals.misthalin.need)
     && redM?.funds === false && redM?.funded_by === null, S([redM, totals.misthalin]));
  ok('Blue’s: never opened, its points still counted',
     blueM?.opened === false && blueM?.points === 3, S(blueM));
  ok('the regions each team opened, for the dots under a name',
     S(red?.regions_open) === S(['misthalin']) && S(blue?.regions_open) === S([]), S([red?.regions_open, blue?.regions_open]));
  ok('and each team’s colour', Number.isInteger(red?.slot) && Number.isInteger(blue?.slot) && red.slot !== blue.slot);
  ok('a Region Bingo has no territory map', row?.territory === null);
}

// ------------------------------------------------------------ hidden games
await site(ids.org, 'select admin_set_game_hidden($1, true)', [regions]);
ok('a hidden game is nobody’s history who was not in it', !find(await history(ids.out), regions));
ok('but its roster still sees it', Boolean(find(await history(ids.red), regions)));
ok('and so does its organiser', Boolean(find(await history(ids.org), regions)));
await site(ids.org, 'select admin_set_game_hidden($1, false)', [regions]);

// ------------------------------------------------------------- battleships
const newGame = async (name, mode, teams = ['A', 'B']) => (await site(ids.org,
  'select admin_new_game($1, $2, $3, 10::smallint, null) id', [name, mode, teams]))[0].id;
const teamsOf = async (game) => Object.fromEntries((await db.query(
  'select name, id from teams where game_id = $1', [game])).rows.map((r) => [r.name, r.id]));

const raid = await newGame('Raid', 'battleships', ['Alpha', 'Zulu']);
const rt = await teamsOf(raid);

// The boards (20261207170000). Fleets can only be written in placement
// (freeze_fleet_after_placement), so they go in first. Alpha: a two across
// the top-left corner and a three down the first column; Zulu: a two in the
// bottom-right corner.
await db.query(`update games set status = 'placement' where id = $1`, [raid]);
const ship = async (team, cells) => {
  const id = (await db.query('insert into ships (team_id, size) values ($1, $2) returning id',
    [team, cells.length])).rows[0].id;
  for (const [row, col] of cells) {
    await db.query('insert into ship_cells (ship_id, team_id, row, col) values ($1, $2, $3, $4)',
      [id, team, row, col]);
  }
};
await ship(rt.Alpha, [[3, 1], [4, 1], [5, 1]]);
await ship(rt.Alpha, [[1, 1], [1, 2]]);
await ship(rt.Zulu, [[10, 9], [10, 10]]);
const tile = async (row, col) => (await db.query(
  `insert into tiles (game_id, row, col, name) values ($1, $2, $3, 'Task') returning id`,
  [raid, row, col])).rows[0].id;
const sq = {};
for (const [row, col] of [[1, 1], [1, 2], [2, 5], [3, 1], [10, 9], [10, 10]]) sq[`${row},${col}`] = await tile(row, col);

// Zulu won. team_scores sorts by name, which would put Alpha first.
await db.query(`update games set status = 'finished', winner_team_id = $2, ended_at = '2026-11-20T20:00Z'
                 where id = $1`, [raid, rt.Zulu]);
const shoot = (team, at, result) => db.query(
  `insert into tile_claims (team_id, tile_id, status, result, fired_at) values ($1, $2, 'fired', $3, now())`,
  [team, sq[at], result]);
await shoot(rt.Zulu, '1,1', 'hit');
await shoot(rt.Zulu, '1,2', 'hit');
await shoot(rt.Zulu, '3,1', 'hit');
await shoot(rt.Zulu, '2,5', 'miss');
await shoot(rt.Alpha, '10,10', 'hit');
await shoot(rt.Alpha, '1,1', 'miss');     // the same square, on the other board
// Claimed but never fired: not a shot.
await db.query(`insert into tile_claims (team_id, tile_id, status) values ($1, $2, 'active')`,
  [rt.Alpha, sq['10,9']]);
{
  const row = find(await history(ids.out), raid);
  ok('battleships puts the winner first, not the first name',
     row?.standings?.[0]?.id === rt.Zulu && row?.standings?.[0]?.place === 1, S(row?.standings));
  ok('and is out of the fleet', row?.out_of === 5, S(row?.out_of));
  ok('and says how big the board is', row?.board_size === 10, S(row?.board_size));
  const byName = Object.fromEntries((row?.standings ?? []).map((s) => [s.name, s]));
  ok('each team’s fleet, one array per ship, in board order',
     S(byName.Alpha?.fleet) === S([[0, 1], [20, 30, 40]]) && S(byName.Zulu?.fleet) === S([[98, 99]]),
     S([byName.Alpha?.fleet, byName.Zulu?.fleet]));
  ok('with the other side’s hits on it',
     S(byName.Alpha?.hit) === S([0, 1, 20]) && S(byName.Zulu?.hit) === S([99]),
     S([byName.Alpha?.hit, byName.Zulu?.hit]));
  ok('and its misses, never its own shots, never a claim that was not fired',
     S(byName.Alpha?.miss) === S([14]) && S(byName.Zulu?.miss) === S([0]),
     S([byName.Alpha?.miss, byName.Zulu?.miss]));
}
{
  // The tiles on each board (20261207200000): every tile of it, and which of
  // them the shooter uncovered -- locked in, fired or not, or previewed.
  await db.query(`update tiles set icon = 'abyssal_sire', name = 'Sire' where id = $1`, [sq['1,1']]);
  const peeked = await tile(6, 6);
  const secret = await tile(7, 7);
  await db.query(`update tiles set name = 'Peeked' where id = $1`, [peeked]);
  await db.query(`update tiles set name = 'Secret', icon = 'aggy' where id = $1`, [secret]);
  await db.query(`insert into pet_jar_previews (game_id, team_id, tile_id, spent_by) values ($1, $2, $3, $4)`,
    [raid, rt.Alpha, peeked, ids.org]);
  const row = find(await history(ids.out), raid);
  const byName = Object.fromEntries((row?.standings ?? []).map((s) => [s.name, s]));
  const art = (side) => byName[side]?.art ?? [];
  const seen = (side) => art(side).filter((a) => a.seen === true).map((a) => a.i);
  ok('a board carries every tile on it, in reading order',
     S(art('Alpha').map((a) => a.i)) === S([0, 1, 14, 20, 55, 66, 98, 99])
     && S(art('Zulu').map((a) => a.i)) === S([0, 1, 14, 20, 55, 66, 98, 99]), S(byName.Alpha?.art));
  ok('with the picture and the name of each',
     art('Alpha')[0]?.icon === 'abyssal_sire' && art('Alpha')[0]?.name === 'Sire', S(art('Alpha')[0]));
  ok('a tile with no picture yet says so, and keeps its name',
     art('Alpha').find((a) => a.i === 1)?.icon === null
     && art('Alpha').find((a) => a.i === 1)?.name === 'Task', S(art('Alpha')));
  ok('the ones the shooter fired at are marked as seen',
     S(seen('Alpha')) === S([0, 1, 14, 20]), S(seen('Alpha')));
  ok('and so are the ones it locked in but never fired, and the ones it previewed',
     S(seen('Zulu')) === S([0, 55, 98, 99]), S(seen('Zulu')));
  const hidden = art('Alpha').find((a) => a.i === 66);
  ok('a tile nobody went for is on the board too, named, but not seen',
     hidden?.name === 'Secret' && hidden?.icon === 'aggy' && hidden?.seen === false, S(hidden));
  ok('nor does a team’s own pick count as seen on the board it was hit on',
     !seen('Alpha').includes(55), S(seen('Alpha')));

  // The board itself (tiles_for_team): the whole of it once the game is over,
  // and none of it that nobody uncovered while it runs.
  const tileOn = async (team, id) => ((await site(ids.org,
    'select admin_board_for_team($1, $2) j', [raid, team]))[0].j?.tiles ?? []).find((t) => t.id === id);
  {
    const t = await tileOn(rt.Alpha, secret);
    ok('a finished battleships board shows every tile, named and drawn',
       t?.revealed === true && t?.name === 'Secret' && t?.icon === 'aggy' && t?.claim_id === null, S(t));
  }
  await db.query(`update games set status = 'active' where id = $1`, [raid]);
  {
    const t = await tileOn(rt.Alpha, secret);
    ok('while it runs, a tile nobody uncovered is still a blank square',
       t?.revealed === false && t?.name === null && t?.icon === null, S(t));
    const p = await tileOn(rt.Alpha, peeked);
    ok('and a previewed one still only to the team that previewed it',
       p?.name === 'Peeked' && (await tileOn(rt.Zulu, peeked))?.name === null, S(p));
  }
  await db.query(`update games set status = 'finished' where id = $1`, [raid]);
}
{
  // The same fleets are still secret while a game is running: it is not in
  // the list at all, and the table itself still answers only its own team.
  await db.query(`update games set status = 'active' where id = $1`, [raid]);
  ok('a re-opened battleships leaves the list, fleets and all', !find(await history(ids.out), raid));
  await db.query(`update games set status = 'finished' where id = $1`, [raid]);
}
{
  // Bingo still sends no fleet.
  const row = find(await history(ids.out), bingo);
  ok('other modes carry no fleet', row?.standings?.every((s) => !('fleet' in s)), S(row?.standings?.[0]));
}

// ------------------------------------------------------------------ snakes
const sprint = await newGame('Sprint', 'snakes');
const st = await teamsOf(sprint);
await db.query('update teams set board_tile = 64 where id = $1', [st.A]);
await db.query('update teams set board_tile = 100 where id = $1', [st.B]);
await db.query(`update games set status = 'finished', winner_team_id = $2, ended_reason = 'won',
                 ended_at = '2026-11-25T20:00Z' where id = $1`, [sprint, st.B]);
{
  const row = find(await history(ids.out), sprint);
  ok('snakes scores the square they ended on, out of 100',
     row?.out_of === 100 && row?.standings?.[0]?.id === st.B && row?.standings?.[0]?.score === 100
     && row?.standings?.[1]?.score === 64, S(row));
}
{
  // The board (20261207210000): its tasks by square, its snakes and ladders,
  // and each team's colour.
  // tiles.position is generated from row and col.
  const task = (position, name, icon) => db.query(
    `insert into tiles (game_id, row, col, name, icon) values ($1, $2, $3, $4, $5)`,
    [sprint, Math.ceil(position / 10), ((position - 1) % 10) + 1, name, icon]);
  await task(2, 'Kraken', 'kraken');
  await task(57, 'Obor', null);
  await db.query('delete from board_jumps where game_id = $1', [sprint]);
  await db.query('insert into board_jumps (game_id, from_tile, to_tile) values ($1, 4, 14), ($1, 62, 19)', [sprint]);
  const row = find(await history(ids.out), sprint);
  ok('a snakes board comes with its tasks, by square',
     S((row?.tiles ?? []).map((t) => [t.position, t.name, t.icon]))
       === S([[2, 'Kraken', 'kraken'], [57, 'Obor', null]]), S(row?.tiles));
  ok('and its snakes and ladders',
     S((row?.jumps ?? []).map((j) => [j.from, j.to])) === S([[4, 14], [62, 19]]), S(row?.jumps));
  ok('and every team’s colour', (row?.standings ?? []).every((t) => Number.isInteger(t.slot)),
     S(row?.standings));
}

// ---------------------------------------------------------------- territory
const land = await newGame('Land grab', 'territory');
await db.query(`update games set status = 'finished', ended_at = '2026-11-10T20:00Z' where id = $1`, [land]);
{
  // Every team starts on its home place, so the scores are not nought: what
  // matters is that history says exactly what the board's own standings say.
  const row = find(await history(ids.out), land);
  const board = (await site(ids.out, 'select team_id, score, place from territory_standings($1) order by place', [land]));
  ok('territory is scored as territory_standings scores it',
     S(row?.standings?.map((s) => [s.id, s.score, s.place])) === S(board.map((b) => [b.team_id, b.score, b.place])),
     S([row?.standings, board]));
  ok('and a game ended with no winner named has none', row?.winner_id === null);
}
{
  // The final map (20261207220000): who held every place, homes included,
  // and what a whole region was worth. A takes one place off the map.
  const lt = await teamsOf(land);
  const [{ key: taken }] = (await db.query(
    `select key from territory_places
      where key not in (select home from teams where game_id = $1 and home is not null)
      order by key limit 1`, [land])).rows;
  await db.query('insert into territory_captures (game_id, place, team_id) values ($1, $2, $3)',
    [land, taken, lt.A]);
  const row = find(await history(ids.out), land);
  const owners = (await db.query(
    'select place, team_id, is_home from territory_owners($1) order by place', [land])).rows;
  const sent = [...(row?.territory?.owners ?? [])].sort((a, b) => a.place.localeCompare(b.place));
  ok('a territory comes with its final map: every place held, homes included',
     S(sent.map((o) => [o.place, o.team_id, o.home])) === S(owners.map((o) => [o.place, o.team_id, o.is_home]))
     && owners.length === 3, S([sent, owners]));
  ok('the place taken is on it, as A’s',
     sent.some((o) => o.place === taken && o.team_id === lt.A && o.home === false), S(sent));
  const regionKeys = (await db.query('select key from territory_regions order by key')).rows.map((r) => r.key);
  ok('with what every whole region is worth',
     S(Object.keys(row?.territory?.bonuses ?? {}).sort()) === S(regionKeys)
     && Object.values(row?.territory?.bonuses ?? {}).every(Number.isInteger), S(row?.territory?.bonuses));
  ok('and nothing the map does not draw', !('captures' in (row?.territory ?? {})) && !('attacks' in (row?.territory ?? {})),
     S(Object.keys(row?.territory ?? {})));
  const a = row?.standings?.find((s) => s.id === lt.A);
  ok('each team has its colour, and its score in parts',
     (row?.standings ?? []).every((s) => Number.isInteger(s.slot) && s.score === s.places + s.bonus)
     && a?.places === 2, S(row?.standings));
  ok('no map on a game of another mode',
     find(await history(ids.out), sprint)?.territory === null && find(await history(ids.out), bingo)?.territory === null);
}

// --------------------------------------------------------------- challenges
const challenge = async (name, setup, entries, at) => {
  const id = (await db.query(
    `insert into games (name, mode, status, ended_at) values ($1, 'challenge', 'finished', $2) returning id`,
    [name, at])).rows[0].id;
  if (setup) {
    await db.query(
      `insert into challenge_setup (game_id, solo, wom_metric, declared_label, declared_unit, ranked_by)
       values ($1, $2, $3, $4, $5, $6)`,
      [id, setup.solo, setup.metric ?? null, setup.label ?? null, setup.unit ?? null, setup.rankedBy]);
  }
  for (const [who, wom, declared] of entries) {
    await db.query(
      `insert into challenge_entries (game_id, profile_id, wom_gained, declared) values ($1, $2, $3, $4)`,
      [id, who, wom, declared]);
  }
  return id;
};

const slayer = await challenge('Slayer week', { solo: true, metric: 'slayer', rankedBy: 'wom' },
  [[ids.red, 5000, null], [ids.blue, 12000, null], [ids.out, 0, null]], '2026-12-05T20:00Z');
{
  const row = find(await history(ids.out), slayer);
  ok('a solo challenge ranks players, by profile',
     row?.standings?.[0]?.id === ids.blue && row?.standings?.[1]?.id === ids.red, S(row?.standings));
  ok('its winner is the player in first, not a team', row?.winner_id === ids.blue, S(row?.winner_id));
  ok('"mine" is the caller’s own entry', row?.my_id === ids.out);
  ok('it says what it was scored on, and a wom count has no unit',
     row?.solo === true && row?.ranked_by === 'wom' && row?.metric === 'slayer' && row?.unit === null, S(row));
}
ok('somebody who did not enter is not "in" it', find(await history(ids.mate), slayer)?.my_id === null);

const loot = await challenge('Loot race', { solo: true, label: 'Loot', unit: 'gp', rankedBy: 'declared' },
  [[ids.red, null, 2500]], '2026-12-05T10:00Z');
{
  const row = find(await history(ids.out), loot);
  ok('a declared gp challenge says so', row?.unit === 'gp' && row?.declared_label === 'Loot'
     && row?.standings?.[0]?.score === 2500, S(row));
}

const nobody = await challenge('Nobody turned up', { solo: true, metric: 'zulrah', rankedBy: 'wom' },
  [[ids.red, 0, null]], '2026-11-01T10:00Z');
ok('a challenge nobody scored in has no winner', find(await history(ids.out), nobody)?.winner_id === null);

const broken = await challenge('No setup row', null, [], '2026-11-02T10:00Z');
{
  const list = await history(ids.out);
  const row = find(list, broken);
  ok('a game whose result cannot be read is still listed, and says so',
     row?.unreadable === true && S(row?.standings) === '[]', S(row));
  ok('without taking the others down with it', Boolean(find(list, bingo)) && Boolean(find(list, slayer)));
}

// ------------------------------------------------------------ order, limit
{
  const list = await history(ids.out);
  const order = list.map((r) => r.game_id);
  const want = [slayer, loot, regions, bingo, sprint, raid, land, broken, nobody];
  ok('newest ended first', S(order) === S(want), S(list.map((r) => r.name)));
  ok('a limit is a limit', (await history(ids.out, 2)).length === 2);
  ok('and a silly one is clamped rather than refused', (await history(ids.out, -5)).length === 1);
}

// -------------------------------------------------------------- signed out
const anonMsg = await db.transaction(async (tx) => {
  await tx.query('set local role anon');
  await tx.query('select game_history()');
}).then(() => null, (e) => e.message);
ok('signed out, it cannot be called at all', /permission denied/i.test(anonMsg ?? ''), anonMsg);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
