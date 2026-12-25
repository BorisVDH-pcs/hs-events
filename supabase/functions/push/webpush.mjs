// One notification to one device, as the Web Push standards ask for it: the
// text encrypted so that only that device can read it (RFC 8291, aes128gcm of
// RFC 8188), and a signed note saying who sends it (VAPID, RFC 8292).
//
// Only WebCrypto, which Deno and Node both have, so there is no package to
// keep up to date and the tests (runelite-plugin/server/test/push.test.mjs)
// run it as it is, against the example worked out in RFC 8291 itself.

const te = new TextEncoder();
const { subtle } = globalThis.crypto;

export const toB64 = (bytes) => {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const fromB64 = (s) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

async function hkdf(salt, secret, info, length) {
  const key = await subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

const ECDH = { name: 'ECDH', namedCurve: 'P-256' };
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' };

/** The site's own key pair: the public half goes to browsers, the JWK stays here. */
export async function makeKeys() {
  const pair = await subtle.generateKey(ECDSA, true, ['sign', 'verify']);
  return {
    publicKey: toB64(await subtle.exportKey('raw', pair.publicKey)),
    privateKey: JSON.stringify(await subtle.exportKey('jwk', pair.privateKey)),
  };
}

/**
 * The text, encrypted for one device. `own` and `salt` are fresh for every
 * message; only a test ever hands them in.
 */
export async function encrypt(text, { p256dh, auth }, { own, salt } = {}) {
  const pair = own ?? await subtle.generateKey(ECDH, true, ['deriveBits']);
  const seed = salt ?? crypto.getRandomValues(new Uint8Array(16));
  const theirRaw = fromB64(p256dh);
  const ownRaw = new Uint8Array(await subtle.exportKey('raw', pair.publicKey));
  const theirs = await subtle.importKey('raw', theirRaw, ECDH, false, []);
  const shared = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: theirs }, pair.privateKey, 256));

  const ikm = await hkdf(fromB64(auth), shared, join(te.encode('WebPush: info\0'), theirRaw, ownRaw), 32);
  const cek = await hkdf(seed, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(seed, ikm, te.encode('Content-Encoding: nonce\0'), 12);

  const key = await subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  // 2 marks the last record, and there is only one.
  const sealed = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key,
    join(te.encode(text), new Uint8Array([2]))));
  return join(seed, new Uint8Array([0, 0, 16, 0]), new Uint8Array([ownRaw.length]), ownRaw, sealed);
}

/** The Authorization header for one push service. */
export async function vapid(endpoint, { publicKey, privateKey }, subject, now = Date.now()) {
  const part = (o) => toB64(te.encode(JSON.stringify(o)));
  const head = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({
    aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject,
  })}`;
  const key = await subtle.importKey('jwk', JSON.parse(privateKey), ECDSA, false, ['sign']);
  const sig = await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(head));
  return `vapid t=${head}.${toB64(sig)}, k=${publicKey}`;
}
