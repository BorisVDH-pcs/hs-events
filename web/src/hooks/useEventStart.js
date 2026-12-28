import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { START_WITHIN_MS, markStartSeen, startIsNews, startSeen } from '../lib/eventStart.js';

/** The board coming into view after it (start.css, .just-started). */
const LANDING_MS = 3000;

/**
 * Whether the opening of this event is on: { show, countdown, landing, done }.
 *
 * It plays once per device: the moment the organiser starts the event for a page
 * that is waiting for it (`countdown`), or on opening the event later that day.
 *
 *   enabled   the player's own game is on screen, not one they look in on
 */
export default function useEventStart({ game, enabled, within = START_WITHIN_MS }) {
  const key = game ? `${game.id}:${game.started_at}:${game.status}` : null;
  // Decided once per start, while drawing: a frame of the board first, or the
  // guide opening under it, would spoil it.
  const news = useMemo(
    () => Boolean(game) && startIsNews(game, Date.now(), within) && !startSeen(game),
    [key], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [over, setOver] = useState(null);
  const show = enabled && news && over !== key;

  const waited = useRef(null);
  const countdown = waited.current === game?.id;
  useEffect(() => {
    if (!enabled || !game) return;
    if (game.status === 'setup' || game.status === 'placement') waited.current = game.id;
  }, [enabled, game]);

  useEffect(() => { if (show) markStartSeen(game); }, [show]); // eslint-disable-line react-hooks/exhaustive-deps

  const [landing, setLanding] = useState(false);
  const done = useCallback(() => { setOver(key); setLanding(true); }, [key]);
  useEffect(() => {
    if (!landing) return undefined;
    const id = setTimeout(() => setLanding(false), LANDING_MS);
    return () => clearTimeout(id);
  }, [landing]);

  return { show, countdown, landing, done };
}
