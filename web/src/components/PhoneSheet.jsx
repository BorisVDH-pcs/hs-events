import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// The width at which .board-layout drops to one column (styles.css), and with
// it the point where a panel beside the board lands below it, off the screen.
const NARROW = '(max-width: 1100px)';

/**
 * What a pressed square opens, where the player can see it.
 *
 * On a wide screen this draws its children where they stand: the column beside
 * the board. On a narrow one that column is under the board, so pressing a
 * square looked as if it had done nothing; there the children come up from the
 * bottom of the screen instead, over the board they belong to.
 *
 * `open` false draws the children in place at any width, for a column that
 * holds something nobody pressed for, such as a hint.
 */
export default function PhoneSheet({ open, label, onClose, children }) {
  const narrow = useNarrow();
  if (!open || !narrow) return children;
  return <Sheet label={label} onClose={onClose}>{children}</Sheet>;
}

/** Whether the screen is one a sheet is used on, or fits another width asked for. */
export function useNarrow(width = NARROW) {
  const [narrow, setNarrow] = useState(() => window.matchMedia(width).matches);
  useEffect(() => {
    const query = window.matchMedia(width);
    const onChange = () => setNarrow(query.matches);
    onChange();
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, [width]);
  return narrow;
}

/** The sheet itself, for a caller that wants one at any width. */
export function Sheet({ label, onClose, className = '', children }) {
  const panelRef = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // The page behind is out of reach while the sheet is up, for a finger, the
  // Tab key and a screen reader alike. The sheet, the confirm dialog and a
  // tile's info box are all drawn outside #root, so they stay in reach.
  useEffect(() => {
    const opener = document.activeElement;
    const root = document.getElementById('root');
    const { overflow } = document.body.style;
    if (root) root.inert = true;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus({ preventScroll: true });
    return () => {
      if (root) root.inert = false;
      document.body.style.overflow = overflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    function onKey(e) {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Whatever is open on top of the sheet closes first.
      if (document.querySelector('.confirm-backdrop, .tile-info-panel, .menu-backdrop')) return;
      e.preventDefault();
      closeRef.current?.();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return createPortal(
    <div
      className="phone-sheet-backdrop"
      onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div
        ref={panelRef} className={`phone-sheet ${className}`.trim()} role="dialog" aria-modal="true"
        aria-label={label} tabIndex={-1}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
