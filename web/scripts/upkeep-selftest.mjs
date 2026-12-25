// The parts that keep an open page right and tell the hosts when something is
// not: asking only for what changed (lib/boardDelta.js), noticing a new version
// (lib/version.js), fetching a part of the site when it is needed
// (lib/lazyPart.js), what of an error is told (lib/errorReport.js), and the age
// of the backup (lib/backup.js). And that the public copy of a screenshot made
// for Discord is asked to go after 30 days (lib/imgbb.js).

import assert from 'node:assert/strict';
import { NO_COPY, applyBoard } from '../src/lib/boardDelta.js';
import { newerVersion } from '../src/lib/version.js';
import { loadPart } from '../src/lib/lazyPart.js';
import { clean, errorReport } from '../src/lib/errorReport.js';
import { backupState, backupText } from '../src/lib/backup.js';
import { uploadToImgbb } from '../src/lib/imgbb.js';

// ---- only what changed ----
{
  const a = { id: 'a', name: 'A' }; const b = { id: 'b', name: 'B' };
  const first = applyBoard(NO_COPY, {
    have: { game: '1', scores: '1', tiles: 'aaaaaaaabbbbbbbb' }, parts: { game: { id: 'g' }, scores: [1] }, tiles: [a, b],
  });
  assert.deepEqual(first.board, { game: { id: 'g' }, scores: [1], tiles: [a, b] });

  assert.equal(applyBoard(first, { have: {}, parts: {} }), first, 'nothing new is the very same copy');

  const b2 = { id: 'b', name: 'B', claim_status: 'active' };
  const second = applyBoard(first, { have: { tiles: 'aaaaaaaacccccccc' }, parts: {}, tiles: [null, b2] });
  assert.equal(second.board.tiles[0], a);
  assert.equal(second.board.tiles[1], b2);
  assert.equal(second.have.game, '1');
  assert.deepEqual(first.board.tiles, [a, b], 'the older copy is not touched');

  // Two answers to questions asked with the same copy, back in the wrong
  // order: each is whole by itself.
  const late = applyBoard(first, { have: { scores: '2' }, parts: { scores: [2] } });
  assert.deepEqual(late.board, { game: { id: 'g' }, scores: [2], tiles: [a, b] });

  assert.deepEqual(applyBoard(first, { have: { tiles: '' }, parts: {}, tiles: [] }).board.tiles, []);
  assert.throws(() => applyBoard(NO_COPY, { have: { tiles: 'x' }, parts: {}, tiles: [null] }), /incomplete/);
}

// ---- a newer version ----
{
  const says = (body, ok = true) => async () => ({ ok, json: async () => body });
  assert.equal(await newerVersion({ running: 'v1', get: says({ version: 'v2' }) }), true);
  assert.equal(await newerVersion({ running: 'v1', get: says({ version: 'v1' }) }), false);
  assert.equal(await newerVersion({ running: 'v1', get: says({}, false) }), false);
  assert.equal(await newerVersion({ running: 'v1', get: says({}) }), false);
  assert.equal(await newerVersion({ running: 'v1', get: async () => { throw new Error('offline'); } }), false);
  assert.equal(await newerVersion({ running: null, get: says({ version: 'v2' }) }), false, 'while developing');
}

// ---- a part of the site ----
{
  const world = (newer) => {
    const kept = new Map();
    const w = { reloads: 0, at: 1e9 };
    w.opts = {
      newer: async () => newer, wait: async () => {}, reload: () => { w.reloads += 1; }, now: () => w.at,
      store: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) },
    };
    return w;
  };
  const failing = (times) => { let n = 0; return async () => { n += 1; if (n <= times) throw new Error('404'); return 'part'; }; };

  let w = world(false);
  assert.equal(await loadPart(failing(0), w.opts), 'part');
  assert.equal(await loadPart(failing(2), w.opts), 'part', 'a dropped connection is tried again');
  await assert.rejects(loadPart(failing(9), w.opts), /did not load/);
  assert.equal(w.reloads, 0);

  // Taken away by a deploy: reload, once.
  w = world(true);
  const settled = await Promise.race([loadPart(failing(9), w.opts).then(() => 'done'), new Promise((r) => setTimeout(r, 20, 'waiting'))]);
  assert.equal(settled, 'waiting');
  assert.equal(w.reloads, 1);
  w.at += 5000;
  await assert.rejects(loadPart(failing(9), w.opts), /did not load/);
  assert.equal(w.reloads, 1, 'a reload that did not help is not repeated');
}

// ---- what is told of an error ----
{
  assert.equal(errorReport(new Error('Failed to fetch'), 'x'), null);
  assert.equal(errorReport(new Error('ResizeObserver loop limit exceeded'), 'x'), null);
  assert.equal(errorReport(undefined, 'x'), null);
  const ext = new Error('x is undefined'); ext.stack = 'at chrome-extension://abc/x.js:1';
  assert.equal(errorReport(ext, 'x'), null);

  const e = new Error('Cannot read properties of undefined');
  e.stack = 'at f (https://site.test/assets/index-1.js?token=abc:1:2)';
  const r = errorReport(e, 'board');
  assert.equal(r.place, 'board');
  assert.equal(r.detail, 'at f (https://site.test/assets/index-1.js)');
  assert.equal(clean('Bearer eyJabc.def.ghi and hse_12ab for me@site.test'), 'Bearer [token] and [token] for [address]');
  assert.ok(errorReport(new Error('a'.repeat(900)), 'x').message.length <= 300);
}

// ---- the backup ----
{
  const now = Date.parse('2026-12-25T12:00:00Z');
  const ago = (h) => new Date(now - h * 3600000).toISOString();
  assert.deepEqual(backupText({ at: ago(10), on: true, failing: false }, now), { ok: true, text: 'The last copy is 10 hours old.' });
  assert.equal(backupText({ at: ago(40), on: true, failing: false }, now).ok, false);
  assert.match(backupText({ at: ago(24 * 55), on: false, failing: true }, now).text, /switched off.*55 days/);
  assert.match(backupText({ at: ago(30), on: true, failing: true }, now).text, /failed.*30 hours/);
  assert.equal(backupText({ at: null, on: true, failing: false }, now).ok, false);

  const get = async (url) => ({
    ok: true,
    json: async () => (url.endsWith('db-backup.yml') ? { state: 'disabled_manually' }
      : { workflow_runs: [url.includes('success') ? { updated_at: ago(5) } : { conclusion: 'failure' }] }),
  });
  assert.deepEqual(await backupState(get), { on: false, at: ago(5), failing: true });
  await assert.rejects(backupState(async () => ({ ok: false })), /GitHub/);
}

// ---- the public copy for Discord ----
{
  const real = globalThis.fetch;
  let asked = null;
  globalThis.fetch = async (url, init) => {
    asked = { url: new URL(url), init };
    return { ok: true, json: async () => ({ data: { url: 'https://i.ibb.co/x/y.png' } }) };
  };
  try {
    assert.equal(await uploadToImgbb(new Blob(['x']), 'a key&'), 'https://i.ibb.co/x/y.png');
    assert.equal(asked.url.searchParams.get('expiration'), '2592000', '30 days, in seconds');
    assert.equal(asked.url.searchParams.get('key'), 'a key&');
    assert.ok(asked.init.body.get('image'));
    asked = null;
    assert.equal(await uploadToImgbb(new Blob(['x'])), null, 'without a key nothing is sent');
    assert.equal(asked, null);
  } finally { globalThis.fetch = real; }
}

console.log('upkeep selftest: ok');
