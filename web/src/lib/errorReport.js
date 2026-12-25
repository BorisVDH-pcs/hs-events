/**
 * What of an error is worth telling the organisers, and what of it is safe to
 * (lib/reportError.js sends it).
 */

// Not faults of the site: a browser extension's own errors, a layout notice
// browsers raise by themselves, and a connection that dropped -- every screen
// already says so when that matters.
const NOT_OURS = [
  /ResizeObserver loop/i,
  /^Script error\.?$/i,
  /(chrome|moz|safari(-web)?)-extension:/i,
  /failed to fetch|load failed|networkerror|network request failed|fetch is aborted|aborterror/i,
];

/** The text without anything private an address in it could carry. */
export const clean = (text) => String(text ?? '')
  .replace(/(https?:\/\/[^\s?#)]+)[?#][^\s)]*/g, '$1')
  .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, '[token]')
  .replace(/\bhse_\w+/g, '[token]')
  .replace(/[^\s@/]+@[^\s@/]+\.[a-z]{2,}/gi, '[address]');

/** What to send, or null for one that is not worth telling. */
export function errorReport(error, place) {
  const message = clean(error?.message ?? error).trim();
  const detail = clean(error?.stack ?? '');
  if (!message || NOT_OURS.some((r) => r.test(message) || r.test(detail))) return null;
  return { message: message.slice(0, 300), place, detail: detail.slice(0, 1500) || null };
}
