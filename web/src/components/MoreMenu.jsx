import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * A button that opens a short list of actions: the three dots beside a row,
 * and the console's event switcher and account menu.
 *
 * On a wide screen the list hangs off the button. On a phone it comes up from
 * the bottom, in thumb's reach; admin.css decides which. Rare and destructive
 * actions live in here so that a row shows its name and not four buttons.
 *
 *   label     what the button is, for a screen reader
 *   title     heading over the list on a phone (falls back to `label`)
 *   items     [{ key, label, note, onSelect, danger, disabled, on }], falsy
 *             entries skipped, so a caller can write `cond && {...}`
 *   children  the button's face; three dots when there is none
 */
export default function MoreMenu({ label, title, items, children, className = 'more-button', disabled = false }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef(null);
  const shown = items.filter(Boolean);

  const close = useCallback(() => {
    setOpen(false);
    // Before an item runs, too: a confirm dialog remembers what had focus when
    // it opened and hands it back, and the menu is gone by then.
    buttonRef.current?.focus({ preventScroll: true });
  }, []);

  if (shown.length === 0) return null;
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={className}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        {children ?? <Dots />}
      </button>
      {open && (
        <MenuPanel title={title ?? label} label={label} items={shown} anchor={buttonRef} onClose={close} />
      )}
    </>
  );
}

function MenuPanel({ title, label, items, anchor, onClose }) {
  const panelRef = useRef(null);
  const [place, setPlace] = useState({});

  // Under the button, right edges together; above it when there is no room
  // below. A phone's stylesheet ignores these and pins the list to the bottom.
  useLayoutEffect(() => {
    const at = anchor.current.getBoundingClientRect();
    const box = panelRef.current.getBoundingClientRect();
    const below = at.bottom + 6 + box.height <= window.innerHeight - 8;
    const wanted = at.left + box.width <= window.innerWidth - 8 && at.width > 120
      ? at.left : at.right - box.width;
    setPlace({
      '--menu-top': `${below ? at.bottom + 6 : Math.max(8, at.top - 6 - box.height)}px`,
      '--menu-left': `${Math.max(8, wanted)}px`,
    });
    const first = panelRef.current.querySelector('[role^="menuitem"]:not(:disabled)');
    (first ?? panelRef.current).focus({ preventScroll: true });
  }, [anchor]);

  // In the capture phase and marked as handled, so that Escape closes this and
  // not also the sheet or the region underneath.
  useEffect(() => {
    const onKey = (e) => {
      const stops = [...(panelRef.current?.querySelectorAll('[role^="menuitem"]:not(:disabled)') ?? [])];
      const at = stops.indexOf(document.activeElement);
      const go = (i) => stops[(i + stops.length) % stops.length]?.focus();
      if (e.key === 'Escape' || e.key === 'Tab') onClose();
      else if (e.key === 'ArrowDown') go(at + 1);
      else if (e.key === 'ArrowUp') go(at < 0 ? -1 : at - 1);
      else if (e.key === 'Home') go(0);
      else if (e.key === 'End') go(-1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    // The list is placed once, so a turned phone or a resized window closes it.
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  return createPortal(
    <div className="menu-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={panelRef} className="menu-panel" role="menu" aria-label={label} tabIndex={-1} style={place}>
        <p className="menu-title" aria-hidden="true">{title}</p>
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            role={item.on === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={item.on}
            className={`menu-item${item.danger ? ' menu-danger' : ''}${item.on ? ' on' : ''}`}
            disabled={item.disabled}
            onClick={() => { onClose(); item.onSelect(); }}
          >
            <span className="menu-label">{item.label}</span>
            {item.note && <span className="menu-note">{item.note}</span>}
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}

function Dots() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" />
    </svg>
  );
}
