/**
 * Putting a board together from what board_if_new answers: only the parts that
 * changed since the last answer this page has.
 *
 * A "copy" is a board and the fingerprints that belong to it, and is never
 * changed in place. A request remembers the copy it was sent with, and its
 * answer is laid over that one, not over whatever arrived in the meantime. So
 * two answers that come back in the wrong order cannot make a mix of both.
 */

export const NO_COPY = Object.freeze({ have: {}, board: {} });

/**
 * The next copy: `base` with the answer laid over it. Exactly `base` when
 * nothing changed, so a caller can tell and leave the screen alone.
 */
export function applyBoard(base, answer) {
  const have = answer?.have ?? {};
  if (Object.keys(have).length === 0) return base;
  const board = { ...base.board, ...answer.parts };
  if (answer.tiles) {
    const old = base.board.tiles ?? [];
    board.tiles = answer.tiles.map((t, i) => {
      if (t) return t;
      // "The one you have", and this page has none: never draw a hole.
      if (!old[i]) throw new Error('The board came back incomplete. Reload the page.');
      return old[i];
    });
  }
  return { have: { ...base.have, ...have }, board };
}
