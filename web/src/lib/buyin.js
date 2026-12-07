/**
 * Buy-ins: what an event costs to enter, and where each player stands with it.
 *
 * Everything here is plain arithmetic and wording over the rows the database
 * answers (supabase/migrations/20261207180000_buy_ins.sql), so the player's
 * screen, the organiser's settings card and the review list all say the same
 * thing in the same words.
 *
 * Money is gp in TENTHS OF A MILLION, as everywhere else on the site
 * (lib/millions.js): 25m is 250.
 */
import { millionsLabel, millionsToTenths, PER_MILLION } from './millions.js';

/** The most a buy-in, or one payment, may be: 10,000m. Matches the database. */
export const MAX_BUYIN = 100000;

/** How many screenshots one payment may carry. Matches buyin_max_shots(). */
export const MAX_BUYIN_SHOTS = 4;

/** Stored tenths -> "25m", "0.5m", "1,250m". */
export function gp(tenths) {
  if (tenths === null || tenths === undefined) return '—';
  const n = Number(tenths) / PER_MILLION;
  const whole = Number.isInteger(n);
  return `${whole ? n.toLocaleString('en-GB') : millionsLabel(tenths)}m`;
}

/**
 * What someone typed for an amount -> stored tenths, or null.
 *
 * The same rules as every other millions box on the site -- a decimal comma is
 * a decimal point, one decimal at most, refused rather than rounded -- plus the
 * buy-in's own ceiling, which is higher than a value tile's 1000m.
 */
export function amountToTenths(text) {
  const tenths = millionsToTenths(text);
  if (tenths === null || tenths > MAX_BUYIN) return null;
  return tenths;
}

/** Stored tenths -> what goes back into a box: "25", "0.5". */
export const tenthsToInput = (tenths) => (tenths === null || tenths === undefined ? '' : millionsLabel(tenths));

/** The ways this event can be paid, in the order the sheet offers them. */
export function payWays(setup) {
  if (!setup) return [];
  return [
    setup.pay_to && String(setup.pay_to).trim() ? 'trade' : null,
    setup.coffer ? 'coffer' : null,
  ].filter(Boolean);
}

/**
 * The one sentence that tells a player how to pay.
 *
 *   Trade 25m to HS Bank, or put it in the clan coffer.
 *   Trade 25m to HS Bank.
 *   Put 25m in the clan coffer.
 */
export function payInstruction(setup) {
  if (!setup) return '';
  const amount = gp(setup.amount);
  const ways = payWays(setup);
  const to = setup.pay_to ? String(setup.pay_to).trim() : '';
  if (ways.length === 2) return `Trade ${amount} to ${to}, or put it in the clan coffer.`;
  if (ways[0] === 'trade') return `Trade ${amount} to ${to}.`;
  if (ways[0] === 'coffer') return `Put ${amount} in the clan coffer.`;
  return '';
}

/** How a payment went, as a player or organiser reads it. */
export const VIA_LABEL = { trade: 'Traded', coffer: 'Clan coffer' };
export const viaWords = (via, payTo) =>
  (via === 'trade' ? (payTo ? `Traded to ${payTo}` : 'Traded') : via === 'coffer' ? 'Into the clan coffer' : null);

/**
 * Where one player stands, from their payment row (or none).
 *
 *   unpaid   nothing sent
 *   sent     proof handed in, an organiser has still to look
 *   refused  an organiser could not find it; `refused_note` says why
 *   paid     an organiser saw it arrive
 *
 * `label` is the player's wording, `admin` the organiser's.
 */
export function buyinState(payment) {
  const s = payment?.status;
  if (s === 'paid') return { key: 'paid', label: 'Paid', admin: 'Paid' };
  if (s === 'sent') return { key: 'sent', label: 'Waiting for a check', admin: 'To check' };
  if (s === 'refused') return { key: 'refused', label: 'Not received', admin: 'Sent back' };
  return { key: 'unpaid', label: 'Not paid yet', admin: 'Not paid' };
}

/**
 * What arrived against what was asked: positive is a donation, negative is
 * short, zero is exact. Null while nothing has been confirmed.
 */
export function difference(received, amount) {
  if (received === null || received === undefined || amount === null || amount === undefined) return null;
  return Number(received) - Number(amount);
}

/** "+5m donated", "3m short", "" -- for a difference. */
export function differenceWords(diff) {
  if (diff === null || diff === 0) return '';
  return diff > 0 ? `+${gp(diff)} donated` : `${gp(-diff)} short`;
}

/**
 * The organiser's totals for one event.
 *
 * `pot` is everything confirmed as arrived, donations included; `buyins` is
 * the part of it that was the buy-in itself (capped at the amount per player)
 * and `donated` the rest. A player who left after paying still counts: the
 * money is in the pot either way.
 */
export function buyinTotals(players = [], amount = 0) {
  const t = { players: 0, paid: 0, paidLeft: 0, sent: 0, refused: 0, unpaid: 0, pot: 0, buyins: 0, donated: 0, short: 0 };
  for (const p of players) {
    const key = buyinState(p.payment).key;
    const left = p.in_event === false;
    if (!left) t.players += 1;
    // "Paid" is "X of the Y in the event", so somebody who paid and left is
    // counted apart -- their money is still in the pot below.
    if (key === 'paid' && left) t.paidLeft += 1;
    else t[key] += 1;
    if (key === 'paid') {
      const got = Number(p.payment.received ?? 0);
      t.pot += got;
      t.buyins += Math.min(got, amount);
      const diff = got - amount;
      if (diff > 0) t.donated += diff;
      if (diff < 0) t.short += -diff;
    }
  }
  return t;
}

/**
 * The review list's filters, in order. A payment sent back sits under "Not
 * paid": it has not been, and the row itself says it was sent back.
 */
export const BUYIN_FILTERS = [
  ['sent', 'To check'],
  ['unpaid', 'Not paid'],
  ['paid', 'Paid'],
  ['all', 'All'],
];

/** How many players each filter holds. */
export function filterCounts(players = []) {
  return Object.fromEntries(BUYIN_FILTERS.map(([key]) => [key, players.filter((p) => inFilter(p, key)).length]));
}

/**
 * Which filter the review list opens on: the work, while there is any.
 * "To check" first, then whoever has not paid, then everybody.
 */
export function defaultFilter(totals) {
  if (totals.sent > 0) return 'sent';
  if (totals.unpaid + totals.refused > 0) return 'unpaid';
  return 'all';
}

/** Does one player belong under a filter? "Not paid" includes the sent-back. */
export function inFilter(player, filter) {
  if (filter === 'all') return true;
  const key = buyinState(player.payment).key;
  if (filter === 'unpaid') return key === 'unpaid' || key === 'refused';
  return key === filter;
}
