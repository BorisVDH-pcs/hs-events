import { useLayoutEffect, useRef } from 'react';

/** Where a tile is on screen now: in the sheet that is open over the board, else on the board. */
function spotOf(tileId, near) {
  const at = near && document.querySelector(near);
  if (at) return at;
  const inSheet = document.querySelector('.phone-sheet .slot-art');
  if (inSheet) return inSheet;
  const cells = document.querySelectorAll(`[data-tile="${CSS.escape(String(tileId))}"]`);
  return [...cells].find((el) => el.getClientRects().length) ?? null;
}

/**
 * Keeps an element on a tile, also while the page scrolls under it: its left,
 * top and size are the tile's, as --x, --y and --w. It is hidden when the tile is
 * not on screen. `near` is a selector for something to be on instead, if it is there.
 */
export function useSpot(tileId, near = null) {
  const box = useRef(null);
  useLayoutEffect(() => {
    let raf = 0;
    const go = () => {
      const r = spotOf(tileId, near)?.getBoundingClientRect();
      const on = r && r.bottom > 0 && r.top < window.innerHeight;
      box.current.style.visibility = on ? '' : 'hidden';
      if (on) {
        box.current.style.setProperty('--x', `${r.left + r.width / 2}px`);
        box.current.style.setProperty('--y', `${r.bottom}px`);
        box.current.style.setProperty('--w', `${r.width}px`);
      }
      raf = requestAnimationFrame(go);
    };
    go();
    return () => cancelAnimationFrame(raf);
  }, [tileId, near]);
  return box;
}
