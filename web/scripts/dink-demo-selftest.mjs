// lib/dinkDemo.js, and that its problems are the ones the server can answer.
import { readFileSync } from 'node:fs';
import { demoProblem, demoTasks, readyOrder, readyWords } from '../src/lib/dinkDemo.js';

let pass = 0, fail = 0;
const ok = (name, cond) => { cond ? pass++ : fail++; if (!cond) console.log(`FAIL ${name}`); };
const done = (s) => demoTasks(s).filter((t) => t.done).map((t) => t.key).join();

ok('nothing yet', done({}) === '');
ok('one cow is two tasks', done({ drops: 1, cowhides: 1, gp: 183 }) === 'any,cowhide');
ok('two chickens is not three', done({ drops: 2, chickens: 2 }) === 'any');
ok('all four', done({ drops: 9, cowhides: 6, chickens: 3, gp: 1000 }) === 'any,cowhide,chicken,gp');
ok('progress stops at the goal', demoTasks({ chickens: 28, gp: 5000 })[2].progress === '3 / 3'
  && demoTasks({ gp: 5000 })[3].progress === '1,000 GP');

const handle = readFileSync(new URL('../../supabase/functions/intake/handle.mjs', import.meta.url), 'utf8');
const reasons = [...handle.matchAll(/refuse\('(\w+)'\)/g)].map((m) => m[1]);
ok('the intake refuses for reasons', reasons.length >= 4);
for (const r of [...reasons, 'unknown_name', 'not_loot']) {
  ok(`${r} has words of its own`, demoProblem(r).short !== 'Did not count');
}
ok('the name is in the words', demoProblem('unknown_name', 'Zezima Alt').title.includes('Zezima Alt'));
ok('no problem, no words', demoProblem(null) === null);
ok('a reason nobody wrote yet still says something', demoProblem('new_one').title.length > 0);
ok('help first, ready last', readyOrder([{ state: 'ready' }, { state: 'none' }, { state: 'problem' }])
  .map((r) => r.state).join() === 'problem,none,ready');
ok('a problem in words', readyWords({ state: 'problem', problem: 'no_screenshot' }).text === 'No screenshot');

console.log(`dink-demo: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
