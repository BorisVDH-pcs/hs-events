// The `push` function's own code: the encryption against the worked example in
// RFC 8291 (Appendix A), and the sending against a pretend push service.
//   node push.test.mjs

import assert from 'node:assert/strict';
import { webcrypto as wc } from 'node:crypto';
import { encrypt, fromB64, makeKeys, toB64, vapid } from '../../../supabase/functions/push/webpush.mjs';
import { publicKey, sendWaiting } from '../../../supabase/functions/push/handle.mjs';

let n = 0;
const ok = (name) => { n += 1; console.log(`ok   ${name}`); };

// ---- RFC 8291, Appendix A ----
{
  const priv = 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw';
  const pub = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
  const raw = fromB64(pub);
  const jwk = { kty: 'EC', crv: 'P-256', d: priv, x: toB64(raw.slice(1, 33)), y: toB64(raw.slice(33)) };
  const alg = { name: 'ECDH', namedCurve: 'P-256' };
  const { d: _d, ...open } = jwk;
  const own = {
    privateKey: await wc.subtle.importKey('jwk', jwk, alg, true, ['deriveBits']),
    publicKey: await wc.subtle.importKey('jwk', open, alg, true, []),
  };
  const body = await encrypt('When I grow up, I want to be a watermelon', {
    p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  }, { own, salt: fromB64('DGv6ra1nlYgDCS1FRnbzlw') });
  assert.equal(toB64(body),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  ok('a message comes out byte for byte as in RFC 8291');
}

// ---- the signed note ----
{
  const keys = await makeKeys();
  const header = await vapid('https://web.push.apple.com/abc', keys, 'https://example.test', 1_800_000_000_000);
  const [, jwt, k] = header.match(/^vapid t=(.+), k=(.+)$/);
  const [h, p, s] = jwt.split('.');
  assert.equal(k, keys.publicKey);
  assert.deepEqual(JSON.parse(Buffer.from(p, 'base64url')),
    { aud: 'https://web.push.apple.com', exp: 1_800_043_200, sub: 'https://example.test' });
  const key = await wc.subtle.importKey('raw', fromB64(k), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await wc.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, fromB64(s), Buffer.from(`${h}.${p}`)));
  ok('the signature checks out against the key browsers are given');
}

// ---- sending ----
function world(devices) {
  const w = {
    setup: null, outbox: [{ id: 7, game_id: 'g', title: 'Bingo', body: 'Pizza at nine', devices }],
    done: [], posts: [], answer: () => 201,
  };
  w.deps = {
    sendUrl: 'https://project.test/functions/v1/push/send',
    subject: 'https://project.test',
    async rpc(fn, a) {
      if (fn === 'push_keys') {
        if (a.p_public && !w.setup) w.setup = { public_key: a.p_public, private_key: a.p_private, url: a.p_url };
        return w.setup ? [w.setup] : [];
      }
      if (fn === 'push_take') return w.outbox.splice(0);
      if (fn === 'push_done') { w.done.push(a); return null; }
      throw new Error(fn);
    },
    async fetch(url, init) {
      w.posts.push({ url, init });
      const status = await w.answer(url);
      return { status, body: null };
    },
  };
  return w;
}
async function phone(id) {
  const pair = await wc.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  return {
    id, endpoint: `https://fcm.googleapis.com/${id}`,
    p256dh: toB64(await wc.subtle.exportKey('raw', pair.publicKey)),
    auth: toB64(wc.getRandomValues(new Uint8Array(16))),
  };
}

{
  const w = world([]);
  assert.deepEqual(await sendWaiting(w.deps), { messages: 0, sent: 0, failed: 0, gone: 0 });
  assert.equal(w.outbox.length, 1);
  ok('nothing is taken before there is a key');
  const a = await publicKey(w.deps);
  assert.equal(await publicKey(w.deps), a);
  assert.equal(w.setup.url, w.deps.sendUrl);
  ok('the key is made once, and every browser gets the same one');
}
{
  const devices = await Promise.all(Array.from({ length: 60 }, (_, i) => phone(`d${i}`)));
  const w = world(devices);
  await publicKey(w.deps);
  w.answer = (url) => {
    if (url.endsWith('/d3')) return 410;
    if (url.endsWith('/d4')) return 500;
    if (url.endsWith('/d5')) throw new Error('no answer');
    return 201;
  };
  assert.deepEqual(await sendWaiting(w.deps), { messages: 1, sent: 57, failed: 2, gone: 1 });
  assert.deepEqual(w.done, [{ p_id: 7, p_gone: ['d3'] }]);
  assert.equal(new Set(w.posts.map((p) => p.url)).size, 60);
  ok('sixty devices are each written to once, and one that is gone is taken off');
  assert.ok(w.posts.every((p) => !Buffer.from(p.init.body).includes('Pizza')));
  assert.equal(w.posts[0].init.headers['content-encoding'], 'aes128gcm');
  ok('the text does not travel readable');
}

console.log(`\n${n} passed`);
