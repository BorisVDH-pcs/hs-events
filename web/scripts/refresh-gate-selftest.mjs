// The gate that turns a burst of game events into one board reload
// (src/lib/refreshGate.js), on a clock of its own: nothing here really waits.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRefreshGate, GAP_MS, JITTER_MS, MAX_GAP_MS, SLOW, STUCK_MS } from '../src/lib/refreshGate.js';

/** Timers that run only when told to, in order, letting promises settle between.
 *  Whole milliseconds, like Date.now: fractions would round a gap to just under itself. */
function fakeClock() {
  let t = 0; let seq = 0;
  const timers = new Map();
  return {
    now: () => t,
    setTimer: (fn, ms) => { timers.set(++seq, { fn, at: t + Math.ceil(Math.max(0, ms)) }); return seq; },
    clearTimer: (id) => timers.delete(id),
    async to(end) {
      for (;;) {
        const next = [...timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        timers.delete(next[0]);
        t = next[1].at;
        next[1].fn();
        await new Promise((r) => { setImmediate(r); });
      }
      t = end;
    },
  };
}

function page(clock, { random = Math.random, answer = () => undefined } = {}) {
  const loads = [];
  const gate = createRefreshGate(() => { loads.push(clock.now()); return answer(loads.length); }, { ...clock, random });
  return { gate, loads };
}

// ---- One row ----
{
  const c = fakeClock(); const p = page(c, { random: () => 0.5 });
  p.gate.request();
  await c.to(60_000);
  assert.deepEqual(p.loads, [JITTER_MS / 2], 'one row: one load, within the jitter');
}

// ---- A burst, and the last row is never lost ----
{
  const c = fakeClock(); const p = page(c);
  for (let i = 0; i < 20; i++) { await c.to(i * 250); p.gate.request(); }
  const lastRow = c.now();
  await c.to(60_000);
  assert.ok(p.loads.length <= 5, `twenty rows in five seconds: at most five loads, not ${p.loads.length}`);
  assert.ok(p.loads.at(-1) >= lastRow, 'and one that starts after the last row');
  p.loads.slice(1).forEach((at, i) => assert.ok(at - p.loads[i] >= GAP_MS, 'never closer than the gap'));
}

// ---- A shot is not shown before its reveal, nor forgotten ----
{
  const c = fakeClock(); const p = page(c, { random: () => 0 });
  p.gate.request(6000);
  await c.to(5999);
  assert.equal(p.loads.length, 0, 'a shot on its own waits for the reveal');
  await c.to(60_000);
  assert.deepEqual(p.loads, [6000]);
}
{
  const c = fakeClock(); const p = page(c, { random: () => 0 });
  p.gate.request(6000);
  await c.to(100);
  p.gate.request();
  await c.to(60_000);
  assert.deepEqual(p.loads, [100, 6000], 'a claim meanwhile loads at once, and the shot still gets its own');
}
{
  const c = fakeClock(); const p = page(c, { random: () => 0 });
  p.gate.request();
  p.gate.request(6000);
  await c.to(60_000);
  assert.deepEqual(p.loads, [0, 6000], 'the same, the claim first');
}

// ---- A slow, failing or lost answer ----
{
  const c = fakeClock();
  const slow = () => new Promise((r) => { c.setTimer(r, 3000); });
  const p = page(c, { random: () => 0, answer: slow });
  p.gate.request();
  await c.to(1000);
  p.gate.request();
  await c.to(3000 * SLOW - 1);
  assert.equal(p.loads.length, 1, 'loads do not pile up on a slow server, and it gets room to catch up');
  await c.to(60_000);
  assert.deepEqual(p.loads, [0, 3000 * SLOW], 'the waiting row still gets its load');
}
{
  const c = fakeClock(); const took = [3000, 100, 100];
  const p = page(c, { random: () => 0, answer: (n) => new Promise((r) => { c.setTimer(r, took[n - 1]); }) });
  p.gate.request(); await c.to(1000); p.gate.request(); await c.to(9200); p.gate.request();
  await c.to(60_000);
  assert.deepEqual(p.loads, [0, 9000, 9000 + GAP_MS], 'one quick answer and the pace is back to normal');
}
{
  const c = fakeClock();
  const p = page(c, { random: () => 0, answer: () => Promise.reject(new Error('offline')) });
  p.gate.request(); await c.to(3000); p.gate.request(); await c.to(60_000);
  assert.equal(p.loads.length, 2, 'a failed load does not stop the next one');
}
{
  const c = fakeClock();
  const p = page(c, { random: () => 0, answer: () => new Promise(() => {}) });
  p.gate.request(); await c.to(1000); p.gate.request(); await c.to(60_000);
  assert.deepEqual(p.loads, [0, MAX_GAP_MS], 'a reply that never comes does not freeze the board');
}

// ---- Leaving the game ----
{
  const c = fakeClock(); const p = page(c);
  p.gate.request(); p.gate.close(); p.gate.request();
  await c.to(60_000);
  assert.equal(p.loads.length, 0, 'nothing lands after the page has moved on');
}

// ---- The whole clan: 56 players in 4 teams, 20 tiles completed in 5 seconds ----
// A completion is two rows: one everybody hears, one only the team does.
{
  const c = fakeClock();
  const pages = Array.from({ length: 56 }, () => page(c));
  let before = 0;
  for (let i = 0; i < 20; i++) {
    await c.to(i * 250);
    pages.forEach((p, n) => {
      p.gate.request(); before++;
      if (n % 4 === i % 4) { p.gate.request(); before++; }
    });
  }
  await c.to(60_000);
  const after = pages.reduce((n, p) => n + p.loads.length, 0);
  assert.equal(before, 1400);
  assert.ok(after <= 56 * 4, `at most four loads a page, got ${after} in all`);
  console.log(`refresh-gate selftest: ok (20 completions, 56 players: ${before} board loads before, ${after} now)`);
}

// ---- Wired in ----
const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
assert.match(read('hooks/useGame.js'), /createRefreshGate\(\(\) => \{[^}]*return load\(\);/, 'the board loads through the gate');
assert.match(read('hooks/useGame.js'), /heldUntil\.current = Date\.now\(\) \+ delay/, 'and not before a shot has been told');
for (const f of ['bingo/BingoGame', 'territory/TerritoryGame', 'regions/RegionsGame']) {
  assert.match(read(`components/${f}.jsx`), /useSettleAtEnd\(\{/, `${f} spreads out the end of the game`);
}
assert.match(read('components/WaitingDrops.jsx'), /events\?\.\[0\]\?\.id/, 'waiting drops follow the newest line');
assert.doesNotMatch(read('App.jsx'), /^import Admin /m, 'players do not download the console');
