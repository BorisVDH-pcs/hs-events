import { useEffect, useMemo, useState } from 'react';
import { useGameServer } from '../lib/gameServer.js';

/**
 * The full event history for a game, separate from useGame's `events` (which
 * is capped at 50 rows for the activity feed). Stats need every row, so this
 * fetches once and then only ever appends — a Realtime insert adds the one
 * new row to local state rather than re-querying and re-deriving everything,
 * which is what keeps this cheap on a long game with a busy feed.
 */
export function useGameStats(gameId) {
  const { gameHistory, watchGame } = useGameServer();
  const [events, setEvents] = useState([]);
  const [profiles, setProfiles] = useState({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!gameId) return undefined;
    let cancelled = false;
    setLoading(true);

    gameHistory(gameId).then((all) => {
      if (cancelled) return;
      setEvents(all.events);
      setProfiles(all.profiles);
      setLoading(false);
    });

    return () => { cancelled = true; };
  }, [gameId, gameHistory]);

  useEffect(() => {
    if (!gameId) return undefined;
    // Shares one channel with useGame and App -- see lib/gameEvents.js. The
    // guard against a duplicate id stays: the initial fetch above and a row
    // arriving here can overlap.
    return watchGame(gameId, (row) => setEvents((prev) => (
      prev.some((e) => e.id === row.id) ? prev : [...prev, row]
    )));
  }, [gameId, watchGame]);

  // Stable across renders that don't touch `events`/`profiles`, which is the
  // point — a stats card recomputing on every unrelated tick is exactly what
  // the README flagged as the trap to avoid.
  return useMemo(() => ({ events, profiles, loading }), [events, profiles, loading]);
}
