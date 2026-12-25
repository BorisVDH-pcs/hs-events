import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { subscribeToGameEvents } from '../lib/gameEvents.js';
import { watchGame } from '../lib/liveWatch.js';

/**
 * Keeps a screen about one game up to date, and says when it cannot.
 *
 * `refresh` is called after game events (once for a burst), on every
 * (re)connect, on coming back to the tab, every half minute or so, and every
 * 15 seconds while the channel is down -- see lib/liveWatch.js for why each. Returns 'connecting', 'live' or 'offline';
 * hand it to <LiveWarning> so an organiser can tell a quiet game from a dead
 * socket.
 *
 * The channel is the one shared per game (lib/gameEvents.js), so a console
 * and a tracking screen open on the same game share one socket subscription
 * rather than opening two with the same filter.
 *
 * `refresh` may be a new function on every render: the latest one is called,
 * and changing it does not resubscribe. Only a change of game does.
 */
export function useLiveGame(gameId, refresh, { recheckOnFocus = true } = {}) {
  const [live, setLive] = useState('connecting');
  const latest = useRef(refresh);
  useLayoutEffect(() => { latest.current = refresh; });

  useEffect(() => watchGame({
    gameId,
    subscribe: subscribeToGameEvents,
    refresh: () => latest.current?.(),
    onLive: setLive,
    recheckOnFocus,
  }), [gameId, recheckOnFocus]);

  return live;
}
