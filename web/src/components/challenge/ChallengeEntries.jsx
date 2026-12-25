import CardHead from '../CardHead.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  figureLabel, figureToStored, metricLabel, setupMetrics, storedToInput, womLabel,
} from '../../lib/challenge.js';
import { signedUrls } from '../../lib/evidence.js';

/**
 * The organiser's review list.
 *
 * The number each entrant gave, the shots behind it, and the two things only
 * an organiser can do: correct the number, and say it has been checked. The
 * site cannot read a screenshot — that was settled when the mode was designed
 * — so this screen is the whole of how a declared figure becomes trustworthy.
 *
 * A QUEUE, NOT A WALL OF CARDS. Every entrant used to be a full card -- both
 * figures, two thumbnails, a gold Mark checked -- including the ones with
 * nothing in them yet, so a weekly event was a long scroll of identical gold
 * buttons and the work left was not visible from any of it. Now each entrant
 * is one line that says where it stands:
 *
 *   READY TO CHECK    a number and both shots: something to hold up
 *   WAITING ON PLAYER something is missing, and the line says which piece
 *   CHECKED           done, and quiet
 *
 * and the list opens on what is ready. Pressing a line opens the review sheet:
 * both screenshots large and side by side, the numbers beside them, and
 * "Mark checked & next", which moves straight on to the next one. Correcting
 * the number and setting the team live in the sheet too.
 *
 * Correcting a figure records who corrected it and shows it on every screen
 * afterwards, here and on the player's own. A number quietly changed behind
 * someone's back is worse than a wrong one.
 */
export default function ChallengeEntries({
  entries = [], setup, teams = [], busy = false,
  onSetFigure, onVerify, onSetTeam,
}) {
  const hasWom = Boolean(setup?.wom_metric);
  const hasDeclared = Boolean(setup?.declared_label);
  const solo = setup?.solo !== false;

  /*
   * One signing pass for the whole list, not one per row.
   *
   * The bucket is private, so a stored shot has no address until it is signed,
   * and signing is a round trip -- forty entrants each asking for their own
   * would be forty. Rows made while pasting a link was the only way in carry a
   * plain `url` instead and need none of this.
   */
  const [urls, setUrls] = useState({});
  const paths = entries
    .flatMap((e) => e.evidence ?? [])
    .map((s) => s.storage_path).filter(Boolean).join('|');
  useEffect(() => {
    if (!paths) { setUrls({}); return undefined; }
    let live = true;
    signedUrls(paths.split('|'))
      .then((map) => { if (live) setUrls(map); })
      // One picture that will not sign must not take the review list with it:
      // the sheet says so where the picture would have been.
      .catch(() => { if (live) setUrls({}); });
    return () => { live = false; };
  }, [paths]);

  const states = useMemo(
    () => Object.fromEntries(entries.map((e) => [e.entry_id, entryState(e, hasDeclared)])),
    [entries, hasDeclared],
  );
  const count = (key) => entries.filter((e) => states[e.entry_id].key === key).length;
  const ready = count('ready');
  const waiting = count('waiting');
  const checked = count('checked');
  const noTeam = entries.filter((e) => !e.team_id).length;

  /*
   * Which entrants are shown. A filter and not a sort: re-ordering the list
   * under somebody mid-check moves the line they were reading.
   *
   * Until an organiser picks a tab it follows the work: "Ready to check" while
   * there is any, everyone once there is not. Only offered where there is
   * something to check -- on a hiscores-only event every line is the same kind.
   */
  const [picked, setPicked] = useState(null);
  const show = !hasDeclared ? 'all' : (picked ?? (ready > 0 ? 'ready' : 'all'));
  const shown = useMemo(
    () => (show === 'all' ? entries : entries.filter((e) => states[e.entry_id].key === show)),
    [entries, states, show],
  );

  // The entry open in the review sheet, by id, so a reload of the list after
  // an action keeps the sheet on the same person.
  const [openId, setOpenId] = useState(null);
  const open = entries.find((e) => e.entry_id === openId) ?? null;
  // Prev/next walk the list as it is shown -- unless the open entry has just
  // left it (checked, under "Ready to check"), when they walk everyone.
  const navList = shown.some((e) => e.entry_id === openId) ? shown : entries;
  const at = navList.findIndex((e) => e.entry_id === openId);
  const step = (by) => {
    const next = navList[at + by];
    if (next) setOpenId(next.entry_id);
  };

  return (
    <section className="card challenge-entries">
      <CardHead
        title="Entries"
        lead={[
          `${entries.length} ${entries.length === 1 ? 'entrant' : 'entrants'}`,
          hasDeclared && `${checked} checked`,
          !solo && noTeam > 0 && `${noTeam} with no team`,
        ].filter(Boolean).join(', ')}
      />

      {entries.length === 0 ? (
        <p className="muted">Nobody has signed up yet.</p>
      ) : (
        <>
          {hasDeclared && (
            <div className="review-tabs" role="tablist" aria-label="Which entrants to show">
              {[
                ['ready', 'Ready to check', ready],
                ['waiting', 'Waiting on player', waiting],
                ['checked', 'Checked', checked],
                ['all', 'All', entries.length],
              ].map(([key, label, n]) => (
                <button
                  key={key}
                  role="tab"
                  aria-selected={show === key}
                  className={`review-tab st-${key}${show === key ? ' on' : ''}`}
                  onClick={() => setPicked(key)}
                >
                  {label} <span className="review-tab-n">{n}</span>
                </button>
              ))}
            </div>
          )}

          {shown.length === 0 ? (
            <p className="muted review-empty">
              {show === 'ready'
                ? 'Nothing waiting to be checked. Everything sent in so far has been looked at.'
                : show === 'waiting' ? 'Nobody is missing anything.' : 'None checked yet.'}
            </p>
          ) : (
            <ul className="review-list">
              {shown.map((e) => (
                <EntryRow
                  key={e.entry_id}
                  entry={e}
                  state={states[e.entry_id]}
                  setup={setup}
                  hasWom={hasWom}
                  hasDeclared={hasDeclared}
                  solo={solo}
                  teams={teams}
                  onOpen={() => setOpenId(e.entry_id)}
                />
              ))}
            </ul>
          )}
        </>
      )}

      {open && (
        <ReviewSheet
          entry={open}
          state={states[open.entry_id]}
          setup={setup}
          teams={teams}
          busy={busy}
          hasWom={hasWom}
          hasDeclared={hasDeclared}
          solo={solo}
          urls={urls}
          position={at >= 0 ? `${at + 1} of ${navList.length}` : null}
          hasPrev={at > 0}
          hasNext={at >= 0 && at < navList.length - 1}
          onPrev={() => step(-1)}
          onNext={() => step(1)}
          onClose={() => setOpenId(null)}
          onSetFigure={onSetFigure}
          onSetTeam={onSetTeam}
          onVerify={async (ok, thenNext) => {
            // Worked out before the write: once it lands this entry leaves
            // "Ready to check", and the list it would have been found in is gone.
            const next = thenNext ? navList[at + 1] ?? null : undefined;
            await onVerify?.(open.entry_id, ok);
            if (next !== undefined) setOpenId(next ? next.entry_id : null);
          }}
        />
      )}
    </section>
  );
}

/**
 * Where one entry stands. Only an event that collects a declared figure has
 * anything to check; on a hiscores-only one every entry is just a reading.
 */
function entryState(e, hasDeclared) {
  if (!hasDeclared) return { key: 'none' };
  const shots = e.evidence ?? [];
  const start = shots.some((s) => s.phase === 'start');
  const finish = shots.some((s) => s.phase === 'finish');
  const number = e.declared !== null && e.declared !== undefined;
  if (e.verified_at) return { key: 'checked', label: 'Checked', start, finish, number };
  if (number && start && finish) return { key: 'ready', label: 'Ready to check', start, finish, number };
  const missing = [!number && 'number', !start && 'start shot', !finish && 'finish shot'].filter(Boolean);
  return {
    key: 'waiting',
    label: 'Waiting on player',
    start, finish, number,
    missing: missing.length === 3 ? 'Nothing sent yet' : `No ${listOf(missing)}`,
  };
}

const listOf = (parts) => (parts.length < 2
  ? parts.join('')
  : `${parts.slice(0, -1).join(', ')} or ${parts[parts.length - 1]}`);

/** One entrant, one line: who, the figures, which pieces are in, and the state. */
function EntryRow({ entry, state, setup, hasWom, hasDeclared, solo, teams, onOpen }) {
  const unit = setup?.declared_unit ?? null;
  const team = teams.find((t) => t.id === entry.team_id) ?? null;
  const sub = [
    entry.rsn && entry.rsn !== entry.name && `${entry.rsn} in game`,
    !solo && (team ? team.name : null),
  ].filter(Boolean).join(' · ');

  return (
    <li>
      <button type="button" className={`review-row st-${state.key}`} onClick={onOpen}>
        <span className="review-avatar" aria-hidden="true">
          {(entry.name ?? '?').trim().charAt(0).toUpperCase() || '?'}
        </span>

        <span className="review-who">
          <span className="review-name">{entry.name}</span>
          {(sub || (!solo && !team)) && (
            <span className="review-sub">
              {sub}
              {!solo && !team && <span className="review-flag">No team</span>}
            </span>
          )}
        </span>

        <span className="review-figures">
          {hasWom && (
            <span className="review-figure">
              <span className="review-figure-label">{metricLabel(setupMetrics(setup))}</span>
              <span className="review-figure-value">{womLabel(entry.wom_gained)}</span>
            </span>
          )}
          {hasDeclared && (
            <span className="review-figure">
              <span className="review-figure-label">{setup.declared_label}</span>
              <span className="review-figure-value">{figureLabel(entry.declared, unit)}</span>
            </span>
          )}
        </span>

        {hasDeclared && (
          <span className="review-pieces" aria-label={pieceWords(state)}>
            <Piece on={state.start} label="Start" />
            <Piece on={state.finish} label="Finish" />
          </span>
        )}

        {hasDeclared ? (
          <span className="review-state">
            <span className={`pill review-pill st-${state.key}`}>{state.label}</span>
            {state.missing && <span className="review-missing">{state.missing}</span>}
          </span>
        ) : <span />}

        <span className="review-chevron" aria-hidden="true">›</span>
      </button>
    </li>
  );
}

function Piece({ on, label }) {
  return (
    <span className={`review-piece${on ? ' on' : ''}`}>
      <span className="review-piece-dot" aria-hidden="true">{on ? '✓' : ''}</span>
      {label}
    </span>
  );
}

const pieceWords = (s) => `Start shot ${s.start ? 'sent' : 'missing'}, finish shot ${s.finish ? 'sent' : 'missing'}`;

/**
 * The review sheet: one entrant, the two screenshots large and side by side,
 * the numbers to hold against them, and what an organiser can do about it.
 *
 * ← and → step through the list, Escape closes. Neither while a field has
 * focus, so typing a corrected number cannot jump to somebody else.
 */
function ReviewSheet({
  entry, state, setup, teams, busy, hasWom, hasDeclared, solo, urls,
  position, hasPrev, hasNext, onPrev, onNext, onClose, onSetFigure, onSetTeam, onVerify,
}) {
  const unit = setup?.declared_unit ?? null;
  const [figure, setFigure] = useState(() => storedToInput(entry.declared, unit));
  // Folded away until asked for: on most entries the number is right.
  const [correcting, setCorrecting] = useState(false);
  const panelRef = useRef(null);

  // Follows the entry rather than freezing at what it was when the sheet
  // opened: a player can send a new number in while this is on screen. One
  // sheet serves the whole walk through the list, so moving to the next
  // entrant also folds the correction away.
  useEffect(() => { setFigure(storedToInput(entry.declared, unit)); }, [entry.declared, unit]);
  useEffect(() => { setCorrecting(false); }, [entry.entry_id]);

  const typed = figureToStored(figure, unit);
  const unchanged = typed !== null && typed === (entry.declared ?? null);
  const shots = entry.evidence ?? [];
  const nothing = entry.declared === null || entry.declared === undefined;
  const team = teams.find((t) => t.id === entry.team_id) ?? null;

  const close = useCallback(() => { if (!busy) onClose(); }, [busy, onClose]);
  useEffect(() => {
    function onKey(e) {
      const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '');
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (typing || busy) return;
      if (e.key === 'ArrowLeft' && hasPrev) { e.preventDefault(); onPrev(); }
      if (e.key === 'ArrowRight' && hasNext) { e.preventDefault(); onNext(); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close, busy, hasPrev, hasNext, onPrev, onNext]);

  // Focus into the sheet so the keys above work at once, and back to the
  // row that opened it on the way out.
  useEffect(() => { panelRef.current?.focus(); }, [entry.entry_id]);
  const openerRef = useRef(undefined);
  if (openerRef.current === undefined) openerRef.current = document.activeElement;
  useEffect(() => () => {
    const opener = openerRef.current;
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
  }, []);

  return createPortal(
    <div
      className="confirm-backdrop"
      onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="confirm review-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="review-title"
      >
        <header className="review-sheet-head">
          <div className="review-sheet-who">
            <h3 id="review-title">{entry.name}</h3>
            <span className="review-sub">
              {[entry.rsn && entry.rsn !== entry.name && `${entry.rsn} in game`, !solo && team?.name]
                .filter(Boolean).join(' · ')}
            </span>
          </div>
          {hasDeclared && <span className={`pill review-pill st-${state.key}`}>{state.label}</span>}
          <div className="review-nav">
            {position && <span className="review-pos">{position}</span>}
            <button className="ghost review-nav-btn" disabled={!hasPrev || busy} onClick={onPrev} aria-label="Previous entrant">‹</button>
            <button className="ghost review-nav-btn" disabled={!hasNext || busy} onClick={onNext} aria-label="Next entrant">›</button>
            <button className="ghost review-nav-btn" onClick={close} aria-label="Close">✕</button>
          </div>
        </header>

        {hasDeclared && (
          <div className="review-shots">
            <ShotPane label="Start" shots={shots.filter((s) => s.phase === 'start')} urls={urls} who={entry.name} />
            <ShotPane label="Finish" shots={shots.filter((s) => s.phase === 'finish')} urls={urls} who={entry.name} />
          </div>
        )}

        <div className="review-facts">
          {hasWom && (
            <div className="review-fact">
              <span className="review-figure-label">{metricLabel(setupMetrics(setup))}</span>
              <span className="review-fact-value">{womLabel(entry.wom_gained)}</span>
              <span className="review-fact-note">From the hiscores</span>
            </div>
          )}

          {hasDeclared && (
            <div className="review-fact declared">
              <span className="review-figure-label">{setup.declared_label}</span>
              {correcting ? (
                <div className="review-correct">
                  <input
                    value={figure}
                    inputMode="decimal"
                    disabled={busy}
                    autoFocus
                    aria-label={`${setup.declared_label}${unit === 'gp' ? ' in millions' : ''}`}
                    onChange={(ev) => setFigure(ev.target.value)}
                  />
                  {unit === 'gp' && <span className="muted">million</span>}
                  <button
                    disabled={busy || typed === null || unchanged}
                    onClick={async () => {
                      await onSetFigure?.(entry.entry_id, typed);
                      setCorrecting(false);
                    }}
                  >
                    Save
                  </button>
                  <button
                    className="link"
                    disabled={busy}
                    onClick={() => { setFigure(storedToInput(entry.declared, unit)); setCorrecting(false); }}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <>
                  <span className="review-fact-value">{figureLabel(entry.declared, unit)}</span>
                  <span className="review-fact-note">
                    {entry.altered_by ? `Set by ${entry.altered_by_name ?? 'an organiser'} · ` : 'Sent in by the player · '}
                    <button className="link" disabled={busy} onClick={() => setCorrecting(true)}>
                      {nothing ? 'Enter it' : 'Correct it'}
                    </button>
                  </span>
                </>
              )}
            </div>
          )}

          {!solo && (
            <label className="review-fact review-team">
              <span className="review-figure-label">Team</span>
              <select
                value={entry.team_id ?? ''}
                disabled={busy}
                onChange={(ev) => onSetTeam?.(entry.entry_id, ev.target.value || null)}
              >
                <option value="">— none —</option>
                {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
          )}
        </div>

        {hasDeclared && (
          <footer className="review-actions">
            <span className="review-actions-note">
              {entry.verified_at
                ? 'Checked — the player cannot change the number now.'
                : state.missing ?? 'Hold the number against the two screenshots.'}
            </span>
            {entry.verified_at ? (
              <button className="ghost" disabled={busy} onClick={() => onVerify(false, false)}>
                Undo checked
              </button>
            ) : (
              <>
                <button className="ghost" disabled={busy} onClick={() => onVerify(true, false)}>
                  Mark checked
                </button>
                {hasNext && (
                  <button disabled={busy} onClick={() => onVerify(true, true)}>
                    Mark checked &amp; next ›
                  </button>
                )}
              </>
            )}
          </footer>
        )}
      </div>
    </div>,
    document.body,
  );
}

/**
 * One phase's screenshot, as large as the sheet allows.
 *
 * The newest is the one that counts: a player who replaced a picture cropped
 * wrong meant the second one. So that is the picture, and the tries before it
 * follow quietly underneath. A phase with nothing in it is an empty frame
 * that says so -- half a pair is what this screen most needs to show.
 */
function ShotPane({ label, shots, urls, who }) {
  const current = shots.length ? shots[shots.length - 1] : null;
  const earlier = shots.slice(0, -1);
  const href = current && (current.storage_path ? urls[current.storage_path] : current.url);

  return (
    <figure className="review-shot">
      <figcaption className="review-figure-label">{label}</figcaption>
      {!current ? (
        <span className="review-shot-frame empty">No {label.toLowerCase()} screenshot</span>
      ) : !href ? (
        <span className="review-shot-frame empty">Loading…</span>
      ) : (
        <a className="review-shot-frame" href={href} target="_blank" rel="noreferrer" title="Open full size">
          <img src={href} alt={`${label} screenshot from ${who}`} />
          <span className="review-shot-open">Open full size ↗</span>
        </a>
      )}
      {(current?.note || earlier.length > 0) && (
        <span className="review-shot-meta">
          {current?.note && <span>“{current.note}”</span>}
          {earlier.length > 0 && (
            <span className="review-shot-earlier">
              Earlier:{' '}
              {earlier.map((s, i) => (
                <Shot key={s.id} shot={s} urls={urls} text={`try ${i + 1}`} />
              ))}
            </span>
          )}
        </span>
      )}
    </figure>
  );
}

/** An earlier try, signed if it is a file and plain if it is an older pasted link. */
function Shot({ shot, urls, text }) {
  const href = shot.storage_path ? urls[shot.storage_path] : shot.url;
  if (!href) return <span className="muted">{text} — loading…</span>;
  return (
    <a
      className="shot-earlier-link"
      href={href} target="_blank" rel="noreferrer"
      title={shot.note ?? undefined}
    >
      {text}
    </a>
  );
}
