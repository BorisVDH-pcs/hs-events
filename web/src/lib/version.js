/**
 * Whether the site has a newer version than the one this page is running.
 *
 * An installed app is never "opened" again once it is open, so it went on
 * running whatever was live the day it was started. The build writes its name
 * into the page and into version.json (vite.config.js); when the two differ
 * there is something newer, and components/NewVersion.jsx says so. Nothing
 * reloads by itself: somebody may be half-way through a form.
 */

export const CHECK_EVERY_MS = 10 * 60 * 1000;
// Coming back to the page asks again, but not for every flick between apps.
export const CHECK_AGAIN_MS = 60 * 1000;

/** This page's own version; null while developing, where nothing is built. */
export const runningVersion = (doc = globalThis.document) =>
  doc?.querySelector?.('meta[name="hs-version"]')?.content || null;

/**
 * True when a newer version is out. False when it is not, and also whenever
 * that cannot be found out: no connection is no reason to send anyone to a
 * reload.
 */
export async function newerVersion({
  running = runningVersion(), base = import.meta.env?.BASE_URL ?? '/', get = globalThis.fetch,
} = {}) {
  if (!running) return false;
  try {
    const res = await get(`${base}version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return false;
    const { version } = await res.json();
    return typeof version === 'string' && version !== '' && version !== running;
  } catch {
    return false;
  }
}
