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
//     hear events still moves. Never while it is live -- every change already
//     arrives then -- and never while the tab is hidden: nobody is reading it,
//     and coming back refreshes it anyway.
//
// CLOSED is not a fault. It arrives once per mount under StrictMode and on
// every teardown, so reading it as "offline" would raise the warning on an
// ordinary switch between games.

export const OFFLINE_POLL_MS = 15000;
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
}) {
  if (!gameId || !subscribe || !refresh) return () => {};

  let stopped = false;
  let live = null;
  let poll = null;
  let lastRecheck = -Infinity;

  const run = () => { if (!stopped) refresh(); };

  const setLive = (next) => {
    if (next === live) return;
    live = next;
    if (next === 'live') {
      if (poll) { timers.clearInterval(poll); poll = null; }
    } else if (!poll) {
      poll = timers.setInterval(() => { if (!doc?.hidden) run(); }, pollMs);
    }
    onLive(next);
  };

  setLive('connecting');

  const unsubscribe = subscribe(
    gameId,
    () => run(),
    (status) => {
      if (stopped) return;
      if (status === 'SUBSCRIBED') { setLive('live'); run(); }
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
    if (typeof unsubscribe === 'function') unsubscribe();
    if (poll) { timers.clearInterval(poll); poll = null; }
    if (recheckOnFocus) {
      win?.removeEventListener?.('focus', recheck);
      doc?.removeEventListener?.('visibilitychange', recheck);
    }
  };
}
