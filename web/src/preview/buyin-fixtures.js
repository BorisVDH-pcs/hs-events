/**
 * Buy-in fixtures for the harnesses: one event's buy-in, the people in it, and
 * a spread of where each one stands -- the states the screens exist to tell
 * apart. Deliberately uneven, like the challenge entrants in admin-main.jsx: a
 * tidy fixture would hide exactly what the review list is for.
 */
import { BUYIN_URLS, buyinFixtures, cofferShot, tradeShot } from './stub-supabase.js';

const shotAt = (path, url) => { BUYIN_URLS[path] = url; return { id: path, storage_path: path, added_at: new Date().toISOString() }; };
const ago = (mins) => new Date(Date.now() - mins * 60000).toISOString();

export const BUYIN_SETUP = {
  amount: 250,
  pay_to: 'HS Bank',
  coffer: true,
  note: 'Pay before Friday 20:00. Short? Ask an organiser.',
  show_pot: true,
};

/**
 * `me` is the player screens' profile; `mine` is where they stand:
 * 'unpaid' | 'sent' | 'refused' | 'paid' | 'out' (not in the event yet).
 */
export function seedBuyins(gameId, { me = null, mine = 'unpaid', setup = BUYIN_SETUP } = {}) {
  buyinFixtures.me = me;
  buyinFixtures.setups[gameId] = { ...setup };

  const players = [
    { profile_id: 'p-zez', name: 'Zezima', rsn: 'Zezima', team: 'The Crimson Tide', in_event: true },
    { profile_id: 'p-hex', name: 'Hexis', rsn: 'Hexis', team: 'Wise Owls', in_event: true },
    { profile_id: 'p-faw', name: 'Fawkes', rsn: 'Fawkes Alt', team: 'The Crimson Tide', in_event: true },
    { profile_id: 'p-nex', name: 'Nexling', rsn: 'Nexling', team: null, in_event: true },
    { profile_id: 'p-ris', name: 'RisqueRaichu', rsn: 'RisqueRaichu', team: 'Wise Owls', in_event: true },
    { profile_id: 'p-jas', name: 'Jashin', rsn: 'Jashin', team: 'The Crimson Tide', in_event: true },
    { profile_id: 'p-pac', name: 'Packard', rsn: 'Packard', team: null, in_event: false },
  ];
  if (me && mine !== 'out') players.unshift({ profile_id: me, name: 'You', rsn: 'You', team: 'The Crimson Tide', in_event: true });
  buyinFixtures.players[gameId] = players;

  const P = `buyin/${gameId}`;
  const payments = {
    // Sent, with a donation on top: the first one to check.
    'p-zez': {
      status: 'sent', paid_via: 'trade', claimed: 300, received: null, note: '5m extra for the pot',
      refused_note: null, sent_at: ago(42), checked_by_name: null, recorded: false,
      shots: [shotAt(`${P}/p-zez/1.webp`, tradeShot('HS Bank', 30))],
    },
    // Sent into the coffer, in two goes.
    'p-ris': {
      status: 'sent', paid_via: 'coffer', claimed: 250, received: null, note: null,
      refused_note: null, sent_at: ago(18), checked_by_name: null, recorded: false,
      shots: [shotAt(`${P}/p-ris/1.webp`, cofferShot(15)), shotAt(`${P}/p-ris/2.webp`, cofferShot(10))],
    },
    // Paid exactly.
    'p-hex': {
      status: 'paid', paid_via: 'coffer', claimed: 250, received: 250, note: null,
      refused_note: null, sent_at: ago(600), checked_by_name: 'Boris', recorded: false,
      shots: [shotAt(`${P}/p-hex/1.webp`, cofferShot(25))],
    },
    // Paid in person, recorded by an organiser, with a donation.
    'p-faw': {
      status: 'paid', paid_via: 'trade', claimed: null, received: 500, note: null,
      refused_note: null, sent_at: null, checked_by_name: 'Boris', recorded: true, shots: [],
    },
    // Sent back.
    'p-jas': {
      status: 'refused', paid_via: 'trade', claimed: 250, received: null, note: null,
      refused_note: 'The trade screen is cut off — I cannot see the amount',
      sent_at: ago(300), checked_by_name: 'Boris', recorded: false,
      shots: [shotAt(`${P}/p-jas/1.webp`, tradeShot('HS Bank', 25))],
    },
    // Left after paying: still in the pot, still on the list.
    'p-pac': {
      status: 'paid', paid_via: 'trade', claimed: 250, received: 250, note: null,
      refused_note: null, sent_at: ago(2000), checked_by_name: 'Boris', recorded: false,
      shots: [shotAt(`${P}/p-pac/1.webp`, tradeShot('HS Bank', 25))],
    },
  };

  if (me) {
    const mineRow = {
      sent: {
        status: 'sent', paid_via: 'trade', claimed: 300, received: null, note: null,
        refused_note: null, sent_at: ago(5), checked_by_name: null, recorded: false,
        shots: [shotAt(`${P}/me/1.webp`, tradeShot('HS Bank', 30))],
      },
      refused: {
        status: 'refused', paid_via: 'coffer', claimed: 250, received: null, note: null,
        refused_note: 'Nothing in the coffer log from you yet — check the amount',
        sent_at: ago(90), checked_by_name: 'Boris', recorded: false,
        shots: [shotAt(`${P}/me/1.webp`, cofferShot(2.5))],
      },
      paid: {
        status: 'paid', paid_via: 'trade', claimed: 300, received: 300, note: null,
        refused_note: null, sent_at: ago(240), checked_by_name: 'Boris', recorded: false,
        shots: [shotAt(`${P}/me/1.webp`, tradeShot('HS Bank', 30))],
      },
    }[mine];
    if (mineRow) payments[me] = mineRow;
  }

  buyinFixtures.payments[gameId] = payments;
}
