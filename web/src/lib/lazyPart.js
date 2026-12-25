/**
 * Parts of the site that are fetched when they are first needed.
 *
 * A deploy takes the previous version's files away, so a page that was open
 * before it cannot fetch a part it had not opened yet. That page needs the new
 * version, and nothing else will do: it is reloaded, once. A part that fails
 * for any other reason -- a dropped connection, mostly -- is tried again, and
 * then says what to do.
 */
import { newerVersion } from './version.js';

const RELOADED_KEY = 'hs-reloaded-for-version';

export async function loadPart(load, {
  newer = newerVersion,
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  reload = () => window.location.reload(),
  store = globalThis.sessionStorage,
  now = Date.now,
} = {}) {
  for (const pause of [0, 800, 2500]) {
    if (pause) await wait(pause);
    try { return await load(); } catch { /* once more, or the reasons below */ }
    if (await newer()) {
      let last = 0;
      try { last = Number(store.getItem(RELOADED_KEY)) || 0; } catch { /* no storage: reload once a try */ }
      // A reload that did not help is not tried again straight away.
      if (now() - last > 60000) {
        try { store.setItem(RELOADED_KEY, String(now())); } catch { /* as above */ }
        reload();
        return new Promise(() => {});   // the page is on its way out
      }
    }
  }
  throw new Error('Part of the site did not load. Check your connection and reload the page.');
}
