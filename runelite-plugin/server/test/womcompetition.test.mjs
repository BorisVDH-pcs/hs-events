// Region Bingo's team competition on Wise Old Man
// (20261229260000_region_wom_competition.sql, 20261229270000_region_wom_gains.sql), on the real rules, with Wise Old
// Man played by a table: region_wom_call records what it is asked and answers
// with what the test put ready.
//
//   node womcompetition.test.mjs

import { buildPeople, J } from './fixture.mjs';

const { db, ids, site, trying } = await buildPeople();

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  cond ? pass++ : fail++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond ? '' : '  -- ' + J(extra)}`);
};
const q = async (sql, params = []) => (await db.query(sql, params)).rows;

await db.exec(`
  create table wom_asked (n serial, method text, path text, body jsonb);
  create table wom_answers (n serial, status int, body jsonb);
  create table wom_page (status int, body jsonb);   -- what a GET of the competition says
  create or replace function region_wom_call(p_method text, p_path text, p_body jsonb, out status int, out body jsonb)
  language plpgsql security definer set search_path = public as $$
  declare a wom_answers%rowtype;
  begin
    insert into wom_asked (method, path, body) values (p_method, p_path, p_body);
    delete from wom_answers where p_method <> 'GET' and n = (select min(n) from wom_answers) returning * into a;
    if p_method = 'GET' then
      select g.status, g.body into status, body from wom_page g;
    elsif found then status := a.status; body := a.body;
    elsif p_path = '/competitions' then
      status := 201; body := jsonb_build_object('verificationCode', '111-222-333', 'competition', jsonb_build_object('id', 777));
    else status := 200; body := '{}'; end if;
  end $$;`);
const answer = (status, body) => q('insert into wom_answers (status, body) values ($1, $2)', [status, body && J(body)]);
let reads = [];
const minute = async () => {
  await q('select region_wom_clock()');
  const r = await q('select method, path, body from wom_asked order by n');
  await q('delete from wom_asked');
  reads = r.filter((x) => x.method === 'GET');
  return r.filter((x) => x.method !== 'GET');
};
const newGame = async (name, ends = "now() + interval '7 days'") => {
  const g = (await site(ids.org, `select admin_new_game($1, 'regions', array['Red','Blue'], 3::smallint, ${ends}) id`, [name]))[0].id;
  for (let k = 1; k <= 11; k++) {
    await site(ids.org, 'select admin_set_tile($1, $2::smallint, 1::smallint, $3::jsonb)', [g, (k - 1) * 10 + 1, J({ name: `Filler ${k}` })]);
  }
  const team = {};
  for (const r of await q('select id, name from teams where game_id = $1', [g])) team[r.name] = r.id;
  await q(`insert into team_members (team_id, profile_id, role) values ($1,$2,'captain'), ($1,$3,'member'), ($4,$5,'captain')`,
    [team.Red, ids.red, ids.mate, team.Blue, ids.blue]);
  return { g, team };
};
const wom = async (g) => (await site(ids.org, 'select admin_region_wom($1) x', [g]))[0].x;
const set = (g, on, metrics, who = ids.org) => trying((s, p) => site(who, s, p), 'select admin_set_region_wom($1, $2, $3)', [g, on, metrics]);
const link = async (g, who) => (await site(who, 'select board_for_me($1) x', [g]))[0].x.regions?.wom;
const deletes = async () => (await q(`select url, body from net.sent where method = 'DELETE' order by id`));

await q(`insert into profile_accounts (profile_id, rsn, is_primary) values ($1, 'Mate_Alt', false)`, [ids.mate]);
const { g, team } = await newGame('Leagues');

// ---------------------------------------------------------------- setting up
ok('on by default, with total XP and EHB', J(await wom(g)).includes('"metrics": ["overall", "ehb"]') || (await wom(g)).metrics.join() === 'overall,ehb', await wom(g));
ok('a player cannot change it', /Not your game/.test(await set(g, true, ['zulrah'], ids.red)));
ok('nor look at it', /Not your game/.test(await trying((s, p) => site(ids.red, s, p), 'select admin_region_wom($1)', [g])));
ok('nor read the table', /permission denied/.test(await trying((s, p) => site(ids.org, s, p), 'select * from region_wom', [])));
ok('something that is not a metric is refused', /not a Wise Old Man metric/.test(await set(g, true, ['../x'])));
ok('nothing at all is refused', /at least one/.test(await set(g, true, [' '])));
ok('bosses and skills together are fine', (await set(g, true, ['Zulrah', 'overall', 'zulrah'])) === null
  && (await wom(g)).metrics.join() === 'zulrah,overall', await wom(g));
ok('nothing is sent before the start', (await minute()).length === 0);

// ---------------------------------------------------------------- the start
await site(ids.org, 'select start_game($1)', [g]);
let a = await minute();
ok('made at the start', a.length === 1 && a[0].method === 'POST' && a[0].path === '/competitions', a);
ok('with both teams and every account',
  J(a[0].body.teams.map((t) => [t.name, t.participants])) === J([['Red', ['Mate Alt', 'Mate Iron', 'Red Main']], ['Blue', ['Blue Main']]]), a[0].body.teams);
ok('its name, its tabs and its end', a[0].body.title === 'Leagues' && a[0].body.metrics.join() === 'zulrah,overall'
  && Math.abs(Date.parse(a[0].body.endsAt) - Date.now() - 7 * 864e5) < 60000, a[0].body);
ok('and a start in the future', Date.parse(a[0].body.startsAt) > Date.now() + 60000);
ok('every player gets the link, on the first tab', J(await link(g, ids.red)) === J({ id: 777, metric: 'zulrah' }) && (await link(g, ids.out))?.id === 777, await link(g, ids.red));
ok('the code goes to nobody', !J(await wom(g)).includes('111-222'), await wom(g));
ok('the next minute sends nothing', (await minute()).length === 0);

// ---------------------------------------------------------------- in step
await q('update team_members set team_id = $1 where profile_id = $2', [team.Blue, ids.mate]);
a = await minute();
ok('a player who changes team is changed there', a.length === 1 && a[0].method === 'PUT' && a[0].path === '/competitions/777'
  && a[0].body.verificationCode === '111-222-333' && a[0].body.teams[1].participants.length === 3, a);
ok('once', (await minute()).length === 0);
await site(ids.org, `select admin_set_end_time($1, now() + interval '9 days')`, [g]);
a = await minute();
ok('so is a new end time', a.length === 1 && Math.abs(Date.parse(a[0].body.endsAt) - Date.now() - 9 * 864e5) < 60000, a);
await set(g, true, ['vorkath']);
ok('and other tabs', (await minute())[0]?.body.metrics.join() === 'vorkath');
await q('update teams set name = $2 where id = $1', [team.Red, 'BLUE']);
a = await minute();
ok('two teams of one name are told apart', new Set(a[0].body.teams.map((t) => t.name.toLowerCase())).size === 2, a[0]?.body.teams);

// ---------------------------------------------------------------- XP and EHB per team
await q('update teams set name = $2 where id = $1', [team.Red, 'Red']);
await set(g, true, ['vorkath', 'ehb', 'overall']); await minute();
const gains = async (who) => (await site(who, 'select board_for_me($1) x', [g]))[0].x.regions?.gains;
const due = () => q(`update region_wom set made_at = now() - interval '1 hour', gains_at = now() - interval '11 minutes'`);
const page = async (status, body) => { await q('delete from wom_page'); await q('insert into wom_page values ($1, $2)', [status, body && J(body)]); };
const player = (username, xp, ehb, boss = 0) => ({
  teamName: 'whatever', updatedAt: '2026-12-29T21:00:00.000Z', player: { username },
  deltas: [['total', xp + boss], ['overall', xp], ['ehb', ehb], ['vorkath', boss]].map(([metric, gained]) => ({ metric, values: { gained, start: 1, end: 1 } })),
});
await page(200, { id: 777, participations: [player('red main', 1000, 1.5, 40), player('mate alt', 200, 0), player('mate iron', 30, 2.255), player('blue main', 4, 0), player('stranger', 9e6, 99)] });
await q(`update region_wom set made_at = now(), gains_at = null`); await minute();
ok('not read before Wise Old Man has', reads.length === 0 && (await gains(ids.red)) == null, reads);
await due(); await minute();
const now = await gains(ids.red);
const of = (x, t) => x.teams.find((r) => r.team_id === t);
ok('one request reads the competition', reads.length === 1 && reads[0].path === '/competitions/777' && reads[0].body === null, reads);
ok('added up by the teams of now, strangers left out', of(now, team.Red).overall === 1000 && of(now, team.Red).ehb === 1.5
  && of(now, team.Blue).overall === 234 && Math.abs(of(now, team.Blue).ehb - 2.26) < 0.01, now);
ok('total XP and EHB only, never the boss', now.metrics.join() === 'overall,ehb' && !/vorkath|40/.test(J(now.teams.map(({ team_id, ...r }) => r))), now);
ok('the other team and somebody without a team see the same', J(await gains(ids.blue)) === J(now) && J(await gains(ids.out)) === J(now));
await minute();
ok('not read again the next minute', reads.length === 0);
for (const [status, body] of [[null, null], [502, null], [200, { oops: 1 }], [200, { participations: 'x' }]]) {
  await page(status, body); await due(); await minute();
  ok(`the numbers stay after ${status} ${J(body)}`, reads.length === 1 && J(await gains(ids.red)) === J(now), await gains(ids.red));
}
await set(g, true, ['vorkath']); await minute(); await due(); await minute();
ok('neither tab over there: not read', reads.length === 0);
await page(200, { participations: [player('red main', 5, 0)] });

// ---------------------------------------------------------------- refusals
await q(`insert into profile_accounts (profile_id, rsn, is_primary) values ($1, 'Shy One', false), ($1, 'Bold One', false)`, [ids.red]);
await answer(403, { code: 'OPTED_OUT_PARTICIPANTS_FOUND', message: 'x', data: ['Shy One'] });
a = await minute();
ok('a new account is sent', J(a).includes('Shy One'), a);
a = await minute();
ok('somebody who opted out is left out, and the rest go in', a.length === 1 && !J(a).includes('Shy One') && J(a).includes('Bold One'), a);
ok('and the organiser is told', (await wom(g)).skipped.join() === 'shy one' && (await wom(g)).problem === null, await wom(g));
await set(g, true, ['nonsense']);
await answer(400, { code: 'VALIDATION_ERROR', message: 'Invalid enum value.' });
await minute();
ok('another refusal is shown', (await wom(g)).problem === 'Wise Old Man said: Invalid enum value.', await wom(g));
ok('and waits before trying again', (await minute()).length === 0);
await set(g, true, ['zulrah']);
await answer(502, null); await minute();
ok('a competition that is there is not made again when nobody answers', /keeps trying/.test((await wom(g)).problem));
await q(`update region_wom set retry_at = now() - interval '1 second'`);
a = await minute();
ok('it tries again by itself', a.length === 1 && a[0].method === 'PUT' && (await wom(g)).problem === null, a);

// ---------------------------------------------------------------- reading again
await q(`update region_wom set refreshed_at = now() - interval '25 hours'`);
a = await minute();
ok('once a day everybody is read again', a.length === 1 && a[0].path === '/competitions/777/update-all', a);
ok('and not twice', (await minute()).length === 0);
await q(`update games set ends_at = now() + interval '20 minutes' where id = $1`, [g]);
await q(`update region_wom set refreshed_at = now() - interval '3 hours'`);
await minute();
ok('and in the last half hour', (await minute())[0]?.path.endsWith('/update-all') && (await minute()).length === 0);

// ---------------------------------------------------------------- the end
await site(ids.org, 'select admin_end_game($1)', [g]);
await q(`update region_wom set made_at = now() - interval '1 day'`);
a = await minute();
ok('ended early, it ends early there', a.length === 1 && a[0].method === 'PUT' && Date.parse(a[0].body.endsAt) <= Date.now() && !a[0].body.teams, a);
ok('and is then left alone', (await minute()).length === 0);
ok('the link stays', (await link(g, ids.red))?.id === 777);
await q(`update region_wom set metrics = array['overall'], gains_at = now() - interval '11 minutes'`); await minute();
ok('read once more after the end', reads.length === 1 && of(await gains(ids.red), team.Red).overall === 5, await gains(ids.red));
await q(`update games set ended_at = now() - interval '3 hours' where id = $1`, [g]);
await q(`update region_wom set gains_at = now() - interval '1 hour'`); await minute();
ok('and not for ever', reads.length === 0);

// ---------------------------------------------------------------- reset, delete, off
await site(ids.org, 'select admin_reset_game($1, true)', [g]);
let d = await deletes();
ok('a reset deletes it, with the code', d.length === 1 && d[0].url.endsWith('/competitions/777') && d[0].body.verificationCode === '111-222-333', d);
ok('and the link goes, and the numbers', (await link(g, ids.red)) == null && (await gains(ids.red)) == null);
await site(ids.org, `select admin_set_end_time($1, now() + interval '5 days')`, [g]);
await site(ids.org, 'select start_game($1)', [g]);
ok('the next start makes a new one', (await minute())[0]?.path === '/competitions');
await set(g, false, ['zulrah']);
ok('switching it off deletes it', (await deletes()).length === 2 && (await link(g, ids.red)) == null);
ok('and none is made', (await minute()).length === 0);
await set(g, true, ['zulrah']);

await answer(null, null); await minute();
ok('a create without an answer is not repeated', (await minute()).length === 0 && (await wom(g)).tried === true, await wom(g));
await site(ids.org, 'select admin_region_wom_retry($1)', [g]);
ok('until the organiser says so', (await minute())[0]?.path === '/competitions' && (await wom(g)).competition_id === 777);
await set(g, true, ['ehb']); await answer(404, { code: 'COMPETITION_NOT_FOUND', message: 'x' }); await minute();
ok('one deleted over there is said, and not made again', (await wom(g)).stopped === 'gone' && (await link(g, ids.red)) == null && (await minute()).length === 0);
await site(ids.org, 'select admin_region_wom_retry($1)', [g]); await minute();
await site(ids.org, 'select admin_delete_game($1)', [g]);
ok('deleting the game deletes it', (await deletes()).length === 3 && (await q('select 1 from region_wom')).length === 0);

const two = await newGame('Later', 'null');
await site(ids.org, 'select start_game($1)', [two.g]);
ok('without an end time it waits, and says why', (await minute()).length === 0 && /end time/.test((await wom(two.g)).problem), await wom(two.g));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
