import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { buyinMine } from '../lib/supabase.js';
import { signedUrls, uploadBuyinShot } from '../lib/evidence.js';
import { onEntry } from '../lib/entries.js';
import {
  MAX_BUYIN_SHOTS, amountToTenths, buyinState, difference, differenceWords, gp,
  payInstruction, payWays, tenthsToInput, viaWords,
} from '../lib/buyin.js';
import TileIcon from './TileIcon.jsx';
import { ProofThumb, ShotDrop } from './ShotDrop.jsx';

/**
 * A player's buy-in for one event: one line on their screen, and the sheet
 * behind it where they pay (20261207180000).
 *
 * EVERY MODE, ONE PLACE. App.jsx draws this at the top of the game, above the
 * board, the waiting room or the challenge, so a buy-in reads the same in a
 * bingo as in a raid of the week. An event with no buy-in draws nothing at all.
 *
 * A LINE, NOT A CARD. What a player needs most of the week is one fact -- paid,
 * or not yet -- so that is all the line says. How to pay, and the drop zone for
 * the screenshot, live in the sheet behind it, the way the challenge's evidence
 * does.
 *
 * NOT A GATE. Nothing here stops anybody playing; it only makes sure nobody can
 * say they did not know.
 *
 * PAID AT SIGN-UP, NOT AT THE START. The moment a player is in -- signed up,
 * entered, or put on a team -- they can pay, whether or not the event has
 * begun; buyin_send never looked at the event's status. So the line reads
 * itself again the moment a sign-up lands (lib/entries.js) and turns into the
 * button there and then, rather than waiting for the player to leave the tab.
 * `status` is the event's, and only changes what the line says before then.
 */
export default function BuyIn({ gameId, profileId, status = null }) {
  const [buyin, setBuyin] = useState(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    if (!gameId) { setBuyin(null); return; }
    try {
      setBuyin(await buyinMine(gameId));
    } catch {
      // A buy-in that will not load must not take the game screen with it.
      setBuyin(null);
    }
  }, [gameId]);

  useEffect(() => { load(); }, [load]);

  // Signing up (or out) changes whether there is anything to pay. Nothing on
  // the server pushes that here, so the screen that did it says so.
  useEffect(() => onEntry(gameId, load), [gameId, load]);

  // An organiser marks it paid from their own screen and nothing pushes that
  // here, so coming back to the tab is when it is read again.
  useEffect(() => {
    const recheck = () => { if (!document.hidden) load(); };
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [load]);

  if (!buyin) return null;

  const payment = buyin.payment ?? null;
  const state = buyinState(payment);
  const potLine = buyin.show_pot && buyin.pot !== null && buyin.pot !== undefined
    ? `Prize pot ${gp(buyin.pot)} · ${buyin.pot_paid} paid`
    : null;

  // Not in it yet: what it costs, so it is known before signing up. Nothing to
  // press -- buyin_send would refuse them anyway. Before the start it says
  // outright that paying need not wait for it: "once you are in" was read as
  // "once it begins".
  if (!buyin.in_event && !payment) {
    const early = status === 'setup' || status === 'placement';
    return (
      <div className="buyin-line info">
        <span className="buyin-coin" aria-hidden="true"><TileIcon slug="coins" /></span>
        <span className="buyin-text">
          <span className="buyin-title">Buy-in {gp(buyin.amount)}</span>
          <span className="buyin-sub">
            {early
              ? 'Pay it as soon as you sign up — no need to wait for the start.'
              : 'You pay it once you are in.'}
            {' '}{payInstruction(buyin)}
          </span>
        </span>
        {potLine && <span className="buyin-pot">{potLine}</span>}
      </div>
    );
  }

  const diff = difference(payment?.received, buyin.amount);
  const early = status === 'setup' || status === 'placement';
  const sub = {
    unpaid: early ? `You can pay it now. ${payInstruction(buyin)}` : payInstruction(buyin),
    sent: `You sent ${gp(payment?.claimed)} — an organiser will check it.`,
    refused: `Not received${payment?.refused_note ? `: ${payment.refused_note}` : ''}. Send it again.`,
    paid: `${gp(payment?.received)} arrived${diff > 0 ? `, ${gp(diff)} of it a donation` : ''}. Thank you!`,
  }[state.key];

  return (
    <>
      <button
        type="button"
        className={`buyin-line st-${state.key}`}
        onClick={() => setOpen(true)}
      >
        <span className="buyin-coin" aria-hidden="true">
          {state.key === 'paid' ? '✓' : <TileIcon slug="coins" />}
        </span>
        <span className="buyin-text">
          <span className="buyin-title">Buy-in {gp(buyin.amount)}</span>
          <span className="buyin-sub">{sub}</span>
        </span>
        {potLine && <span className="buyin-pot">{potLine}</span>}
        <span className={`pill buyin-pill st-${state.key}`}>{state.label}</span>
        <span className="buyin-chevron" aria-hidden="true">›</span>
      </button>

      {open && (
        <BuyInSheet
          buyin={buyin}
          gameId={gameId}
          profileId={profileId}
          onSent={load}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/**
 * The sheet: how to pay, and the screenshot that says it was done.
 *
 * TWO WAYS TO PAY, said in one sentence before anything else: trade it to the
 * name the organisers gave, or put it in the clan coffer. Which one the player
 * used is asked, because it decides where an organiser looks for it -- their
 * trade log, or the coffer's.
 *
 * THE AMOUNT IS ASKED, prefilled with the buy-in. Somebody who sends more is
 * donating, and the sheet says so as they type, so the organiser's "30m arrived"
 * is not a surprise to anybody.
 *
 * A SECOND PICTURE is allowed while it waits: a buy-in is sometimes paid in two
 * trades. Up to four, as buyin_max_shots() allows.
 */
function BuyInSheet({ buyin, gameId, profileId, onSent, onClose }) {
  const payment = buyin.payment ?? null;
  const state = buyinState(payment);
  const ways = payWays(buyin);
  const shots = payment?.shots ?? [];
  const full = shots.length >= MAX_BUYIN_SHOTS;

  // Asking for a payment: not yet paid, sent back, or adding a second trade.
  const [adding, setAdding] = useState(false);
  const asking = state.key === 'unpaid' || state.key === 'refused' || (state.key === 'sent' && adding && !full);

  const [via, setVia] = useState(() => (payment?.paid_via && ways.includes(payment.paid_via) ? payment.paid_via : ways[0]));
  const [amount, setAmount] = useState(() => tenthsToInput(payment?.claimed ?? buyin.amount));
  const [note, setNote] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [urls, setUrls] = useState({});
  const panelRef = useRef(null);

  const typed = amountToTenths(amount);
  const extra = typed !== null ? typed - buyin.amount : null;

  const paths = shots.map((s) => s.storage_path).join('|');
  useEffect(() => {
    if (!paths) { setUrls({}); return undefined; }
    let live = true;
    signedUrls(paths.split('|')).then((m) => { if (live) setUrls(m); }).catch(() => {});
    return () => { live = false; };
  }, [paths]);

  const close = useCallback(() => { if (!busy) onClose(); }, [busy, onClose]);
  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); close(); } }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  // A fresh Win+Shift+S lands with Ctrl+V wherever focus is in the sheet --
  // except in a text box, where a paste is somebody typing.
  useEffect(() => {
    if (!asking) return undefined;
    function onPaste(e) {
      if (busy || e.defaultPrevented) return;
      if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '')) return;
      const picked = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
      if (picked) { e.preventDefault(); setFile(picked); }
    }
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [asking, busy]);

  useEffect(() => {
    const panel = panelRef.current;
    (panel?.querySelector('.shot-drop') ?? panel?.querySelector('.buyin-done'))?.focus();
  }, [asking]);

  const openerRef = useRef(undefined);
  if (openerRef.current === undefined) openerRef.current = document.activeElement;
  useEffect(() => () => {
    const opener = openerRef.current;
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
  }, []);

  const send = async () => {
    setBusy(true); setError(null);
    try {
      await uploadBuyinShot({
        gameId, profileId, file, claimed: typed, paidVia: via, note: note.trim() || null,
      });
      await onSent?.();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const payTo = buyin.pay_to ? String(buyin.pay_to).trim() : '';
  const diff = difference(payment?.received, buyin.amount);

  return createPortal(
    <div className="confirm-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div
        ref={panelRef}
        className="confirm proof-dialog buyin-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="buyin-title"
      >
        <header className="proof-dialog-head">
          <h3 id="buyin-title">Buy-in <span className="buyin-amount">{gp(buyin.amount)}</span></h3>
          <span className={`pill buyin-pill st-${state.key}`}>{state.label}</span>
        </header>

        {/* The one sentence that matters, first and large. */}
        <p className="buyin-how">
          {ways.includes('trade') ? (
            <>
              Trade <strong>{gp(buyin.amount)}</strong> to <strong className="buyin-name">{payTo}</strong>
              {ways.includes('coffer') ? <>, or put it in the <strong>clan coffer</strong>.</> : '.'}
            </>
          ) : (
            <>Put <strong>{gp(buyin.amount)}</strong> in the <strong>clan coffer</strong>.</>
          )}
          {' '}Then upload a screenshot as proof.
        </p>
        {buyin.note && <p className="buyin-org-note"><span className="muted">From the organisers:</span> {buyin.note}</p>}

        {state.key === 'refused' && (
          <p className="buyin-refused" role="status">
            <strong>Not received.</strong> {payment.refused_note}
            {payment.checked_by_name && <span className="muted"> — {payment.checked_by_name}</span>}
          </p>
        )}

        {/* What is already in: the pictures, and what was said about them. */}
        {shots.length > 0 && state.key !== 'refused' && (
          <div className="proof-current buyin-current">
            <ProofThumb href={urls[shots[shots.length - 1].storage_path]} />
            <div className="proof-current-text">
              <strong>
                {state.key === 'paid'
                  ? `${gp(payment.received)} arrived`
                  : `You sent ${gp(payment.claimed)}`}
              </strong>
              <span className="muted">
                {[viaWords(payment.paid_via, payTo),
                  state.key === 'paid' ? differenceWords(diff) : null,
                  shots.length > 1 ? `${shots.length} screenshots` : null].filter(Boolean).join(' · ')}
              </span>
              {state.key === 'paid' && payment.checked_by_name && (
                <span className="muted">Checked by {payment.checked_by_name}</span>
              )}
              {state.key === 'sent' && (
                <span className="muted">An organiser will check it and mark it paid.</span>
              )}
            </div>
          </div>
        )}

        {state.key === 'paid' && shots.length === 0 && (
          <div className="proof-current buyin-current">
            <span className="buyin-coin big" aria-hidden="true">✓</span>
            <div className="proof-current-text">
              <strong>{gp(payment.received)} arrived</strong>
              <span className="muted">
                {[viaWords(payment.paid_via, payTo), differenceWords(diff),
                  payment.checked_by_name ? `recorded by ${payment.checked_by_name}` : null].filter(Boolean).join(' · ')}
              </span>
            </div>
          </div>
        )}

        {asking && (
          <>
            {ways.length > 1 && (
              <fieldset className="buyin-ways">
                <legend>How did you pay?</legend>
                {ways.map((w) => (
                  <label key={w} className={`buyin-way${via === w ? ' on' : ''}`}>
                    <input
                      type="radio"
                      name="buyin-via"
                      value={w}
                      checked={via === w}
                      disabled={busy}
                      onChange={() => setVia(w)}
                    />
                    <span className="buyin-way-title">{w === 'trade' ? `Traded to ${payTo}` : 'Clan coffer'}</span>
                    <span className="buyin-way-sub">
                      {w === 'trade' ? 'A screenshot of the trade screen' : 'A screenshot of the coffer after you put it in'}
                    </span>
                  </label>
                ))}
              </fieldset>
            )}

            <ShotDrop
              file={file}
              onFile={setFile}
              disabled={busy}
              label="Add the payment screenshot"
            />

            <div className="buyin-fields">
              <label className="buyin-amount-field">
                <span>{adding ? 'How much have you sent in total?' : 'How much did you send?'}</span>
                <span className="buyin-amount-input">
                  <input
                    value={amount}
                    inputMode="decimal"
                    disabled={busy}
                    onChange={(e) => setAmount(e.target.value)}
                    aria-describedby="buyin-amount-say"
                  />
                  <span className="muted">million</span>
                </span>
                <span id="buyin-amount-say" className={`buyin-amount-say${typed === null && amount.trim() ? ' bad' : ''}`}>
                  {typed === null
                    ? (amount.trim() ? 'A number of millions, at most one decimal — 25, 0.5.' : 'Say how much you sent.')
                    : extra > 0 ? `Includes ${gp(extra)} donation to the pot — thank you!`
                      : extra < 0 ? `That is ${gp(-extra)} short of the buy-in.`
                        : `More than ${gp(buyin.amount)} counts as a donation to the pot.`}
                </span>
              </label>
              <label className="proof-note">
                <span>Note <span className="muted">(optional)</span></span>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Anything an organiser should know"
                  disabled={busy}
                />
              </label>
            </div>
          </>
        )}

        {error && <p className="error" role="alert">{error}</p>}

        <div className="confirm-actions">
          {asking ? (
            <>
              <button className="ghost" disabled={busy} onClick={adding ? () => setAdding(false) : close}>
                Cancel
              </button>
              <button disabled={busy || !file || typed === null || typed < 1} onClick={send}>
                {busy ? 'Sending…' : adding ? 'Add it' : 'Send it'}
              </button>
            </>
          ) : (
            <>
              {state.key === 'sent' && !full && (
                <button className="ghost" onClick={() => setAdding(true)}>Paid in two trades? Add another</button>
              )}
              <button className="buyin-done" onClick={close}>Done</button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
