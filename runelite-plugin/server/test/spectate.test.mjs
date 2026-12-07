// Spectating a finished game (Boris, 2026-12-07;
// supabase/migrations/20261207190000_spectate_finished_games.sql).
//
// admin_board_for_team() -- the organiser's "View as team" -- opened to every
// signed-in player, for a finished game only, without the screenshots, the
// team's private feed or the captain's screen. Offline, on the replay of
// every migration.
//
//   node spectate.test.mjs

import { addBingo, buildGame } from './fixture.mjs';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  cond ? pass++ : fail++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond ? '' : '  -- ' + extra}`);
};
const S = (v) => JSON.stringify(v);

const base = await buildGame({ dink: false });
const { db, ids, site, trying } = base;
const { gb: bingo, teamB, TB } = await addBingo(base);

const board = async (who, team, role = 'member') => (await site(who,
  'select admin_board_for_team($1, $2, $3::team_role) j', [bingo, team, role]))[0].j;
const refused = (who, team) => trying((sql, p) => site(who, sql, p),
  'select admin_board_for_team($1, $2) j', [bingo, team]);
const canSpectate = async (who) => (await site(who, 'select may_spectate_game($1) b', [bingo]))[0].b;

// Red finishes two squares, with a screenshot on one and the evidence event
// that goes with it -- the team-private kind.
await site(ids.org, 'select start_game($1)', [bingo]);
const claim = (await db.query(
  `insert into tile_claims (team_id, tile_id, status, fired_at) values ($1, $2, 'completed', now()) returning id`,
  [teamB.Red, TB.whip])).rows[0].id;
await db.query(`insert into tile_claims (team_id, tile_id, status, fired_at) values ($1, $2, 'completed', now())`,
  [teamB.Red, TB.pickaxe]);
await db.query(
  `insert into tile_evidence (claim_id, team_id, storage_path, uploaded_by, uploaded_by_name)
   values ($1, $2, 'red/whip.png', $3, 'Red Cap')`, [claim, teamB.Red, ids.red]);
await db.query(
  `insert into game_events (game_id, team_id, type, payload)
   values ($1, $2, 'evidence_submitted', '{"tile":"Abyssal whip"}')`, [bingo, teamB.Red]);

// ------------------------------------------------------------ while it runs
ok('while the game runs, an outsider cannot look at a team’s board',
   /until the game is over/.test(await refused(ids.out, teamB.Red) ?? ''));
ok('and neither can the other team look at it', Boolean(await refused(ids.blue, teamB.Red)));
ok('may_spectate_game says no to a running game', (await canSpectate(ids.out)) === false);
ok('an organiser still can, as before', Boolean((await board(ids.org, teamB.Red))?.tiles));

// ------------------------------------------------------------ once it is over
await site(ids.org, 'select admin_end_game($1)', [bingo]);
ok('once it is over, anybody signed in may look in', (await canSpectate(ids.out)) === true);
{
  const b = await board(ids.out, teamB.Red, 'captain');
  ok('an outsider gets the team’s board', b?.game?.id === bingo && Array.isArray(b?.tiles), S(Object.keys(b ?? {})));
  ok('as one of its members, never as the captain, whatever is asked',
     b?.memberships?.length === 1 && b.memberships[0].team_id === teamB.Red
     && b.memberships[0].role === 'member', S(b?.memberships));
  const done = (b?.tiles ?? []).filter((t) => t.claim_status === 'completed').map((t) => t.name).sort();
  ok('with the squares the team finished, named, as the team saw them',
     S(done) === S(['Pickaxe', 'Whip']), S(done));
  ok('but no screenshots', S(b?.evidence) === '[]', S(b?.evidence));
  ok('and only the public feed: none of the team’s private events',
     !(b?.events ?? []).some((e) => e.type === 'evidence_submitted'), S((b?.events ?? []).map((e) => e.type)));
}
{
  const b = await board(ids.blue, teamB.Red);
  ok('the other team may look at it now too', Array.isArray(b?.tiles) && S(b?.evidence) === '[]');
}
{
  const b = await board(ids.org, teamB.Red, 'captain');
  ok('an organiser still gets the screenshots', (b?.evidence ?? []).length === 1, S(b?.evidence));
  ok('and the captain’s screen when asked', b?.memberships?.[0]?.role === 'captain');
  ok('and the team’s private feed', (b?.events ?? []).some((e) => e.type === 'evidence_submitted'));
}
ok('a team from another game is still refused',
   /not in this game/.test(await refused(ids.out, base.team.Red) ?? ''));
ok('signed out, it cannot be called at all',
   Boolean(await trying(async (sql, p) => db.transaction(async (tx) => {
     await tx.query('set local role anon');
     return (await tx.query(sql, p)).rows;
   }), 'select admin_board_for_team($1, $2) j', [bingo, teamB.Red])));

// ------------------------------------------------------------ hidden games
await site(ids.org, 'select admin_set_game_hidden($1, true)', [bingo]);
ok('a hidden game’s boards stay with its own people', Boolean(await refused(ids.out, teamB.Red)));
ok('who can still look', Array.isArray((await board(ids.red, teamB.Blue))?.tiles));
await site(ids.org, 'select admin_set_game_hidden($1, false)', [bingo]);

// ------------------------------------------------------------ re-opened
await db.query(`update games set status = 'active' where id = $1`, [bingo]);
ok('a game re-opened is a running game again: no more looking in', Boolean(await refused(ids.out, teamB.Red)));
await db.query(`update games set status = 'finished' where id = $1`, [bingo]);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
