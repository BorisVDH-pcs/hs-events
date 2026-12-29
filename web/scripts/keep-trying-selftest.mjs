// A database request that gets no answer (lib/keepTrying.js): one that reads is
// tried again until it works, one that changes something is sent once.

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  NOT_SURE, READS, connectionDown, isRead, keepTrying, onConnection, pauseBefore, userOf,
} from '../src/lib/keepTrying.js';

const DB = 'https://x.supabase.co';
const LOAD = `${DB}/rest/v1/rpc/board_if_new`;
const CLAIM = `${DB}/rest/v1/rpc/claim_tile`;
const token = (sub, n = 1) => `h.${btoa(JSON.stringify({ sub, n }))}.s`;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

// A site that does not answer the first `away` requests.
function site(away, answer = () => json({ ok: true })) {
  const s = { calls: [], away };
  s.fetch = async (url, init) => {
    s.calls.push({ url, init });
    if (s.away > 0) { s.away -= 1; throw new TypeError('Load failed'); }
    return answer();
  };
  return s;
}
const wait = async () => false;

// ---- what counts as reading ----
{
  assert.ok(isRead(`${DB}/rest/v1/games?select=*`));
  assert.ok(isRead(LOAD, 'POST'));
  assert.ok(isRead(`${DB}/storage/v1/object/sign/evidence`, 'POST'));
  for (const [url, method] of [
    [CLAIM, 'POST'], [`${DB}/rest/v1/games`, 'POST'], [`${DB}/rest/v1/games?id=eq.1`, 'PATCH'],
    [`${DB}/rest/v1/games?id=eq.1`, 'DELETE'], [`${DB}/storage/v1/object/evidence/a.webp`, 'POST'],
    [`${DB}/auth/v1/token`, 'POST'],
  ]) assert.ok(!isRead(url, method), `${method} ${url}`);
}

// Every function on the list, as the migrations last left it, writes nothing.
{
  const dir = new URL('../../supabase/migrations/', import.meta.url);
  const bodies = new Map();
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) {
    const sql = readFileSync(new URL(f, dir), 'utf8').replace(/--.*/g, '');
    for (const m of sql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?(\w+)\s*\([\s\S]*?(\$\w*\$)([\s\S]*?)\2/gi)) {
      bodies.set(m[1].toLowerCase(), m[3]);
    }
  }
  for (const name of READS) {
    assert.ok(bodies.has(name), `${name} is in the migrations`);
    assert.doesNotMatch(bodies.get(name), /\b(insert\s+into|update\s+\w+\s+(\w+\s+)?set|delete\s+from|net\.http)\b/i, `${name} only reads`);
  }
}

// ---- reading ----
{
  const s = site(2);
  const res = await keepTrying(s.fetch, { wait })(LOAD, { method: 'POST', body: '{}' });
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(s.calls.length, 3);
}

// A no is an answer: passed on, not asked again.
{
  const s = site(0, () => json({ message: 'Admins only' }, 400));
  const res = await keepTrying(s.fetch, { wait })(LOAD, { method: 'POST' });
  assert.equal(res.status, 400);
  assert.equal(s.calls.length, 1);
}

// An answer that breaks off half-way is no answer.
{
  let n = 0;
  const cut = async () => {
    n += 1;
    if (n > 1) return json([1]);
    return new Response(new ReadableStream({ start(c) { c.error(new TypeError('Load failed')); } }));
  };
  assert.deepEqual(await (await keepTrying(cut, { wait })(LOAD, { method: 'POST' })).json(), [1]);
}

// Said after a few tries, and taken back when it works.
{
  const told = [];
  const stop = onConnection(() => told.push(connectionDown()));
  await keepTrying(site(2).fetch, { wait })(LOAD, { method: 'POST' });
  assert.deepEqual(told, [], 'a short gap is not mentioned');
  await keepTrying(site(6).fetch, { wait })(LOAD, { method: 'POST' });
  assert.deepEqual(told, [true, false]);
  stop();
}

// The same question waits together; another one waits by itself.
{
  const s = site(3);
  const send = keepTrying(s.fetch, { wait: () => new Promise((r) => { setTimeout(r, 5, false); }) });
  const all = await Promise.all([
    send(LOAD, { method: 'POST', body: 'a' }), send(LOAD, { method: 'POST', body: 'a' }),
    send(LOAD, { method: 'POST', body: 'b' }),
  ]);
  for (const r of all) assert.deepEqual(await r.json(), { ok: true });
  assert.equal(s.calls.length, 5, 'three that failed, then one for a and one for b');
}

// A page that slept: asked again with the token of now, and not for somebody else.
{
  const init = { method: 'POST', headers: { Authorization: `Bearer ${token('me')}` } };
  const s = site(1);
  await keepTrying(s.fetch, { wait, currentToken: async () => token('me', 2) })(LOAD, init);
  assert.equal(new Headers(s.calls[1].init.headers).get('authorization'), `Bearer ${token('me', 2)}`);
  assert.equal(userOf(`Bearer ${token('me')}`), 'me');
  for (const now of [null, token('you')]) {
    const o = site(1);
    const res = await keepTrying(o.fetch, { wait, currentToken: async () => now })(LOAD, init);
    assert.equal(res.status, 401);
    assert.equal(o.calls.length, 1);
  }
}

// ---- changing something ----
{
  const s = site(1);
  const res = await keepTrying(s.fetch, { wait })(CLAIM, { method: 'POST' });
  assert.equal(s.calls.length, 1, 'never sent twice');
  assert.equal(res.status, 504);
  assert.equal((await res.json()).message, NOT_SURE);
  await assert.rejects(keepTrying(site(1).fetch, { wait })(`${DB}/auth/v1/token`, { method: 'POST' }), /Load failed/);
}

assert.ok(pauseBefore(0, () => 1) < 500);
assert.ok(pauseBefore(99, () => 1) <= 18001);

console.log('keep-trying: ok');
