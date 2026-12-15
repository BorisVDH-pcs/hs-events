/**
 * "This player just signed up for this event, or took themselves out" -- said
 * by the screen that did it, heard by whatever else on the page depends on who
 * is in.
 *
 * WHY. A sign-up writes no game_event, so Realtime never carries it, and the
 * buy-in line (BuyIn.jsx) only read itself again on a game switch or a return
 * to the tab. A player who signed up for an event that had not started yet was
 * still told "you pay it once you are in", with nothing to press, until they
 * happened to click away and back -- and read that as "you pay when it starts".
 * The two places that sign a player up (App's waiting room for the board
 * modes, ChallengeGame's sign-up card) now say so here, and the buy-in line
 * turns into the button that pays it straight away.
 *
 * A window event rather than a prop: the challenge's sign-up lives inside
 * ChallengeGame, a sibling of BuyIn rather than a parent, and the harnesses
 * draw the two side by side without App between them.
 */
const NAME = 'hs:entry-changed';

/** Say that the signed-in player's place in `gameId` has changed. */
export function announceEntry(gameId) {
  if (typeof window === 'undefined' || !gameId) return;
  window.dispatchEvent(new CustomEvent(NAME, { detail: { gameId } }));
}

/**
 * Call `fn` whenever the player's place in `gameId` changes. Answers the
 * unsubscribe, so it drops straight into a useEffect.
 */
export function onEntry(gameId, fn) {
  if (typeof window === 'undefined' || !gameId) return () => {};
  const heard = (e) => { if (e.detail?.gameId === gameId) fn(); };
  window.addEventListener(NAME, heard);
  return () => window.removeEventListener(NAME, heard);
}
