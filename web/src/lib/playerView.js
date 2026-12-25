import { createContext, useContext } from 'react';

/**
 * What a game's own screen may ask of the page around it.
 *
 * On a phone a game is three pages -- Board, Standings, Activity (App.jsx,
 * `view`) -- so something pressed in the standings that shows itself on the
 * board has to bring the board up first. On a wide screen all three are on
 * the page at once and showBoard changes nothing anybody can see.
 *
 * The defaults are for a game drawn without App, as the harnesses do.
 */
export const PlayerViewContext = createContext({ showBoard: () => {}, openGuide: null });
export const usePlayerView = () => useContext(PlayerViewContext);

/** Which page holds what the guide wants to point at. */
export function viewForTarget(targetId) {
  if (targetId === 'event-feed-section') return 'activity';
  if (/standings|ladder|stats-panel/.test(targetId)) return 'standings';
  return 'board';
}
