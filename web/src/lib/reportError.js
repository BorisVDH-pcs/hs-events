/**
 * Tells the organisers about an error a player ran into (Clan > Health).
 *
 * Until now only the player saw it, and what reached anybody else was "the
 * site is down". What is sent: the message, which screen, the top of the
 * stack, the site's version and the browser. No addresses with anything after
 * the path, and nothing that was typed.
 */
import { errorReport } from './errorReport.js';
import { supabase } from './supabase.js';
import { runningVersion } from './version.js';

// The same error over and over is one report, and a page that has gone
// properly wrong stops telling after a few.
const PER_PAGE = 8;
const seen = new Set();

export function reportError(error, place) {
  const report = errorReport(error, place);
  if (!report || !supabase) return;
  const key = `${place} ${report.message}`;
  if (seen.has(key) || seen.size >= PER_PAGE) return;
  seen.add(key);
  // Best effort, and never an error of its own.
  Promise.resolve(supabase.rpc('report_error', {
    p_message: report.message, p_place: report.place, p_detail: report.detail,
    p_version: runningVersion(), p_browser: globalThis.navigator?.userAgent?.slice(0, 200) ?? null,
  })).catch(() => {});
}

/** Errors no component catches: event handlers, and promises nobody waited for. */
export function watchErrors(win = window) {
  win.addEventListener('error', (e) => { if (e.error) reportError(e.error, 'page'); });
  win.addEventListener('unhandledrejection', (e) => reportError(e.reason, 'page'));
}
