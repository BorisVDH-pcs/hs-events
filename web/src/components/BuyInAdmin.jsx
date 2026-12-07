import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import CardHead from './CardHead.jsx';
import { signedUrls } from '../lib/evidence.js';
import {
  BUYIN_FILTERS, amountToTenths, buyinState, buyinTotals, defaultFilter, difference,
  differenceWords, filterCounts, gp, inFilter, payInstruction, payWays, tenthsToInput, viaWords,
} from '../lib/buyin.js';

/**
 * The organiser's side of buy-ins (20261207180000): what the event costs and
 * where it is paid, on Configure -> Game; who has paid, on Track -> Buy-ins.
 */

/**
 * Configure -> Game: set, change or take off the buy-in.
 *
 * Folded to one line once it is set, like the rest of the Game tab: the
 * question an organiser comes back with is "how many have paid", which is a
 * line, not a form. The form is a press away.
 */
export function BuyInSettings({ setup, totals, busy, onSave, onRemove, onReview }) {
  const [editing, setEditing] = useState(false);

  if (!setup && !editing) {
    return (
      <section className="card buyin-settings">
        <CardHead
          title="Buy-in"
          lead="None for this event. Add one if it costs something to enter."
          more={'Players see the amount and how to pay at the top of their screen, hand in a screenshot '
            + 'of the trade or the clan coffer, and you mark each one paid on Track → Buy-ins. '
            + 'Nobody is stopped from playing: an unpaid player can still play, and you can see who.'}
        />
        <div className="row">
          <button className="ghost" disabled={busy} onClick={() => setEditing(true)}>Add a buy-in</button>
        </div>
      </section>
    );
  }

  if (setup && !editing) {
    return (
      <section className="card buyin-settings">
        <CardHead title="Buy-in" lead={`${gp(setup.amount)} each. ${payInstruction(setup)}`} />
        <p className="buyin-settings-facts muted">
          {setup.show_pot ? 'Players see the prize pot (the total, never who paid).' : 'The prize pot is hidden from players.'}
          {setup.note && <> Note to players: “{setup.note}”</>}
        </p>
        <div className="row">
          {totals && (
            <button className="ghost" onClick={onReview}>
              {totals.paid} of {totals.players} paid{totals.sent > 0 ? ` · ${totals.sent} to check` : ''} →
            </button>
          )}
          <button className="ghost" disabled={busy} onClick={() => setEditing(true)}>Change</button>
        </div>
      </section>
    );
  }

  return (
    <BuyInForm
      setup={setup}
      busy={busy}
      onCancel={() => setEditing(false)}
      onSave={async (vals) => { if (await onSave(vals)) setEditing(false); }}
      onRemove={setup ? async () => { if (await onRemove()) setEditing(false); } : null}
    />
  );
}

function BuyInForm({ setup, busy, onCancel, onSave, onRemove }) {
  const [amount, setAmount] = useState(() => tenthsToInput(setup?.amount ?? null));
  const [payTo, setPayTo] = useState(setup?.pay_to ?? '');
  const [coffer, setCoffer] = useState(setup?.coffer ?? true);
  const [note, setNote] = useState(setup?.note ?? '');
  const [showPot, setShowPot] = useState(setup?.show_pot ?? true);

  const tenths = amountToTenths(amount);
  const nowhere = !coffer && !payTo.trim();
  const draft = { amount: tenths ?? 0, pay_to: payTo.trim(), coffer };
  const ok = tenths !== null && tenths >= 1 && !nowhere;

  return (
    <section className="card buyin-settings">
      <CardHead title="Buy-in" lead="What this event costs to enter, and where players pay it." />

      <div className="buyin-form">
        <label className="buyin-form-field">
          <span>Amount</span>
          <span className="buyin-amount-input">
            <input
              value={amount}
              inputMode="decimal"
              placeholder="25"
              disabled={busy}
              autoFocus
              onChange={(e) => setAmount(e.target.value)}
            />
            <span className="muted">million</span>
          </span>
          {amount.trim() && tenths === null && (
            <span className="buyin-form-bad">A number of millions, at most one decimal — 25, 0.5.</span>
          )}
        </label>

        <label className="buyin-form-field">
          <span>Pay to</span>
          <input
            value={payTo}
            placeholder="In-game name to trade it to"
            maxLength={40}
            disabled={busy}
            onChange={(e) => setPayTo(e.target.value)}
          />
          <span className="muted buyin-form-hint">Leave empty if it only goes in the clan coffer.</span>
        </label>

        <div className="switch-row buyin-switch">
          <span className="switch-label">
            Clan coffer
            <span className="muted">Players may put it in the clan coffer instead of trading it.</span>
          </span>
          <label className="switch">
            <input type="checkbox" role="switch" checked={coffer} disabled={busy} aria-label="Clan coffer" onChange={(e) => setCoffer(e.target.checked)} />
            <span className="switch-track" aria-hidden="true" />
          </label>
        </div>

        <div className="switch-row buyin-switch">
          <span className="switch-label">
            Show the prize pot
            <span className="muted">Players see the total collected. Never who paid.</span>
          </span>
          <label className="switch">
            <input type="checkbox" role="switch" checked={showPot} disabled={busy} aria-label="Show the prize pot" onChange={(e) => setShowPot(e.target.checked)} />
            <span className="switch-track" aria-hidden="true" />
          </label>
        </div>

        <label className="buyin-form-field wide">
          <span>Note to players <span className="muted">(optional)</span></span>
          <input
            value={note}
            placeholder="Pay before Friday. Ask an organiser if you are short."
            maxLength={200}
            disabled={busy}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
      </div>

      {nowhere ? (
        <p className="buyin-form-bad">Give a name to trade to, or switch the clan coffer on.</p>
      ) : tenths ? (
        <p className="buyin-says">
          <span className="muted">Players will read:</span> {payInstruction(draft)} Then upload a screenshot as proof.
        </p>
      ) : null}

      <div className="row">
        <button
          disabled={busy || !ok}
          onClick={() => onSave({ amount: tenths, payTo: payTo.trim() || null, coffer, note: note.trim() || null, showPot })}
        >
          {setup ? 'Save' : 'Add the buy-in'}
        </button>
        <button className="ghost" disabled={busy} onClick={onCancel}>Cancel</button>
        {onRemove && (
          <button className="danger ghost buyin-remove" disabled={busy} onClick={onRemove}>
            Take the buy-in off
          </button>
        )}
      </div>
    </section>
  );
}

/**
 * Track -> Buy-ins: everyone in the event, and where each stands.
 *
 * Built like the challenge's review queue (ChallengeEntries), because it is the
 * same job: a list that opens on the work, one line per player, and a sheet
 * with the picture large and "Mark paid & next". The difference is the number:
 * an organiser writes down what ARRIVED, which may be more than the buy-in
 * (a donation) or less, and the sheet works out which as they type.
 */
export default function BuyInReview({ data, busy, onMark, onRefuse, onUndo }) {
  const setup = data?.setup ?? null;
  const players = useMemo(() => data?.players ?? [], [data]);
  const amount = setup?.amount ?? 0;
  const totals = useMemo(() => buyinTotals(players, amount), [players, amount]);
  const counts = useMemo(() => filterCounts(players), [players]);

  const [urls, setUrls] = useState({});
  const paths = players.flatMap((p) => p.payment?.shots ?? []).map((s) => s.storage_path).join('|');
  useEffect(() => {
    if (!paths) { setUrls({}); return undefined; }
    let live = true;
    signedUrls(paths.split('|')).then((m) => { if (live) setUrls(m); }).catch(() => { if (live) setUrls({}); });
    return () => { live = false; };
  }, [paths]);

  const [picked, setPicked] = useState(null);
  const show = picked ?? defaultFilter(totals);
  const shown = useMemo(() => players.filter((p) => inFilter(p, show)), [players, show]);

  const [openId, setOpenId] = useState(null);
  const open = players.find((p) => p.profile_id === openId) ?? null;
  const navList = shown.some((p) => p.profile_id === openId) ? shown : players;
  const at = navList.findIndex((p) => p.profile_id === openId);
  const step = (by) => { const next = navList[at + by]; if (next) setOpenId(next.profile_id); };

  return (
    <section className="card buyin-review">
      <CardHead
        title="Buy-ins"
        lead={setup ? `${gp(setup.amount)} each. ${payInstruction(setup)}` : 'This event has no buy-in now.'}
        more={'Open a player to see their screenshot, write down what actually arrived, and mark it paid. '
          + 'More than the buy-in counts as a donation; less shows as short. "Not received" sends it back '
          + 'to the player with your reason, and they can send it again. A player who paid you in person '
          + 'can be recorded from their line, with no screenshot.'}
      />

      <div className="buyin-totals">
        <div className="buyin-total">
          <span className="buyin-total-label">Paid</span>
          <span className="buyin-total-value">{totals.paid}<span className="buyin-total-of"> of {totals.players}</span></span>
        </div>
        <div className="buyin-total">
          <span className="buyin-total-label">Buy-ins</span>
          <span className="buyin-total-value">{gp(totals.buyins)}</span>
        </div>
        <div className="buyin-total">
          <span className="buyin-total-label">Donated</span>
          <span className="buyin-total-value">{gp(totals.donated)}</span>
        </div>
        <div className="buyin-total pot">
          <span className="buyin-total-label">Prize pot</span>
          <span className="buyin-total-value">{gp(totals.pot)}</span>
        </div>
      </div>

      {players.length === 0 ? (
        <p className="muted">Nobody is in this event yet.</p>
      ) : (
        <>
          <div className="review-tabs" role="tablist" aria-label="Which players to show">
            {BUYIN_FILTERS.map(([key, label]) => (
              <button
                key={key}
                role="tab"
                aria-selected={show === key}
                className={`review-tab bt-${key}${show === key ? ' on' : ''}`}
                onClick={() => setPicked(key)}
              >
                {label} <span className="review-tab-n">{counts[key]}</span>
              </button>
            ))}
          </div>

          {shown.length === 0 ? (
            <p className="muted review-empty">
              {show === 'sent' ? 'Nothing waiting to be checked.'
                : show === 'unpaid' ? 'Everybody has paid or sent something in.' : 'Nobody here yet.'}
            </p>
          ) : (
            <ul className="review-list">
              {shown.map((p) => (
                <PlayerRow key={p.profile_id} player={p} amount={amount} payTo={setup?.pay_to} onOpen={() => setOpenId(p.profile_id)} />
              ))}
            </ul>
          )}
        </>
      )}

      {open && (
        <PaymentSheet
          player={open}
          setup={setup}
          urls={urls}
          busy={busy}
          position={at >= 0 ? `${at + 1} of ${navList.length}` : null}
          hasPrev={at > 0}
          hasNext={at >= 0 && at < navList.length - 1}
          onPrev={() => step(-1)}
          onNext={() => step(1)}
          onClose={() => setOpenId(null)}
          onMark={async (received, via, thenNext) => {
            const next = thenNext ? navList[at + 1] ?? null : undefined;
            const ok = await onMark(open.profile_id, received, via);
            if (ok && next !== undefined) setOpenId(next ? next.profile_id : null);
          }}
          onRefuse={(reason) => onRefuse(open.profile_id, reason)}
          onUndo={() => onUndo(open.profile_id)}
        />
      )}
    </section>
  );
}

/** One player, one line: who, what they sent or what arrived, and where it stands. */
function PlayerRow({ player, amount, payTo, onOpen }) {
  const p = player.payment;
  const state = buyinState(p);
  const sub = [
    player.rsn && player.rsn !== player.name && `${player.rsn} in game`,
    player.team,
  ].filter(Boolean).join(' · ');
  const diff = difference(p?.received, amount);

  let figure = null;
  if (state.key === 'paid') figure = { value: gp(p.received), note: differenceWords(diff) || viaWords(p.paid_via, payTo) };
  else if (state.key === 'sent') figure = { value: gp(p.claimed), note: viaWords(p.paid_via, payTo) };

  return (
    <li>
      <button type="button" className={`review-row buyin-row bs-${state.key}`} onClick={onOpen}>
        <span className="review-avatar" aria-hidden="true">{(player.name ?? '?').slice(0, 1).toUpperCase()}</span>
        <span className="review-who">
          <span className="review-name">{player.name}</span>
          {(sub || player.in_event === false) && (
            <span className="review-sub">
              {sub}
              {player.in_event === false && <span className="review-flag">Left the event</span>}
            </span>
          )}
        </span>
        <span className="buyin-row-figure">
          {figure && (
            <>
              <span className="review-figure-value">{figure.value}</span>
              {figure.note && <span className={`buyin-row-note${diff > 0 ? ' up' : diff < 0 ? ' down' : ''}`}>{figure.note}</span>}
            </>
          )}
        </span>
        <span className="review-state">
          <span className={`pill buyin-pill st-${state.key}`}>{state.admin}</span>
          {state.key === 'refused' && p.refused_note && <span className="review-missing">{p.refused_note}</span>}
        </span>
        <span className="review-chevron" aria-hidden="true">›</span>
      </button>
    </li>
  );
}

/**
 * One player's payment, with the picture as large as the sheet allows.
 *
 * WHAT ARRIVED is the organiser's number, prefilled with what the player says
 * they sent: on most payments those agree, and the box is there for the ones
 * that do not. ← and → walk the list; neither while a box has focus.
 */
function PaymentSheet({
  player, setup, urls, busy, position, hasPrev, hasNext, onPrev, onNext, onClose, onMark, onRefuse, onUndo,
}) {
  const p = player.payment ?? null;
  const state = buyinState(p);
  const amount = setup?.amount ?? 0;
  const ways = payWays(setup);
  const shots = p?.shots ?? [];
  const current = shots.length ? shots[shots.length - 1] : null;
  const earlier = shots.slice(0, -1);
  const href = current ? urls[current.storage_path] : null;

  const [received, setReceived] = useState('');
  const [via, setVia] = useState(null);
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState('');
  const panelRef = useRef(null);

  // Follows the player: one sheet serves the whole walk through the list.
  useEffect(() => {
    setReceived(tenthsToInput(p?.received ?? p?.claimed ?? amount));
    setVia(p?.paid_via ?? ways[0] ?? null);
    setRefusing(false);
    setReason('');
  }, [player.profile_id, p?.status, p?.claimed]);

  const typed = amountToTenths(received);
  const diff = typed !== null ? typed - amount : null;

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

  useEffect(() => { panelRef.current?.focus(); }, [player.profile_id]);
  const openerRef = useRef(undefined);
  if (openerRef.current === undefined) openerRef.current = document.activeElement;
  useEffect(() => () => {
    const opener = openerRef.current;
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
  }, []);

  const sub = [player.rsn && player.rsn !== player.name && `${player.rsn} in game`, player.team].filter(Boolean).join(' · ');
  const recordOnly = !p || (state.key === 'refused' && shots.length === 0);

  return createPortal(
    <div className="confirm-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div
        ref={panelRef}
        tabIndex={-1}
        className="confirm review-sheet buyin-pay-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="buyin-pay-title"
      >
        <header className="review-sheet-head">
          <div className="review-sheet-who">
            <h3 id="buyin-pay-title">{player.name}</h3>
            <span className="review-sub">
              {sub}
              {player.in_event === false && <span className="review-flag">Left the event</span>}
            </span>
          </div>
          <span className={`pill buyin-pill st-${state.key}`}>{state.admin}</span>
          <div className="review-nav">
            {position && <span className="review-pos">{position}</span>}
            <button className="ghost review-nav-btn" disabled={!hasPrev || busy} onClick={onPrev} aria-label="Previous player">‹</button>
            <button className="ghost review-nav-btn" disabled={!hasNext || busy} onClick={onNext} aria-label="Next player">›</button>
            <button className="ghost review-nav-btn" onClick={close} aria-label="Close">✕</button>
          </div>
        </header>

        <div className="buyin-pay-body">
          <figure className="review-shot buyin-pay-shot">
            {!current ? (
              <span className="review-shot-frame empty">
                {p?.recorded ? 'Recorded by an organiser — no screenshot' : 'No screenshot sent'}
              </span>
            ) : !href ? (
              <span className="review-shot-frame empty">Loading…</span>
            ) : (
              <a className="review-shot-frame" href={href} target="_blank" rel="noreferrer" title="Open full size">
                <img src={href} alt={`Payment screenshot from ${player.name}`} />
                <span className="review-shot-open">Open full size ↗</span>
              </a>
            )}
            {earlier.length > 0 && (
              <span className="review-shot-meta">
                <span className="review-shot-earlier">
                  Also sent:{' '}
                  {earlier.map((s, i) => (urls[s.storage_path]
                    ? <a key={s.id} className="shot-earlier-link" href={urls[s.storage_path]} target="_blank" rel="noreferrer">picture {i + 1}</a>
                    : <span key={s.id} className="muted">picture {i + 1}</span>))}
                </span>
              </span>
            )}
          </figure>

          <div className="buyin-pay-facts">
            {/* Only when the player said something: a payment recorded in
                person, or nothing sent at all, has no claim to show. */}
            {p?.claimed !== null && p?.claimed !== undefined ? (
              <div className="review-fact">
                <span className="review-figure-label">They say</span>
                <span className="review-fact-value">{gp(p.claimed)}</span>
                <span className="review-fact-note">
                  {[viaWords(p.paid_via, setup?.pay_to), `buy-in ${gp(amount)}`].filter(Boolean).join(' · ')}
                </span>
                {p.note && <span className="buyin-pay-note">“{p.note}”</span>}
              </div>
            ) : (
              <div className="review-fact">
                <span className="review-figure-label">Buy-in</span>
                <span className="review-fact-value">{gp(amount)}</span>
                <span className="review-fact-note">{payInstruction(setup)}</span>
              </div>
            )}

            {state.key === 'paid' ? (
              <div className="review-fact buyin-arrived">
                <span className="review-figure-label">Arrived</span>
                <span className="review-fact-value">{gp(p.received)}</span>
                <span className="review-fact-note">
                  {[differenceWords(difference(p.received, amount)) || 'Exactly the buy-in',
                    p.checked_by_name && `marked by ${p.checked_by_name}`].filter(Boolean).join(' · ')}
                </span>
              </div>
            ) : (
              <div className="review-fact buyin-arrived">
                <label className="review-figure-label" htmlFor="buyin-received">What arrived</label>
                <span className="buyin-amount-input">
                  <input
                    id="buyin-received"
                    value={received}
                    inputMode="decimal"
                    disabled={busy}
                    onChange={(e) => setReceived(e.target.value)}
                  />
                  <span className="muted">million</span>
                </span>
                <span className={`review-fact-note${diff > 0 ? ' up' : diff < 0 ? ' down' : ''}`}>
                  {typed === null ? 'A number of millions, at most one decimal.'
                    : diff === 0 ? 'Exactly the buy-in' : differenceWords(diff)}
                </span>
                {(recordOnly || ways.length > 1) && ways.length > 0 && (
                  <span className="buyin-pay-via">
                    {ways.map((w) => (
                      <label key={w} className={`buyin-way-chip${via === w ? ' on' : ''}`}>
                        <input type="radio" name="buyin-pay-via" checked={via === w} disabled={busy} onChange={() => setVia(w)} />
                        {w === 'trade' ? 'Traded' : 'Clan coffer'}
                      </label>
                    ))}
                  </span>
                )}
              </div>
            )}

            {state.key === 'refused' && (
              <p className="buyin-refused"><strong>Sent back:</strong> {p.refused_note}</p>
            )}
          </div>
        </div>

        {refusing && (
          <label className="buyin-refuse-field">
            <span>Why — the player sees this</span>
            <input
              value={reason}
              autoFocus
              maxLength={200}
              disabled={busy}
              placeholder="Not in the coffer log / the trade screen is cut off"
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
        )}

        <footer className="review-actions">
          <span className="review-actions-note">
            {state.key === 'paid' ? 'Paid. Undo puts it back to waiting.'
              : state.key === 'sent' ? 'Find it in the trade log or the coffer, then say what arrived.'
                : state.key === 'refused' ? 'Waiting for the player to send it again — or record it if it did arrive.'
                  : 'Nothing sent. Paid you another way? Record it here.'}
          </span>
          {state.key === 'paid' && (
            <button className="ghost" disabled={busy} onClick={onUndo}>Undo</button>
          )}
          {state.key === 'sent' && !refusing && (
            <>
              <button className="ghost" disabled={busy} onClick={() => setRefusing(true)}>Not received…</button>
              <button className="ghost" disabled={busy || typed === null} onClick={() => onMark(typed, via, false)}>Mark paid</button>
              {hasNext && (
                <button disabled={busy || typed === null} onClick={() => onMark(typed, via, true)}>Mark paid &amp; next ›</button>
              )}
            </>
          )}
          {state.key === 'sent' && refusing && (
            <>
              <button className="ghost" disabled={busy} onClick={() => setRefusing(false)}>Cancel</button>
              <button className="danger" disabled={busy || !reason.trim()} onClick={async () => { await onRefuse(reason.trim()); }}>
                Send it back
              </button>
            </>
          )}
          {(state.key === 'unpaid' || state.key === 'refused') && (
            <button disabled={busy || typed === null} onClick={() => onMark(typed, via, false)}>
              Record {typed !== null ? gp(typed) : 'it'} as paid
            </button>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  );
}
