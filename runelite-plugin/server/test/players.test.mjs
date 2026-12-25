// Player stats across events (supabase/migrations/20261225150000_player_stats.sql):
// player_stats() adds up every finished event for everybody, and lists one
// player's own. Offline, on the replay of every migration.
//
//   node players.test.mjs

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

const stats = async (who, about = who) => (await site(who, 'select player_stats($1) j', [about]))[0].j;
const row = (s, id) => s.players.find((p) => p.id === id);
let shots = 0;
const complete = async (team, tile, at, ...by) => {
  const claim = (await db.query(
    `insert into tile_claims (team_id, tile_id, status, fired_at) values ($1, $2, 'completed', $3) returning id`,
    [team, tile, at])).rows[0].id;
  for (const who of by) {
    await db.query(
      `insert into tile_evidence (claim_id, team_id, storage_path, uploaded_by, uploaded_by_name, created_at)
       values ($1, $2, $3, $4, 'x', $5::timestamptz + make_interval(secs => $6))`,
      [claim, team, `t/${++shots}.png`, who, at, shots]);
  }
};

{
  const s = await stats(ids.out);
  ok('nothing finished: nobody in the list', S(s.players) === '[]');
  ok('and a player with no events is still a player',
     s.player?.name === 'Outsider' && S(s.player.events) === '[]' && S(s.player.awards) === '{}', S(s));
}

// Red wins the bingo 3 - 1. Red Cap sends in twice for one tile: one tile.
await site(ids.org, 'select start_game($1)', [bingo]);
await complete(teamB.Red, TB.whip, '2026-12-01T10:00Z', ids.red, ids.red);
await complete(teamB.Red, TB.pickaxe, '2026-12-01T11:00Z', ids.red, ids.mate);
await complete(teamB.Red, TB.zulrah, '2026-12-01T12:00Z', ids.red);
await complete(teamB.Blue, TB.whip, '2026-12-01T10:30Z', solo.id);
// Locked in and not finished: no tile yet.
await db.query(`insert into tile_claims (team_id, tile_id, status) values ($1, $2, 'active')`, [teamB.Blue, TB.bones]);
ok('a running event does not count', !row(await stats(ids.red), ids.red));
await site(ids.org, 'select admin_end_game($1)', [bingo]);
{
  const s = await stats(ids.red);
  const red = row(s, ids.red), blue = row(s, ids.blue), alone = row(s, solo.id);
  ok('the winner: one event, one win, three tiles',
     red?.events === 1 && red?.wins === 1 && red?.podiums === 1 && red?.tiles === 3, S(red));
  ok('last of two is no win and no podium', alone?.wins === 0 && alone?.podiums === 0 && alone?.tiles === 1, S(alone));
  ok('on the roster without a screenshot is still an event played', blue?.events === 1 && blue?.tiles === 0, S(blue));
  ok('most tiles first', s.players[0].id === ids.red, S(s.players));
  ok('an outsider is not in the list', !row(s, ids.out));
  const ev = s.player.events[0];
  ok('the event says team, place and tiles', ev.team === 'Red' && ev.place === 1 && ev.of === 2
     && ev.won === true && ev.tiles === 3 && ev.mode === 'bingo', S(ev));
  ok('the awards are counted, by player', s.player.awards.most_helped === 1 && s.player.awards.first_tile === 1
     && s.player.awards.team_hero === 1, S(s.player.awards));
  const seen = await stats(ids.out, ids.red);
  ok('anybody signed in sees the same page', S(seen) === S(s), S(seen));
  ok('nobody asked about: the list alone', (await stats(ids.out, null)).player === null);
}

// Region Bingo to Blue, and hidden games.
await complete(rTeam.Blue, T.helmet, '2026-12-03T10:30Z', ids.blue);
await db.query(`select finish_regions($1, 'admin')`, [regions]);
{
  const s = await stats(ids.blue);
  ok('two events add up', row(s, ids.blue)?.events === 2 && row(s, ids.blue)?.wins === 1
     && row(s, ids.blue)?.tiles === 1, S(row(s, ids.blue)));
  ok('newest first', s.player.events.length === 2, S(s.player.events));
}
await db.query('update games set hidden = true where id = $1', [regions]);
ok('a hidden event counts for nobody, organisers looking included',
   row(await stats(ids.org, ids.blue), ids.blue)?.events === 1);
await db.query('update games set hidden = false where id = $1', [regions]);

// A solo challenge and a team one.
const challenge = async (name, solo_) => {
  const id = (await db.query(
    `insert into games (name, mode, status, ended_at) values ($1, 'challenge', 'setup', now()) returning id`, [name])).rows[0].id;
  await db.query(`insert into challenge_setup (game_id, solo, ranked_by, wom_metric) values ($1, $2, 'wom', 'zulrah')`, [id, solo_]);
  return id;
};
const alone = await challenge('BOTW', true);
for (const [who, n] of [[ids.red, 50], [ids.mate, 400], [ids.blue, 0], [ids.out, 90]]) {
  await db.query('insert into challenge_entries (game_id, profile_id, wom_gained) values ($1, $2, $3)', [alone, who, n]);
}
await db.query(`update games set status = 'finished' where id = $1`, [alone]);
{
  const s = await stats(ids.mate);
  const ev = s.player.events.find((e) => e.game_id === alone);
  ok('alone: first with a score has won, with the figure', ev?.won === true && ev?.of === 4 && ev?.team === null
     && Number(ev?.figure) === 400 && ev?.metric === 'zulrah', S(ev));
  const red = (await stats(ids.red)).player.events.find((e) => e.game_id === alone);
  ok('third of four is a podium', red?.place === 3 && red?.podium === true && red?.won === false, S(red));
  const zero = (await stats(ids.blue)).player.events.find((e) => e.game_id === alone);
  ok('nothing scored is no podium', zero?.podium === false && zero?.scored === false, S(zero));
}
const pair = await challenge('Team week', false);
const names = {};
for (const [i, n] of ['A', 'B'].entries()) {
  names[n] = (await db.query('insert into teams (game_id, name, slot) values ($1, $2, $3) returning id', [pair, n, i + 1])).rows[0].id;
}
await db.query('insert into challenge_entries (game_id, profile_id, team_id, wom_gained) values ($1, $2, $3, 7), ($1, $4, $5, 3)',
  [pair, ids.out, names.A, ids.red, names.B]);
await db.query(`update games set status = 'finished', winner_team_id = $2 where id = $1`, [pair, names.A]);
{
  const ev = (await stats(ids.out)).player.events.find((e) => e.game_id === pair);
  ok('on a challenge team without being on its roster', ev?.team === 'A' && ev?.won === true && Number(ev?.figure) === 7, S(ev));
}

// One broken event does not take the rest down.
await db.query('delete from challenge_setup where game_id = $1', [pair]);
ok('an event that cannot be read is skipped', (await stats(ids.out)).player.events.length === 1);

// Signed out, and the functions behind it.
const refused = async (sql) => db.transaction(async (tx) => {
  await tx.query('set local role anon'); await tx.query(sql);
}).then(() => false, () => true);
ok('signed-out visitors cannot call it', await refused('select player_stats()'));
for (const fn of ['event_results', 'player_results']) {
  let msg = null;
  await site(ids.org, `select * from ${fn}()`).catch((e) => { msg = e.message; });
  ok(`${fn}() is not callable from the site`, /permission denied/.test(msg ?? ''), msg);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
