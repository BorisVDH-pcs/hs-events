import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { WOM_METRICS, metricIcon, metricInitials, metricLabel, setupMetrics } from '../../lib/challenge.js';
import CardHead from '../CardHead.jsx';
import TileIcon from '../TileIcon.jsx';
import MetricPicker from './MetricPicker.jsx';

/**
 * What the event counts on Wise Old Man, and the button that changes it.
 *
 * 2026-12-07: what an event counted was picked at creation and fixed from then
 * on, so a Raid of the Week on Theatre of Blood could not take its Hard Mode
 * in once the week had begun. Now it is a list, and this card changes it
 * before the start or while the event runs; once it has finished the ladder is
 * the result and the button goes.
 *
 * CHANGING IT RECOUNTS FROM THE START, and the sheet says so before Save
 * rather than after: Wise Old Man keeps everybody's numbers from the moment the
 * event began, so a raid added on Thursday counts every one done since Monday.
 * That is the fair reading -- everyone over the same window -- but it moves the
 * ladder, and an organiser should know it will before they press the button.
 */
export default function ChallengeCounts({ setup, status, busy = false, onSave }) {
  const [open, setOpen] = useState(false);
  const metrics = setupMetrics(setup);
  if (metrics.length === 0) return null;

  const finished = status === 'finished';
  const running = status === 'active';

  return (
    <section className="card counts-card">
      <div className="counts-head">
        <CardHead
          title="What is counted"
          lead={metrics.length > 1
            ? 'Added together: each player’s figure is the sum of these.'
            : 'One thing. Add more and they are added together.'}
          more={'Change it before the start or while the event runs. Wise Old Man keeps everybody’s '
            + 'numbers from the moment the event began, so whatever you add counts from then, not '
            + 'from when you added it — everyone is measured over the same window. One group at a '
            + 'time: raids with raids, bosses with bosses.'}
        />
        {!finished && (
          <button className="ghost" disabled={busy} onClick={() => setOpen(true)}>
            Change
          </button>
        )}
      </div>

      <ul className="counts-list">
        {metrics.map((v) => <CountChip key={v} value={v} />)}
      </ul>

      {finished && (
        <p className="muted counts-foot">The event has finished, so what it counted is settled.</p>
      )}

      {open && (
        <CountsSheet
          initial={metrics}
          running={running}
          busy={busy}
          onClose={() => setOpen(false)}
          onSave={async (list) => {
            const ok = await onSave(list);
            if (ok !== false) setOpen(false);
          }}
        />
      )}
    </section>
  );
}

function CountChip({ value }) {
  const m = WOM_METRICS.find((x) => x.value === value);
  const slug = metricIcon(value);
  const name = m?.name ?? value.replace(/_/g, ' ');
  return (
    <li className="counts-chip">
      <span className="counts-chip-art">
        {slug
          ? <TileIcon slug={slug} fallback={null} />
          : <span aria-hidden="true">{metricInitials(name)}</span>}
      </span>
      {name}
    </li>
  );
}

function CountsSheet({ initial, running, busy, onClose, onSave }) {
  const [draft, setDraft] = useState(initial);
  const panelRef = useRef(null);
  const close = useCallback(() => { if (!busy) onClose(); }, [busy, onClose]);
  const same = draft.length === initial.length && draft.every((v, i) => v === initial[i]);

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); close(); } }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  useEffect(() => { panelRef.current?.querySelector('.metric-search')?.focus(); }, []);

  // Same as the other dialogs: hand focus back to the button that opened this.
  const openerRef = useRef(undefined);
  if (openerRef.current === undefined) openerRef.current = document.activeElement;
  useEffect(() => () => {
    const opener = openerRef.current;
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
  }, []);

  const added = draft.filter((v) => !initial.includes(v));

  return createPortal(
    <div
      className="confirm-backdrop"
      onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
    >
      <div
        ref={panelRef}
        className="confirm counts-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="counts-title"
      >
        <h3 id="counts-title">What this event counts</h3>
        <p className="confirm-message">
          Pick one, or several to add together — Theatre of Blood and its Hard Mode,
          say, or every raid.
        </p>

        <MetricPicker multiple value={draft} disabled={busy} onChange={setDraft} />

        {running && !same && (
          <p className="counts-warn" role="note">
            <strong>Everyone is recounted from the start of the event.</strong>{' '}
            {added.length === 1 && `${metricLabel(added[0])} counts every kill since it began, not only from now. `}
            {added.length > 1 && `The ${added.length} you added count every kill since it began, not only from now. `}
            The ranking moves within a minute.
          </p>
        )}

        <div className="confirm-actions">
          <button className="ghost" disabled={busy} onClick={close}>Cancel</button>
          <button disabled={busy || same || draft.length === 0} onClick={() => onSave(draft)}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
