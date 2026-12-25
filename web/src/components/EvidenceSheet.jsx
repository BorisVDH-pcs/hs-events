import { useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

/**
 * One screenshot, large, with what it was filed as beside it, and the next one
 * a press away.
 *
 * Checking an event used to be: a thumbnail, the picture in a new tab, back,
 * tick, open the next group. Buy-ins and challenge entries already had a sheet
 * that walks through the list; this is the same one for evidence, down to its
 * keys: arrows for the neighbours, Escape to close.
 *
 *   filed, tags, meta   what the list says about it, already drawn
 *   checked             whether a host has looked, or null when the database
 *                       cannot say; `checkedBy` is who
 *   onCheckNext         mark it and go on to the next one nobody has checked;
 *                       `last` when there is none and the sheet closes
 *   href                undefined while it is fetched, null when there is none
 *   nextHref            fetched ahead, so that "next" shows it at once
 *   onRevoke            null for a pet trade, which is not taken back here
 */
export default function EvidenceSheet({
  title, sub, href, alt, filed, tags, meta, checked, checkedBy, busy, error,
  position, onPrev, onNext, nextHref, last, onCheck, onCheckNext, onRevoke, onClose,
}) {
  const panelRef = useRef(null);
  const close = useCallback(() => { if (!busy) onClose(); }, [busy, onClose]);

  useEffect(() => {
    // Not while a revoke is asking its question: those keys are the dialog's.
    if (busy) return undefined;
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      if (e.key === 'ArrowLeft' && onPrev) { e.preventDefault(); onPrev(); }
      if (e.key === 'ArrowRight' && onNext) { e.preventDefault(); onNext(); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, close, onPrev, onNext]);

  useEffect(() => { if (nextHref) new Image().src = nextHref; }, [nextHref]);

  // Into the sheet, and back to what opened it afterwards.
  const openerRef = useRef(undefined);
  if (openerRef.current === undefined) openerRef.current = document.activeElement;
  useEffect(() => {
    panelRef.current?.focus();
    return () => {
      const opener = openerRef.current;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  return createPortal(
    <div className="confirm-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div
        ref={panelRef}
        tabIndex={-1}
        className="confirm review-sheet evidence-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="evidence-sheet-title"
      >
        <header className="review-sheet-head">
          <div className="review-sheet-who">
            <h3 id="evidence-sheet-title">{title}</h3>
            <span className="review-sub">{sub}</span>
          </div>
          <div className="review-nav">
            <span className="review-pos">{position}</span>
            <button className="ghost review-nav-btn" disabled={!onPrev || busy} onClick={onPrev} aria-label="Previous screenshot">‹</button>
            <button className="ghost review-nav-btn" disabled={!onNext || busy} onClick={onNext} aria-label="Next screenshot">›</button>
            <button className="ghost review-nav-btn" onClick={close} aria-label="Close">✕</button>
          </div>
        </header>

        <div className="evidence-sheet-body">
          {href ? (
            <a className="review-shot-frame" href={href} target="_blank" rel="noreferrer" title="Open full size">
              {/* Keyed: the last picture must not stand under the next one's name. */}
              <img key={href} src={href} alt={alt} />
              <span className="review-shot-open">Open full size ↗</span>
            </a>
          ) : (
            <span className="review-shot-frame empty">
              {href === null ? 'This picture could not be opened.' : 'Loading…'}
            </span>
          )}
          <div className="evidence-sheet-facts">
            {filed && <strong className="evidence-sheet-filed">{filed}</strong>}
            {tags}
            {meta}
          </div>
        </div>

        <footer className="review-actions">
          <span className="review-actions-note" role="status">
            {error ? <span className="error">{error}</span>
              : checked ? `✓ Checked by ${checkedBy ?? 'a former host'}` : null}
          </span>
          {onRevoke && (
            <button className="ghost danger" disabled={busy} onClick={onRevoke}>Revoke…</button>
          )}
          {checked === true && (
            <button className="ghost" disabled={busy} onClick={() => onCheck(false)}>Not checked</button>
          )}
          {checked === false && (
            <button disabled={busy} onClick={onCheckNext}>{last ? 'Checked' : <>Checked &amp; next ›</>}</button>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  );
}
