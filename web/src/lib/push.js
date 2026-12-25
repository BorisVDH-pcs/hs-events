/**
 * Notifications on this device (supabase/migrations/20261225140200).
 *
 * Off until the player switches them on, and per device. The browser hands out
 * an address for this device; the database keeps it with the player's account
 * and the `push` function sends to it.
 */
import { supabase } from './supabase.js';
import { fromB64 } from './b64.js';

const ON_KEY = 'hs-push-on';   // whose device this is, by profile id

const remember = (id) => {
  try { if (id) localStorage.setItem(ON_KEY, id); else localStorage.removeItem(ON_KEY); } catch { /* asked again */ }
};
const remembered = () => { try { return localStorage.getItem(ON_KEY); } catch { return null; } };

/**
 * What this device can do:
 *   'ready'    can be switched on
 *   'on'       is on, for this player
 *   'install'  an iPhone or iPad in the browser: only an app on the Home
 *              Screen may send notifications there
 *   'blocked'  switched off for this site in the browser's own settings
 *   'none'     this browser has no such thing
 */
export async function pushState(profileId, win = window) {
  const nav = win.navigator;
  const has = 'serviceWorker' in nav && 'PushManager' in win && 'Notification' in win;
  if (!has) {
    // iPads call themselves Macs; a Mac has no touch screen.
    const apple = /iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1);
    return apple ? 'install' : 'none';
  }
  if (win.Notification.permission === 'denied') return 'blocked';
  if (win.Notification.permission !== 'granted' || remembered() !== profileId) return 'ready';
  const reg = await nav.serviceWorker.getRegistration(import.meta.env.BASE_URL);
  return (await reg?.pushManager.getSubscription()) ? 'on' : 'ready';
}

async function publicKey() {
  const { data, error } = await supabase.functions.invoke('push/key', { method: 'POST', body: {} });
  if (error || !data?.key) throw new Error('Notifications could not be switched on. Try again later.');
  return data.key;
}

const sameKey = (sub, key) => {
  const have = sub.options?.applicationServerKey;
  if (!have) return true;   // the browser does not say; the server finds out
  const a = new Uint8Array(have);
  const b = fromB64(key);
  return a.length === b.length && a.every((x, i) => x === b[i]);
};

async function subscribe(key) {
  await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { updateViaCache: 'none' });
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // Signed up with a key that is no longer ours: that one never arrives.
  if (sub && !sameKey(sub, key)) { await sub.unsubscribe(); sub = null; }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64(key) });
  const { endpoint, keys } = sub.toJSON();
  const { error } = await supabase.rpc('push_subscribe', {
    p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth,
  });
  if (error) throw new Error(error.message);
}

/** Must be called straight from a press: a browser only asks then. */
export async function switchPushOn(profileId) {
  const answer = await Notification.requestPermission();
  if (answer !== 'granted') return answer === 'denied' ? 'blocked' : 'ready';
  await subscribe(await publicKey());
  remember(profileId);
  return 'on';
}

export async function switchPushOff() {
  remember(null);
  const reg = await navigator.serviceWorker?.getRegistration?.(import.meta.env.BASE_URL);
  const sub = await reg?.pushManager?.getSubscription();
  if (!sub) return;
  // The server first, while still signed in; then the device itself, which is
  // what counts if the first did not get through.
  await supabase.rpc('push_unsubscribe', { p_endpoint: sub.endpoint });
  await sub.unsubscribe();
}

/**
 * On opening the site: a device that is on tells the server its address again.
 * Browsers change it now and then without a word. Quiet if it fails.
 */
export async function refreshPush(profileId) {
  try {
    if (remembered() !== profileId || Notification.permission !== 'granted') return;
    await subscribe(await publicKey());
  } catch { /* the next visit */ }
}

export async function testPush() {
  const { error } = await supabase.rpc('push_test');
  if (error) throw new Error(error.message);
}
