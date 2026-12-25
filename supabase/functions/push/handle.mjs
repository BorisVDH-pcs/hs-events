// What the `push` function does, without the server around it, so that it can
// be tested offline (runelite-plugin/server/test/push.test.mjs).

import { encrypt, makeKeys, vapid } from './webpush.mjs';

/** The public key browsers sign up with. Made on the first call ever. */
export async function publicKey(deps) {
  let [row] = await deps.rpc('push_keys', {});
  if (!row) {
    const made = await makeKeys();
    [row] = await deps.rpc('push_keys', {
      p_public: made.publicKey, p_private: made.privateKey, p_url: deps.sendUrl,
    });
  }
  return row.public_key;
}

// How many devices are written to at the same time.
const AT_ONCE = 20;

/**
 * Sends everything that is waiting. Answers { messages, sent, failed, gone }.
 *
 * One device that fails holds up nobody: the push service itself keeps trying
 * a phone that is off, for as long as `ttl` says, so an answer other than
 * "accepted" is rare and is only counted.
 */
export async function sendWaiting(deps) {
  const total = { messages: 0, sent: 0, failed: 0, gone: 0 };
  const [keys] = await deps.rpc('push_keys', {});
  if (!keys) return total;
  const own = { publicKey: keys.public_key, privateKey: keys.private_key };

  for (;;) {
    const waiting = await deps.rpc('push_take', {});
    if (!waiting?.length) return total;
    for (const m of waiting) {
      const gone = [];
      const text = JSON.stringify({ title: m.title, body: m.body, tag: `hs-${m.id}` });
      const queue = [...m.devices];
      const worker = async () => {
        for (let d = queue.shift(); d; d = queue.shift()) {
          try {
            const status = await sendOne(d, text, own, deps);
            if (status === 404 || status === 410) { gone.push(d.id); total.gone += 1; }
            else if (status >= 200 && status < 300) total.sent += 1;
            else { total.failed += 1; deps.log?.(`push service answered ${status}`); }
          } catch (e) {
            total.failed += 1;
            deps.log?.(`push failed: ${e.message}`);
          }
        }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, worker));
      await deps.rpc('push_done', { p_id: m.id, p_gone: gone });
      total.messages += 1;
    }
  }
}

async function sendOne(device, text, own, deps) {
  const res = await deps.fetch(device.endpoint, {
    method: 'POST',
    headers: {
      authorization: await vapid(device.endpoint, own, deps.subject),
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: '3600',          // an hour late is no news any more
      urgency: 'high',      // now, also on a phone that is saving power
    },
    body: await encrypt(text, device),
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
  });
  await res.body?.cancel?.();
  return res.status;
}
