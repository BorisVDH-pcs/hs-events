// Practice games: a whole made-up event that lives in this page and nowhere
// else. The organiser opens one from the console to try a game's screens; it
// is gone when they leave.
//
// Nothing about it reaches the server, for two separate reasons:
//
//   1. The screens take what they need from lib/gameServer.js, and a practice
//      game hands them its own answers instead of the real calls.
//   2. Every id in one starts with PRACTICE. lib/supabase.js and
//      lib/evidence.js refuse to send such an id, so a call somebody forgot
//      under 1 fails here, on this page, instead of leaving it.

export const PRACTICE = 'practice::';

export const isPracticeId = (id) => typeof id === 'string' && id.startsWith(PRACTICE);

const refusal = () => new Error('This is a practice game, so nothing was sent.');

/** Throws when any of `ids` belongs to a practice game. */
export function refusePractice(...ids) {
  if (ids.some(isPracticeId)) throw refusal();
}

/** The same for a request about to leave: its address and, when it is text, its body. */
export function refusePracticeRequest(url, body) {
  if (/practice(::|%3A%3A)/i.test(url) || (typeof body === 'string' && body.includes(PRACTICE))) throw refusal();
}

/** The games that have one. */
export const PRACTICE_MODES = ['regions', 'bingo', 'battleships', 'snakes'];

/**
 * The ones on an organiser's Events page: every moderator gets them, whichever
 * games they run, but Region Bingo only shows to its own moderators and admins.
 */
export const practiceModesFor = ({ isAdmin, modes }) =>
  PRACTICE_MODES.filter((m) => m !== 'regions' || isAdmin || modes.includes(m));
