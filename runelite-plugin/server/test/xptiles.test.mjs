// Region Bingo's XP and EHB tiles (20261229220000_region_xp_tiles.sql), played
// on the real rules with Wise Old Man's answers written by hand: the start at
// a region's opening, gains added up over a team, tiles that finish by
// themselves, and every way an account can fail to be read.
//
//   node xptiles.test.mjs

import { buildPeople, J } from './fixture.mjs';

const { db, ids, site, trying } = await buildPeople();

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  cond ? pass++ : fail++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond ? '' : '  -- ' + J(extra)}`);
};
const q = async (sql, params = []) => (await db.query(sql, params)).rows;

await q(`insert into profile_accounts (profile_id, rsn, is_primary) values ($1, 'Mate_Alt', false)`, [ids.mate]);

const g = (await site(ids.org,
  `select admin_new_game('XP tiles', 'regions', array['Red','Blue'], 3::smallint, now() + interval '7 days') id`))[0].id;
const team = {};
for (const r of await q('select id, name from teams where game_id = $1', [g])) team[r.name] = r.id;
const tile = async (square, spec) => (await site(ids.org,
  'select admin_set_tile($1, $2::smallint, $3::smallint, $4::jsonb) id',
  [g, Math.floor((square - 1) / 10) + 1, ((square - 1) % 10) + 1, J(spec)]))[0].id;
const T = {
  s1: await tile(1, { name: '1M Cooking', amount: 2 }),
  s3: await tile(2, { name: '3M Cooking', amount: 2 }),
  ehb: await tile(3, { name: 'Boss hours', amount: 2 }),
  plain: await tile(4, { name: 'A screenshot' }),
  sail: await tile(101, { name: '2M Mining', amount: 2 }),
};
for (let k = 3; k <= 11; k++) await tile((k - 1) * 100 + 1, { name: `Filler ${k}` });

const counter = (who, t, metric, target) => trying((s, p) => site(who, s, p),
  'select admin_set_tile_counter($1, $2, $3, $4)', [g, t, metric, target]);
ok('a player cannot set a counter', /Not your game/.test(await counter(ids.red, T.s1, 'cooking', 1)));
ok('an unknown metric is refused', /cannot count/.test(await counter(ids.org, T.s1, 'zulrah', 1)));
ok('a target of nothing is refused', /has to gain/.test(await counter(ids.org, T.s1, 'cooking', 0)));
for (const [t, m, n] of [[T.s1, 'cooking', 1e6], [T.s3, 'cooking', 3e6], [T.ehb, 'ehb', 90], [T.sail, 'mining', 2e6], [T.plain, 'magic', 5]]) {
  const e = await counter(ids.org, t, m, n);
  if (e) ok('set a counter', false, e);
}
await tile(4, { name: 'Another task' });
ok('a square given another task stops counting',
  (await q('select wom_metric from tiles where id = $1', [T.plain]))[0].wom_metric === null);

await q(`insert into team_members (team_id, profile_id, role) values ($1,$2,'captain'), ($1,$3,'member'), ($4,$5,'captain')`,
  [team.Red, ids.red, ids.mate, team.Blue, ids.blue]);
await site(ids.org, 'select start_game($1)', [g]);

// ---------------------------------------------------------------- the stand-in for Wise Old Man
const asked = async () => q(`select q.request_id id, q.rsn_key k, s.url from xp_requests q join net.sent s on s.id = q.request_id
                              where q.handled_at is null order by q.rsn_key`);
const body = (f) => J({ latestSnapshot: { data: {
  skills: Object.fromEntries(['cooking', 'mining', 'magic'].map((m) => [m, { experience: f[m] ?? -1 }])),
  computed: { ehb: { value: f.ehb ?? 0 } } } } });
const answer = (id, status, content) => q(
  'insert into net._http_response (id, status_code, content) values ($1, $2, $3)', [id, status, content]);
const answerAll = async (figures) => { for (const r of await asked()) if (figures[r.k]) await answer(r.id, 200, body(figures[r.k])); };
const clock = () => q('select xp_clock()');
const later = (gap) => q(`update xp_accounts set read_at = read_at - $1::interval, retry_at = retry_at - $1::interval, wanted_at = wanted_at - $1::interval`, [gap])
  .then(() => q(`update xp_requests set asked_at = asked_at - $1::interval, handled_at = handled_at - $1::interval`, [gap]));
const done = async (t, tm) => (await q(`select status from tile_claims where tile_id = $1 and team_id = $2`, [t, tm]))[0]?.status === 'completed';
const xp = async (who) => (await site(who, 'select regions_xp($1) x', [g]))[0].x;

await clock();
ok('nothing is asked before a region is open', (await asked()).length === 0);

// ---------------------------------------------------------------- opening
await site(ids.red, 'select regions_pick($1, $2)', [g, 'misthalin']);
let a = await asked();
ok('opening asks for every account of the team, alts too, at once',
  a.map((r) => r.k).join() === 'mate alt,mate iron,red main', a);
ok('names go into the address encoded', a.some((r) => r.url.endsWith('/players/red%20main')), a);
ok('nobody of the other team is asked', !a.some((r) => r.k === 'blue main'));
await answerAll({ 'red main': { cooking: 10e6, ehb: 100.5 }, 'mate iron': { cooking: 500 }, 'mate alt': {} });
await clock();
let v = await xp(ids.red);
ok('the start counts as nothing gained', v.tiles.length === 3 && v.tiles.every((t) => Number(t.gained) === 0 && t.waiting === 0), v);
ok('a tile of a region not opened is not in the answer', !v.tiles.some((t) => t.tile_id === T.sail));
ok('a visitor gets nothing', (await xp(ids.out)) === null);
await clock();
ok('nobody is read again within two hours', (await asked()).length === 0);

// ---------------------------------------------------------------- counting
await later('121 minutes');
await clock();
ok('after two hours everybody is read again', (await asked()).length === 3);
await answerAll({ 'red main': { cooking: 10.4e6, ehb: 160.5 }, 'mate iron': { cooking: 300500 }, 'mate alt': { cooking: 250000 } });
v = await xp(ids.mate);
const s1 = v.tiles.find((t) => t.tile_id === T.s1);
ok('a page that is open reads the answers itself, and gains add up over the team',
  Number(s1.gained) === 950000, s1);
ok('an unranked start is 0, and a player\'s accounts add up',
  Number(s1.players.find((p) => p.name === 'Red Mate')?.gained) === 550000, s1.players);
ok('not done below the target', !(await done(T.s1, team.Red)));
await later('6 minutes');
const press = async (who) => (await site(who, 'select regions_xp_update_me($1) n', [g]))[0].n;
ok('six minutes on, a press reads my own accounts, a teammate\'s not yet',
  (await press(ids.mate)) === 2 && (await asked()).every((r) => r.k.startsWith('mate')));
ok('and not twice in five minutes', (await press(ids.mate)) === 0);
ok('the page says how many are to go', (v = (await xp(ids.mate)).team).asking === 2 && v.accounts === 3 && v.read_at, v);
await answerAll({ 'mate iron': { cooking: 300500 }, 'mate alt': { cooking: 250000 } }); await clock();
await later('16 minutes');
await q(`insert into xp_requests (request_id, team_id, rsn_key, asked_at, handled_at) select -n, $1, 'x', now() - interval '5 hours', now() - interval '5 hours' from generate_series(1, 2400) n`, [team.Red]);
ok('with the day nearly used up, only my own', (await press(ids.red)) === 1 && (await asked()).map((r) => r.k).join() === 'red main');
await answerAll({ 'red main': { cooking: 10.4e6, ehb: 160.5 } }); await clock();
await q('delete from xp_requests where request_id < 0');
await later('16 minutes');
await q(`insert into xp_requests (request_id, team_id, rsn_key, asked_at, handled_at) select -n, $1, 'x', now() - interval '30 minutes', now() - interval '30 minutes' from generate_series(1, 400) n`, [team.Red]);
ok('sixteen minutes on, a press reads the whole team, but nothing goes out past 400 in an hour',
  (await press(ids.mate)) === 3 && (await asked()).length === 0);
await q('delete from xp_requests where request_id < 0');
await clock();
ok('the next minute asks for them all', (await asked()).length === 3 && (await xp(ids.red)).team.asking === 3, await asked());
await answerAll({ 'red main': { cooking: 10.4e6, ehb: 160.5 } });
await answerAll({ 'mate iron': { cooking: 400500 }, 'mate alt': { cooking: 0 } });
v = await xp(ids.mate);
ok('1M finishes the 1M tile and not the 3M one', (await done(T.s1, team.Red)) && !(await done(T.s3, team.Red)), v);
ok('a figure that drops out of the hiscores takes nothing back', Number(v.tiles[0].gained) === 1050000, v.tiles[0]);
const ev = (await q(`select payload from game_events where type = 'tile_completed'`));
ok('told once, and under nobody\'s name', ev.length === 1 && ev[0].payload.by_name === null, ev);
ok('the caller is still signed in afterwards', v.me.length === 2);

await later('121 minutes'); await clock();
await answerAll({ 'red main': { cooking: 13e6, ehb: 250.5 }, 'mate iron': { cooking: 400500 }, 'mate alt': { cooking: 250000 } });
await clock();
ok('one count for all: 3M is done, and so is EHB', (await done(T.s3, team.Red)) && (await done(T.ehb, team.Red)));
await later('121 minutes'); await clock();
ok('with every counting tile done, nobody is read any more', (await asked()).length === 0);

// ---------------------------------------------------------------- a second region
await q(`insert into region_unlocks (game_id, team_id, region, funded_by, opened_by_name) values ($1,$2,'asgarnia','misthalin','x')`, [g, team.Red]);
a = await asked();
ok('a second region starts from a new reading', a.length === 3, a);
await answer(a.find((r) => r.k === 'red main').id, 200, body({ mining: 5e6 }));
await answer(a.find((r) => r.k === 'mate iron').id, 400, J({ code: 'HISCORES_USERNAME_NOT_FOUND', message: 'x' }));
await answer(a.find((r) => r.k === 'mate alt').id, 429, J({ code: 'PLAYER_IS_RATE_LIMITED', message: 'x' }));
await clock();
v = await xp(ids.mate);
ok('an account not on the hiscores is said to its player', /Check the spelling/.test(v.me.find((m) => m.rsn === 'Mate Iron').problem), v.me);
ok('one that was just read is not a problem', v.me.find((m) => m.rsn === 'Mate Alt').problem === null && v.tiles.find((t) => t.tile_id === T.sail).waiting === 1, v);
let h = (await site(ids.org, 'select admin_xp_tiles($1) x', [g]))[0].x;
ok('the organiser sees which one, and only that one', h.problems.length === 1 && h.problems[0].player === 'Red Mate', h);
ok('and every counting tile', h.tiles.length === 4 && h.tiles[0].teams[0].done === true, h.tiles);
ok('a player cannot read the organiser\'s list', /Not your game/.test(await trying((s, p) => site(ids.red, s, p), 'select admin_xp_tiles($1)', [g])));
await later('2 minutes'); await clock();
ok('it is tried again after a minute and a half', (await asked()).map((r) => r.k).join() === 'mate alt', await asked());

// A name corrected in the middle starts at its own first reading.
await answerAll({ 'mate alt': { mining: 100 } });
await q(`update profile_accounts set rsn = 'Mate Fixed' where rsn = 'Mate Iron'`);
await q(`update profiles set rsn = 'Mate Fixed' where id = $1`, [ids.mate]);
await clock();
ok('a corrected name is read', (await asked()).map((r) => r.k).join() === 'mate fixed', await asked());
await answerAll({ 'mate fixed': { mining: 9e6 } });
await clock();
v = await xp(ids.mate);
ok('and its old XP is not counted as gained', Number(v.tiles.find((t) => t.tile_id === T.sail).gained) === 0, v.tiles);
ok('the wrong name is no longer a problem', (await site(ids.org, 'select admin_xp_tiles($1) x', [g]))[0].x.problems.length === 0);

// ---------------------------------------------------------------- Wise Old Man down, and too busy
await later('121 minutes'); await clock();
a = await asked();
await answer(a[0].id, 500, '<html>'); await answer(a[1].id, 429, J({ message: 'Too many requests' }));
await clock();
await later('100 seconds'); await clock();
ok('told it asks too much, the site waits', (await asked()).length === 1, await asked());
await later('4 minutes'); await clock(); await clock();
ok('and then goes on, the lost answer included', (await asked()).length === 3, await asked());
await q(`update xp_requests set handled_at = now()`);

// ---------------------------------------------------------------- many players
for (let i = 0; i < 25; i++) {
  await q(`insert into profile_accounts (profile_id, rsn, is_primary) values ($1, $2, false)`,
    [i < 6 ? ids.red : i < 12 ? ids.blue : i < 18 ? ids.org : ids.out, `Extra ${i}`]).catch(() => {});
}
await q(`insert into team_members (team_id, profile_id, role) values ($1,$2,'member'), ($1,$3,'member')`, [team.Red, ids.org, ids.out]);
await later('121 minutes'); await clock(); await clock(); await clock();
const n = (await q(`select count(*)::int n from xp_requests where handled_at is null`))[0].n;
ok('never more than 15 in a minute', n === 15, n);

// ---------------------------------------------------------------- the end, and a reset
await q(`update xp_requests set handled_at = now(), asked_at = now() - interval '5 minutes', status = 200`);
await q(`update xp_accounts set read_at = now() - interval '30 minutes', retry_at = null, wanted_at = null`);
await q(`insert into xp_starts select team_id, 'asgarnia', rsn_key, '{}', now() from xp_accounts where team_id = $1 on conflict do nothing`, [team.Red]);
await clock();
ok('half an hour old is new enough', (await asked()).length === 0, await asked());
await q(`update games set ends_at = now() + interval '10 minutes' where id = $1`, [g]);
await clock();
ok('but not in the last twenty minutes', (await asked()).length > 3);
await q(`update games set ends_at = now() - interval '1 minute' where id = $1`, [g]);
await q(`update xp_requests set handled_at = now(), asked_at = now() - interval '5 minutes'`);
await clock();
ok('nothing is asked after the end', (await asked()).length === 0);
await site(ids.org, 'select admin_reset_game($1, true)', [g]);
ok('a reset forgets every start', (await q('select count(*)::int n from xp_starts'))[0].n === 0);
ok('and keeps what the tiles count', (await q('select count(*)::int n from tiles where wom_metric is not null'))[0].n === 4);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
