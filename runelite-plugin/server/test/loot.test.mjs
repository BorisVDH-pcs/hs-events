// Region Bingo's GP tiles on one shared total (20261229230000_region_loot_total.sql),
// played on the real rules: handed in by hand on any of them, sent by Dink,
// finished together, and taken back by the organiser.
//
//   node loot.test.mjs

import { buildPeople, J } from './fixture.mjs';
import { handleDink } from '../../../supabase/functions/intake/handle.mjs';

const { db, ids, tok, site, plugin, trying } = await buildPeople();
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  cond ? pass++ : fail++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond ? '' : '  -- ' + J(extra)}`);
};
const q = async (sql, params = []) => (await db.query(sql, params)).rows;

const g = (await site(ids.org,
  `select admin_new_game('Loot', 'regions', array['Red','Blue'], 3::smallint, now() + interval '7 days') id`))[0].id;
const team = {};
for (const r of await q('select id, name from teams where game_id = $1', [g])) team[r.name] = r.id;
const tile = async (square, spec) => (await site(ids.org,
  'select admin_set_tile($1, $2::smallint, $3::smallint, $4::jsonb) id',
  [g, Math.floor((square - 1) / 10) + 1, ((square - 1) % 10) + 1, J(spec)]))[0].id;
const gp = (name, millions) => ({ name, amount: millions * 10, rule: 'value' });
const T = {
  a: await tile(1, gp('20M', 20)), b: await tile(2, gp('50M', 50)), c: await tile(3, gp('90M', 90)),
  whip: await tile(4, { name: 'Whip', options: [{ label: 'Abyssal whip', points: 1 }] }),
  far: await tile(101, gp('Alone', 30)),
};
for (let k = 3; k <= 11; k++) await tile((k - 1) * 100 + 1, { name: `Filler ${k}` });
ok('they are GP tiles', (await q(`select 1 from tiles where game_id = $1 and completion = 'value'`, [g])).length === 4);

const set = (who, region, on, min) => trying((s, p) => site(who, s, p), 'select admin_set_region_loot($1, $2, $3, $4)', [g, region, on, min]);
ok('a player cannot set it', /Not your game/.test(await set(ids.red, 'misthalin', true, 100)));
ok('a region without GP tiles is refused', /no GP tiles/.test(await set(ids.org, 'karamja', true, 100)));
ok('a smallest drop over 1000m is refused', /between/.test(await set(ids.org, 'misthalin', true, 10001)));
ok('on, off and on again before the start', !(await set(ids.org, 'misthalin', true, null)) && !(await set(ids.org, 'misthalin', false, null))
  && (await q('select 1 from region_loot')).length === 0 && !(await set(ids.org, 'misthalin', true, 100)));

await q(`insert into team_members (team_id, profile_id, role) values ($1,$2,'captain'), ($1,$3,'member'), ($4,$5,'captain')`,
  [team.Red, ids.red, ids.mate, team.Blue, ids.blue]);
await site(ids.org, 'select start_game($1)', [g]);
await site(ids.org, 'select admin_set_plugin_drops($1, true)', [g]);

let n = 0;
const hand = async (who, t, millions, tm = team.Red) => {
  const claim = (await site(who, 'select regions_open_tile($1) c', [t]))[0].c;
  return (await site(who, 'select add_evidence($1, $2, null, null, $3) r', [claim, `${g}/${tm}/${claim}/${++n}.png`, millions * 10]))[0].r;
};
const done = async (tm = team.Red) => (await q(`select t.name from tile_claims c join tiles t on t.id = c.tile_id
  where c.team_id = $1 and c.status = 'completed' order by t.position`, [tm])).map((r) => r.name).join();
const total = async (tm = team.Red) => Number((await q(`select loot_total($1, 'misthalin', $2) n`, [g, tm]))[0].n) / 10;

// ---------------------------------------------------------------- Dink before the region is open
const files = new Set();
const deps = {
  async rpc(fn, args) {
    const keys = Object.keys(args);
    const json = (v) => v !== null && typeof v === 'object';
    return (await plugin(`select ${fn}(${keys.map((k, i) => `${k} => $${i + 1}${json(args[k]) ? '::jsonb' : ''}`).join(', ')}) j`,
      keys.map((k) => (json(args[k]) ? J(args[k]) : args[k])))).j;
  },
  async upload(path) { files.add(path); }, async remove(path) { files.delete(path); },
};
let shot = 0;
const drop = (who, rsn, items, { same = false, type = 'LOOT', ...more } = {}) => handleDink({ token: tok[who],
  payloadText: J({ type, playerName: rsn, seasonalWorld: false, world: 302,
    extra: { source: 'Zulrah', category: 'NPC', items: items.map(([name, priceEach, quantity = 1], i) => ({ id: i + 1, name, priceEach, quantity })) }, ...more }),
  image: { bytes: new Uint8Array([1, 2, 3, same ? shot : ++shot]), type: 'image/png' } }, deps);
let r = await drop('red', 'Red Main', [['Tanzanite fang', 12e6]]);
ok('nothing counts before the region is open', r.outcome === 'nothing_submitted' && files.size === 0, r);
await site(ids.red, 'select regions_pick($1, $2)', [g, 'misthalin']);
await site(ids.blue, 'select regions_pick($1, $2)', [g, 'asgarnia']);

// ---------------------------------------------------------------- by hand, on any of them
r = await hand(ids.red, T.c, 15);
ok('15M on the biggest: the answer says the shared total', r.points_total === 150 && !r.completed && (await done()) === '', r);
r = await hand(ids.mate, T.b, 6);
ok('6M more on another finishes the smallest, which nobody handed in on', !r.completed && (await done()) === '20M' && (await total()) === 21, r);
const feed = await q(`select type, payload from game_events where team_id = $1 and type in ('tile_completed','evidence_submitted')`, [team.Red]);
ok('told once, and the feed counts the shared total',
  feed.filter((e) => e.type === 'tile_completed').length === 1
  && feed.some((e) => e.payload.progress?.have === 210 && e.payload.progress.need === 500), feed.map((e) => e.payload.progress));
let xp = (await site(ids.red, 'select regions_xp($1) x', [g]))[0].x;
ok('the page gets one total for the three, in GP, and who brought it',
  xp.tiles.length === 3 && xp.tiles.every((t) => t.metric === 'gp' && Number(t.gained) === 21e6)
  && xp.tiles.map((t) => Number(t.target) / 1e6).join() === '20,50,90'
  && J(xp.tiles[0].players.map((p) => [p.name, Number(p.gained)])) === J([['Red Cap', 15e6], ['Red Mate', 6e6]]), xp);
ok('the other team sees none of it', (await site(ids.blue, 'select regions_xp($1) x', [g]))[0].x.tiles.length === 0);

// ---------------------------------------------------------------- Dink
r = await drop('mate', 'Mate Iron', [['Magic fang', 9.9e6], ['Coins', 1, 5000]]);
ok('a drop under 10M does not count', r.outcome === 'nothing_submitted' && (await total()) === 21, r);
r = await drop('mate', 'Mate Iron', [['Tanzanite fang', 12340000], ['Zulrah scales', 200, 60000], ['Bones', 50]]);
ok('over 10M does, a whole stack together, and the small ones beside it do not',
  r.outcome === 'submitted' && r.results.at(-1).amount === 243 && (await total()) === 45.3, r);
const row = (await q(`select e.*, t.name from tile_evidence e join tile_claims c on c.id = e.claim_id join tiles t on t.id = c.tile_id where e.source = 'dink'`))[0];
ok('as the player\'s own, on the tile that closes last, with what Dink said',
  row.name === '90M' && row.uploaded_by === ids.mate && row.detail.item === 'Tanzanite fang' && row.detail.from === 'Zulrah' && files.has(row.storage_path), row);
r = await drop('mate', 'Mate Iron', [['Tanzanite fang', 12340000], ['Zulrah scales', 200, 60000], ['Bones', 50]], { same: true });
ok('sent twice, counted once, and the second picture is not kept', r.results.at(-1).duplicate && (await total()) === 45.3 && files.size === 1, r);
r = await drop('red', 'Red Main', [['Abyssal whip', 11e6]]);
ok('a drop another tile asks for counts for both', r.results.filter((x) => x.submitted).length === 2 && (await done()) === '20M,50M,Whip', [r, await done()]);
ok('a pet has no price', (await drop('red', 'Red Main', [], { type: 'PET', extra: { petName: 'Pet snakeling' } })).outcome === 'nothing_submitted');
ok('a seasonal world does not count', (await drop('red', 'Red Main', [['Twisted bow', 1e9]], { seasonalWorld: true })).outcome === 'ignored');
ok('nor another player\'s name', (await drop('red', 'Somebody', [['Twisted bow', 1e9]])).reason === 'unknown_account');
ok('nor for a team whose region is another', (await drop('blue', 'Blue Main', [['Twisted bow', 1e9]])).outcome === 'nothing_submitted');
ok('by hand on a finished tile is refused: the page hands in on an open one', /already completed/.test(await hand(ids.red, T.a, 5).catch((e) => e.message)));

// ---------------------------------------------------------------- taken back
const revoke = async (id, dry) => (await site(ids.org, 'select admin_revoke_evidence($1, $2) r', [id, dry]))[0].r;
r = await revoke(row.id, true);
ok('the preview says how many tiles open again, and changes nothing', r.also_uncompleted === 1 && (await done()) === '20M,50M,Whip', r);
r = await revoke(row.id, false);
ok('taking 24.3M back opens the 50M tile, not the 20M one', (await total()) === 32 && (await done()) === '20M,Whip', [r, await done()]);
await hand(ids.red, T.b, 20);
ok('and it can be finished again', (await done()) === '20M,50M,Whip');
const own = (await q(`select e.id from tile_evidence e join tile_claims c on c.id = e.claim_id where c.tile_id = $1 and e.points = 200`, [T.b]))[0].id;
r = await revoke(own, false);
ok('a screenshot of the finished tile itself: it opens again', r.uncompleted && r.also_uncompleted === 0 && (await done()) === '20M,Whip', r);

// ---------------------------------------------------------------- one drop for all of them
r = await drop('red', 'Red Main', [['Twisted bow', 1.6e9]]);
ok('one big drop finishes every tile at once, at 1000M at most', (await done()) === '20M,50M,90M,Whip' && r.results.at(-1).amount === 10000, r);
ok('after that nothing more is kept', (await drop('red', 'Red Main', [['Twisted bow', 1.6e9]])).outcome === 'nothing_submitted');
const pts = (await q(`select points from regions_standings($1) where team_id = $2`, [g, team.Red]))[0].points;
ok('the points are the tiles\' own', Number(pts) === 4, pts);

// ---------------------------------------------------------------- a region where it is off
await hand(ids.blue, T.far, 29, team.Blue);
ok('elsewhere a GP tile still stands alone', (await done(team.Blue)) === '');
await hand(ids.blue, T.far, 1, team.Blue);
ok('and finishes on its own', (await done(team.Blue)) === 'Alone');
ok('it cannot be switched off once the game runs', /keep their shared total/.test(await set(ids.org, 'misthalin', false, null)));
ok('but Dink can', !(await set(ids.org, 'misthalin', true, null)) && (await q('select dink_min from region_loot'))[0].dink_min === null);
const adm = (await site(ids.org, 'select admin_xp_tiles($1) x', [g]))[0].x;
ok('the organiser sees each total', adm.loot.length === 1 && adm.loot[0].region === 'misthalin' && Number(adm.loot[0].teams[0].total) > 10000, adm.loot);

// ---------------------------------------------------------------- a hidden test game, from 1 GP
{
  const h = (await site(ids.org,
    `select admin_new_game('Test', 'regions', array['One','Two'], 3::smallint, now() + interval '7 days') id`))[0].id;
  const one = (await q(`select id from teams where game_id = $1 and name = 'One'`, [h]))[0].id;
  const two = (await q(`select id from teams where game_id = $1 and name = 'Two'`, [h]))[0].id;
  const put = async (square, spec) => (await site(ids.org, 'select admin_set_tile($1, $2::smallint, $3::smallint, $4::jsonb) id',
    [h, Math.floor((square - 1) / 10) + 1, ((square - 1) % 10) + 1, J(spec)]))[0].id;
  await put(1, { name: 'Small', amount: 1, rule: 'value' }); await put(2, { name: 'Big', amount: 3, rule: 'value' });
  for (let k = 2; k <= 11; k++) await put((k - 1) * 100 + 1, { name: `Filler ${k}` });
  await site(ids.org, 'select admin_set_region_loot($1, $2, true, 1)', [h, 'misthalin']);
  await q(`insert into team_members (team_id, profile_id, role) values ($1,$2,'captain'), ($3,$4,'captain')`, [one, ids.mate, two, ids.blue]);
  await site(ids.org, 'select start_game($1)', [h]); await site(ids.org, 'select admin_set_plugin_drops($1, true)', [h]);
  await site(ids.mate, 'select regions_pick($1, $2)', [h, 'misthalin']);
  const small = () => drop('mate', 'Mate Iron', [['Bones', 40], ['Bear fur', 60, 2], ['Worthless', 0]]);
  ok('a small drop is nothing by default', (await small()).outcome === 'nothing_submitted');
  await q('update region_loot set dink_gp = 1 where game_id = $1', [h]);
  ok('nor with the test setting in a game that is not hidden', (await small()).outcome === 'nothing_submitted');
  await q('update games set hidden = true where id = $1', [h]);
  let t = await small();
  ok('in a hidden one it counts', t.outcome === 'submitted' && t.results.at(-1).verdict === 'loot', t);
  const gained = async () => (await site(ids.mate, 'select regions_xp($1) x', [h]))[0].x.tiles[0];
  let c = await gained();
  ok('to the coin, on the page and by player', Number(c.gained) === 160 && Number(c.players[0].gained) === 160 && Number(c.dink_min) === 1, c);
  await drop('mate', 'Mate Iron', [['Rune thing', 99839]]);
  const open = async () => (await q(`select count(*)::int n from tile_claims where team_id = $1 and status = 'completed'`, [one]))[0].n;
  ok('99,999 GP does not finish the 100K tile', Number((await gained()).gained) === 99999 && (await open()) === 0);
  await drop('mate', 'Mate Iron', [['Coin', 1]]);
  ok('one more GP does, and only that one', Number((await gained()).gained) === 100000 && (await open()) === 1);
  const said = (await q(`select payload from game_events where team_id = $1 and type = 'evidence_submitted' order by id`, [one])).map((e) => Number(e.payload.worth_gp)).sort((a, b) => a - b);
  ok('the feed has the exact worth', said.join() === '1,160,99839', said);
  ok('a player of another game is not asked about small loot',
    (await plugin('select plugin_match($1, $2, $3::jsonb) j', [tok.red, 'Red Main', '[]'])).j.small_loot === false
    && (await plugin('select plugin_match($1, $2, $3::jsonb) j', [tok.mate, 'Mate Iron', '[]'])).j.small_loot === true);
  ok('and the game beside it still drops what is under a tenth of a million',
    (await q('select count(*)::int n from tile_evidence e join tile_claims c on c.id = e.claim_id where c.team_id = $1 and e.detail ? $2', [team.Red, 'gp']))[0].n === 0);
  const cl = (await q(`select id from tile_claims where team_id = $1 and status <> 'completed'`, [one]))[0].id;
  await q(`insert into tile_evidence (claim_id, team_id, storage_path, uploaded_by, uploaded_by_name, points)
    select $1, $3, 'x/' || n, $2, 'Red Mate', 1 from generate_series(1, 297) n`, [cl, ids.mate, one]).catch((e) => ok('fill', false, e.message));
  await q(`update tile_evidence set detail = '{"gp": 0}' where storage_path like 'x/%'`);
  ok('after 300 screenshots small ones stop', (await small()).outcome === 'nothing_submitted');
}

// Switched on halfway: what is in already counts at once.
const g2 = (await q(`select 1`)).length && !(await set(ids.org, 'asgarnia', true, 100));
ok('it can be switched on while the game runs', g2);

// A drop after the time is up is refused by the game's own rule, and leaves no picture.
await q(`update games set ends_at = now() - interval '1 minute' where id = $1`, [g]);
const before = files.size;
const late = await drop('blue', 'Blue Main', [['Twisted bow', 1e9]]);
ok('nothing after the time is up', late.outcome !== 'submitted' && files.size === before, late);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
