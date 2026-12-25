// Keeping one game's screen up to date, and knowing when it is not.
//
// The organiser's tracking screens used to open a Realtime channel and nothing
// else. When that channel dropped -- a laptop lid closed over it, event wifi,
// a socket the server cycled -- the standings stopped moving and nothing on
// screen said so: an organiser read the scores of whenever the drop happened
// as the scores of now. The player's board (hooks/useGame.js) has handled this
// for a long time; this is the same handling, without React, so every screen
// can share it and scripts/live-watch-selftest.mjs can test it in Node.
//
// It calls `refresh` whenever what is on screen may be out of date:
//
//   - a game_events row arrives -- every capture, roll, score and revoke
//     writes one;
//   - the channel (re)connects: a reconnect means the gap is over, not that
//     nothing happened during it, and anything that fired while it was down
//     was missed for good. That covers the first connect too, at the cost of
//     one extra load;
//   - the tab comes back into view, which catches the two ways a screen goes
//     stale without the socket ever reporting an error: a laptop that slept
//     and a phone that was locked. Throttled, because returning to a tab fires
//     `focus` and `visibilitychange` together and only one of each pair
//     covers each case;
//   - every `pollMs` while the channel is not live, so a screen that cannot
//     hear events still moves. Never while the tab is hidden: nobody is
//     reading it, and coming back refreshes it anyway.
//
// A slower poll runs while the channel IS live, too (LIVE_POLL_MS). Realtime
// has a cap on messages a second, averaged over about a minute, and above it
// it drops the rows without telling anybody: the socket stays up, the status
// stays SUBSCRIBED, and every screen stands still while looking live. Sixty
// open pages reach the smallest cap at about a hundred public rows a minute
// (rehearsed 2026-12-24). Nothing but asking again can notice that.
//
// Rows and reconnects go through the gate the player's board uses
// (lib/refreshGate.js): one completion is two rows, and forty completions
// landing together made one open console ask the server 880 things.
//
// CLOSED is not a fault. It arrives once per mount under StrictMode and on
// every teardown, so reading it as "offline" would raise the warning on an
// ordinary switch between games.

import { createRefreshGate } from './refreshGate.js';

export const OFFLINE_POLL_MS = 15000;
// Up to a third longer, at random for each page, so sixty pages that
// reconnected in the same second do not go on asking in the same second.
export const LIVE_POLL_MS = 30000;
export const livePollMs = (random = Math.random) => Math.round(LIVE_POLL_MS * (1 + random() / 3));
export const RECHECK_THROTTLE_MS = 1500;

/**
 * Watch one game. Returns a function that stops watching.
 *
 *   gameId     the game to watch; nothing happens without one.
 *   subscribe  subscribeToGameEvents from lib/gameEvents.js, or a stand-in:
 *              (gameId, onEvent, onStatus) => unsubscribe.
 *   refresh    called with no arguments whenever the screen should re-read.
 *   onLive     called with 'connecting', 'live' or 'offline' when that changes.
 *   recheckOnFocus  false where the caller already re-reads on focus itself.
 *
 * `win`, `doc`, `timers` and `now` are the browser's own unless a test hands
 * in fakes.
 */
export function watchGame({
  gameId,
  subscribe,
  refresh,
  onLive = () => {},
  pollMs = OFFLINE_POLL_MS,
  recheckOnFocus = true,
  win = globalThis.window,
  doc = globalThis.document,
  timers = globalThis,
  now = Date.now,
  random = Math.random,
}) {
  if (!gameId || !subscribe || !refresh) return () => {};

  let stopped = false;
  let live = null;
  let poll = null;
  let pollEvery = null;
  let lastRecheck = -Infinity;

  const gate = createRefreshGate(refresh, {
    random,
    now,
    setTimer: (fn, ms) => timers.setTimeout(fn, ms),
    clearTimer: (id) => timers.clearTimeout(id),
  });
  const run = () => { if (!stopped) refresh(); };

  const setLive = (next) => {
    if (next === live) return;
    live = next;
    const every = next === 'live' ? livePollMs(random) : pollMs;
    if (every !== pollEvery) {
      if (poll) timers.clearInterval(poll);
      pollEvery = every;
      poll = timers.setInterval(() => { if (!doc?.hidden) run(); }, every);
    }
    onLive(next);
  };

  setLive('connecting');

  const unsubscribe = subscribe(
    gameId,
    () => gate.request(),
    (status) => {
      if (stopped) return;
      if (status === 'SUBSCRIBED') { setLive('live'); gate.request(); }
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setLive('offline');
    },
  );

  const recheck = () => {
    if (stopped || doc?.hidden) return;
    const t = now();
    if (t - lastRecheck < RECHECK_THROTTLE_MS) return;
    lastRecheck = t;
    run();
  };
  if (recheckOnFocus) {
    win?.addEventListener?.('focus', recheck);
    doc?.addEventListener?.('visibilitychange', recheck);
  }

  return () => {
    stopped = true;
    gate.close();
    if (typeof unsubscribe === 'function') unsubscribe();
    if (poll) { timers.clearInterval(poll); poll = null; }
    if (recheckOnFocus) {
      win?.removeEventListener?.('focus', recheck);
      doc?.removeEventListener?.('visibilitychange', recheck);
    }
  };
}
