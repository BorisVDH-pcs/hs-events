// One board reload for a burst of events, instead of one reload per event.
//
// Every open page answers a game_events row by loading its whole board again.
// With fifty or sixty players watching, twenty drops landing within a few
// seconds used to be more than a thousand board loads. The gate keeps a page
// to one load per GAP_MS however many rows arrive, without ever dropping the
// last one: a row that arrives while a load is waiting or running is always
// followed by a load that starts after it.
//
// A slow answer stretches the gap: no page starts another load within SLOW
// times as long as the last one took. On a healthy server that changes
// nothing (an answer takes a tenth of a second). On one that cannot keep up,
// sixty pages asking every two seconds is what keeps it from catching up --
// rehearsed on a one-processor database, where every load ended up taking ten.
//
// The first load is spread over JITTER_MS, so sixty pages hearing the same
// row do not all ask in the same instant.

export const GAP_MS = 2000;
export const JITTER_MS = 800;
// A phone that slept can leave a request that never answers. After this long the
// gate stops waiting for it, so one lost reply cannot freeze the board.
export const STUCK_MS = 8000;
export const SLOW = 3;
export const MAX_GAP_MS = 12000;

/**
 * `load` is the reload; it may return a promise, and the next one is not
 * started until it has settled (or STUCK_MS has passed). The clock, timers and dice can be handed in,
 * for scripts/refresh-gate-selftest.mjs.
 */
export function createRefreshGate(load, {
  gap = GAP_MS,
  jitter = JITTER_MS,
  stuck = STUCK_MS,
  random = Math.random,
  now = Date.now,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
} = {}) {
  let timer = null;       // { id, at } of the load that is waiting
  let needed = -Infinity; // a load must start at or after this moment
  let last = -Infinity;   // when the last load started
  let wait = gap;         // from one start to the next; longer after a slow one
  let running = false;
  let closed = false;

  function arm() {
    if (closed || running || needed === -Infinity) return;
    const at = Math.max(needed + random() * jitter, last + wait, now());
    if (timer && timer.at <= at) return;
    if (timer) clearTimer(timer.id);
    timer = { at, id: setTimer(fire, at - now()) };
  }

  function fire() {
    const at = now();
    timer = null;
    last = at;
    // A shot asks for a load after its reveal. One that came sooner, for
    // another row, does not answer it: `needed` stays, and arms again below.
    if (needed <= at) needed = -Infinity;
    running = true;
    let over = false;
    const done = () => {
      if (over) return;
      over = true;
      clearTimer(giveUp);
      running = false;
      wait = Math.max(gap, Math.min(MAX_GAP_MS, (now() - at) * SLOW));
      arm();
    };
    const giveUp = setTimer(done, stuck);
    Promise.resolve().then(load).then(done, done);
  }

  return {
    /** Something changed: load, no sooner than `delay` ms from now. */
    request(delay = 0) {
      const from = now() + delay;
      // Two moments may be owed at once -- a claim now and a shot's reveal in
      // a few seconds. The timer takes the nearer one, `needed` the later.
      const soonest = Math.max(from + random() * jitter, last + wait);
      needed = Math.max(needed, from);
      if (closed || running || (timer && timer.at <= soonest)) return;
      if (timer) clearTimer(timer.id);
      timer = { at: soonest, id: setTimer(fire, soonest - now()) };
    },
    /** The page has moved on: nothing waiting may still land. */
    close() {
      closed = true;
      if (timer) clearTimer(timer.id);
      timer = null;
    },
  };
}
