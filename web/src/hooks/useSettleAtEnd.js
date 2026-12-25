import { useEffect, useRef } from 'react';

/** How far the pages' requests are spread once the time is up. */
const SPREAD_MS = 3000;

/**
 * Asks the server to record the result when a game's timer runs out.
 *
 * The database looks every minute by itself (event_clock, 20261225130000), so an
 * event nobody has open still ends. An open page asks sooner, so the result is
 * there within seconds. The first to ask settles it and the rest are no-ops. Submissions are refused from the deadline
 * itself, so nothing depends on which page is first or how soon.
 *
 * Each page therefore waits a random moment of its own. All of them asking on
 * the same tick, and reloading right after, was the busiest instant of the
 * event. Most now never ask: the first page's result arrives through the feed,
 * the game stops being active and the wait below is cancelled.
 *
 * `now` and `setNow` are the screen's own clock. It is moved on at the
 * deadline, before the wait, so "Time's up" still shows at once.
 */
export default function useSettleAtEnd({ active, gameId, endsAt, now, setNow, settle, onRefresh }) {
  const settledFor = useRef(null);
  // Read through a ref: a caller's fresh function must not restart the wait.
  const calls = useRef({ settle, onRefresh });
  calls.current = { settle, onRefresh };
  const canSettle = Boolean(settle);

  useEffect(() => {
    if (!active || !endsAt || !canSettle || settledFor.current === gameId) return undefined;
    const wait = Date.parse(endsAt) - Date.now();
    if (wait > 0) {
      // setTimeout clamps anything past ~24.8 days; re-arm instead of firing early.
      const id = setTimeout(() => setNow(Date.now()), Math.min(wait + 500, 2 ** 31 - 1));
      return () => clearTimeout(id);
    }
    const id = setTimeout(() => {
      settledFor.current = gameId;
      Promise.resolve()
        .then(() => calls.current.settle())
        .catch(() => { settledFor.current = null; })
        .finally(() => calls.current.onRefresh?.());
    }, Math.random() * SPREAD_MS);
    return () => clearTimeout(id);
  }, [active, gameId, endsAt, now, setNow, canSettle]);
}
