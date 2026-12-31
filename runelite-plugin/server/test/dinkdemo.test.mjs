// The Dink demo (20261231120000_dink_demo.sql): Dink notifications through
// supabase/functions/intake/handle.mjs into a replay of every migration.
//
//   node dinkdemo.test.mjs

import { buildGame, J } from './fixture.mjs';
import { handleDink } from '../../../supabase/functions/intake/handle.mjs';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  cond ? pass++ : fail++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond ? '' : '  -- ' + extra}`);
};

const { db, ids, tok, site, plugin, T } = await buildGame();
await site(ids.red, 'select regions_pick(1)').catch(() => {});
const files = new Map();
const calls = [];
const deps = {
  async rpc(fn, args) {
    calls.push(fn);
    const keys = Object.keys(args);
    const isJson = (v) => v !== null && typeof v === 'object';
    const sql = `select ${fn}(${keys.map((k, i) => `${k} => $${i + 1}${isJson(args[k]) ? '::jsonb' : ''}`).join(', ')}) j`;
    return (await plugin(sql, keys.map((k) => (isJson(args[k]) ? J(args[k]) : args[k])))).j;
  },
  async upload(path, bytes) { files.set(path, bytes); },
  async remove(path) { files.delete(path); },
};

let seed = 0;
const shot = () => { seed += 1; return { bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, seed]), type: 'image/png' }; };
const loot = (rsn, items, more = {}) => J({
  type: 'LOOT', playerName: rsn, seasonalWorld: false, world: 302, regionId: 1,
  extra: { source: 'Cow', category: 'NPC', items: items.map(([name, quantity, priceEach]) => ({ id: 1, name, quantity, priceEach })) },
  ...more,
});
const COW = [['Cowhide', 1, 113], ['Raw beef', 1, 38], ['Bones', 1, 32]];
const CHICKEN = [['Raw chicken', 1, 24], ['Bones', 1, 32]];
const send = (payloadText, image = shot(), token = tok.mate) => handleDink({ token, payloadText, image }, deps);
const state = async (who) => (await site(who, 'select dink_demo_state() s'))[0].s;
const refused = async (who, sql) => site(who, sql).then(() => null, (e) => e.message);
const ready = async (key) => (await site(ids.org, 'select admin_dink_demo_ready() r'))[0].r.find((p) => p.id === ids[key]);

// ------------------------------------------------------ organisers first
ok('a player does not see it yet', J(await state(ids.mate)) === J({ allowed: false }));
ok('and cannot start it', /not open yet/.test(await refused(ids.mate, 'select dink_demo_start()')));
ok('an organiser can', (await state(ids.org)).allowed === true && await refused(ids.org, 'select dink_demo_start()') === null);
ok('a player cannot open it', /Admins only/.test(await refused(ids.mate, 'select admin_dink_demo_open(true)')));
ok('nor see who is ready', /Organisers only/.test(await refused(ids.mate, 'select admin_dink_demo_ready()')));
ok('a player cannot say what arrived',
  /permission denied/.test(await refused(ids.mate, `select dink_demo_note('${tok.mate}', 'Mate Iron', 'x', null, null, '[]')`)));
ok('nor read the tables', /permission denied/.test(await refused(ids.mate, 'select * from dink_demo_drops')));
await site(ids.org, 'select admin_dink_demo_open(true)');
ok('once opened, everybody can', (await state(ids.mate)).allowed === true);

// ------------------------------------------------- not opened: nothing kept
calls.length = 0;
await send(loot('Mate Iron', COW));
ok('a player who never opened it costs no extra call', !calls.includes('dink_demo_note'), J(calls));
ok('and nothing is kept', (await db.query('select count(*)::int n from dink_demo_drops')).rows[0].n === 0);
ok('the list says there is a link', (await ready('mate')).state === 'link');

// ------------------------------------------------------------ the problems
await site(ids.mate, 'select dink_demo_start()');
ok('waiting for the first drop', (await ready('mate')).state === 'waiting');
await send(J({ type: 'LEVEL', playerName: 'Mate Iron', extra: {} }), null);
ok('a level: the link works, loot is not on', (await state(ids.mate)).arrived[0]?.problem === 'not_loot');
await send(loot('Mate Iron', COW), null);
let s = await state(ids.mate);
ok('no screenshot is said, and does not count', s.arrived[0].problem === 'no_screenshot' && s.drops === 0 && s.gp === 0, J(s));
await send(loot('Mate Iron', COW, { seasonalWorld: true }));
ok('a Leagues world', (await state(ids.mate)).arrived[0].problem === 'seasonal_world');
await send(loot('Somebody Else', COW));
s = await state(ids.mate);
ok('an unknown name, with the name', s.arrived[0].problem === 'unknown_name' && s.arrived[0].rsn === 'Somebody Else' && s.drops === 0, J(s.arrived[0]));
await send(loot('Somebody Else', COW), null);
ok('the name is said before the screenshot', (await state(ids.mate)).arrived[0].problem === 'unknown_name');
ok('the list says what is wrong', J([(await ready('mate')).state, (await ready('mate')).problem]) === J(['problem', 'unknown_name']));
const before = (await state(ids.mate)).arrived.length;
await send(J({ type: 'LEVEL', playerName: 'Mate Iron', extra: {} }), null);
ok('a level after loot is left out', (await state(ids.mate)).arrived.length === before);

// --------------------------------------------------------------- the tasks
const cow = loot('Mate Iron', COW), pic = shot();
await send(cow, pic);
await send(cow, pic);
s = await state(ids.mate);
ok('a cow, sent twice, counts once', s.drops === 1 && s.cowhides === 1 && s.gp === 183 && s.arrived[0].problem === null, J(s));
ok('with what dropped', s.arrived[0].items === 'Cowhide, Raw beef, Bones' && s.arrived[0].source === 'Cow');
await Promise.all([1, 2, 3].map(() => send(loot('Mate Iron', CHICKEN))));
s = await state(ids.mate);
ok('three chickens', s.chickens === 3 && s.gp === 183 + 3 * 56 && s.done === false, J(s));
ok('three of four on the list', (await ready('mate')).state === 'going' && (await ready('mate')).done === 3);
for (let i = 0; i < 4; i++) await send(loot('Mate Iron', COW));
s = await state(ids.mate);
ok('1,000 GP together: ready', s.gp >= 1000 && s.done === true && (await ready('mate')).state === 'ready', J(s));
ok('no screenshot of a demo drop is kept', files.size === 0);

for (let i = 0; i < 25; i++) await send(loot('Mate Iron', CHICKEN));
s = await state(ids.mate);
ok('only the last twenty are kept, the count is not lost', s.arrived.length === 20 && s.chickens === 28, J([s.arrived.length, s.chickens]));
await site(ids.mate, 'select dink_demo_start(true)');
s = await state(ids.mate);
ok('starting over clears it', s.started && !s.done && s.drops === 0 && s.arrived.length === 0);

// ------------------------------------------------------- the real game first
const quiet = console.error; console.error = () => {};
const broken = { ...deps, rpc: (fn, a) => (fn === 'dink_demo_note' ? Promise.reject(new Error('down')) : deps.rpc(fn, a)) };
const r = await handleDink({ token: tok.mate, payloadText: loot('Mate Iron', COW), image: shot() }, broken);
const r2 = await handleDink({ token: tok.mate, payloadText: loot('Mate Iron', COW), image: null }, broken);
console.error = quiet;
ok('a demo that fails never fails the drop', r.status === 200 && r2.reason === 'no_screenshot', J([r, r2]));
ok('a made-up token changes nothing', (await send(loot('Mate Iron', COW), shot(), `hse_${'0'.repeat(64)}`)).status === 401);

// A drop a real event wants still goes there too.
await site(ids.org, 'select admin_dink_demo_open(false)');
ok('closed again: players no longer see it', (await state(ids.mate)).allowed === false);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
