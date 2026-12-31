/**
 * The whole App, against stubs. Open /preview-app.html on
 * `npm run preview:evidence`.
 *
 * WHY THIS EXISTS. Every other harness renders one component. Nothing
 * rendered App itself, so nothing in this repo ever executed its body -- and
 * on 2026-10-25 a `const` read twelve lines above its own declaration went to
 * production as "Cannot access 'V' before initialization", which is a
 * temporal dead zone error that a build cannot catch and a unit test on a
 * helper cannot reach. It took the whole site down, signed-out visitors
 * included, because the line sat above App's `if (!session)` return.
 *
 * So this is the smoke test: does App render at all. It is not a test of the
 * app's behaviour -- the data is canned and most actions refuse -- and it
 * proves nothing about the database. It answers the one question none of the
 * other harnesses could: does the component body run.
 */
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../App.jsx';
import { dinkDemoFixtures, preview, previewGames, previewSignups } from './stub-supabase.js';
import { previewBoardGames, tableFixtures } from './stub-admin.js';
import { seedBuyins } from './buyin-fixtures.js';
import { seedRunningGames } from './play-fixtures.js';
import { seedPlayers } from './players-fixtures.js';
import '../styles.css';
import '../admin.css';
import '../player.css';
import '../seasons.css';
import '../lib/season.js';

const SESSION = {
  user: {
    id: '00000000-0000-4000-8000-000000000001',
    user_metadata: { display_name: 'Zezima' },
  },
};

const ago = (days) => new Date(Date.now() - days * 86400000).toISOString();

previewGames.rows = [
  { game_id: 'g5', name: 'Slayer Week 44', status: 'active', created_at: ago(3), joined: true },
  { game_id: 'g6', name: 'Clues Week 45', status: 'setup', created_at: ago(0), joined: false },
  { game_id: 'g9', name: 'Clues Week 40', status: 'finished', created_at: ago(35), joined: true },
];

// One board event open for sign-ups and one already signed up for, so Home
// draws a card in each place -- "Open to join" below, and the list above it --
// and either one opens on the screen that carries the button.
previewSignups.rows = [
  {
    game_id: previewBoardGames.bingo, name: 'Clan Bingo — Autumn',
    mode: 'bingo', status: 'setup',
    starts_at: null, created_at: ago(1), signups: 11, joined: false,
  },
  {
    game_id: previewBoardGames.snakes, name: 'Snakes and Ladders — Winter',
    mode: 'snakes', status: 'setup',
    starts_at: null, created_at: ago(2), signups: 6, joined: true,
  },
];

// `?dink=new|going|problem|done`: the Dink demo, open to this player at that point.
const dinkAt = new URLSearchParams(window.location.search).get('dink');
if (dinkAt) {
  const drop = (id, items, source, gp, problem = null, rsn = 'Zezima') =>
    ({ id, at: new Date(Date.now() - (9 - id) * 120000).toISOString(), items, source, gp, problem, rsn });
  const cow = 'Cowhide, Raw beef, Bones';
  const going = [
    drop(4, 'Raw chicken, Bones', 'Chicken', 56), drop(3, cow, 'Cow', 183), drop(2, cow, 'Cow', 183, 'no_screenshot'),
  ];
  dinkDemoFixtures.state = {
    allowed: true, open_to_all: false, started: true, done: dinkAt === 'done', names: ['Zezima'],
    link: dinkAt === 'new' ? null : { used_at: ago(0) },
    ...(dinkAt === 'new' ? { drops: 0, cowhides: 0, chickens: 0, gp: 0 }
      : dinkAt === 'done' ? { drops: 9, cowhides: 6, chickens: 3, gp: 1266 }
        : { drops: 2, cowhides: 1, chickens: 1, gp: 239 }),
    arrived: dinkAt === 'new' ? []
      : dinkAt === 'problem' ? [drop(5, cow, 'Cow', 183, 'unknown_name', 'Zezima Alt'), ...going] : going,
  };
  dinkDemoFixtures.ready = [
    ['ready', 4], ['problem', 1, 'no_screenshot'], ['none', 0], ['link', 0], ['going', 3], ['waiting', 0],
  ].map(([state, done, problem = null], i) => ({ id: `r${i}`, name: `Player ${i + 1}`, state, done, problem }));
}

/*
 * `?buyin=1` puts a 25m buy-in on both board events: the bingo not signed up
 * for yet, and the snakes already signed up for. Neither has started. Sign up
 * for the bingo, as a player, and the line above the waiting room should turn
 * into the button that pays it there and then.
 */
if (new URLSearchParams(window.location.search).get('buyin')) {
  seedBuyins(previewBoardGames.bingo, { me: SESSION.user.id, mine: 'out' });
  seedBuyins(previewBoardGames.snakes, { me: SESSION.user.id, mine: 'unpaid' });
}

/*
 * `?play=1` signs in as a player with one running game of every mode, each on
 * a team with a little done, so a player's header, the bar at the bottom of a
 * phone and the three pages of a game can be looked at in the real App.
 */
const PLAY = new URLSearchParams(window.location.search).get('play') === '1';
if (PLAY) seedRunningGames();

// Made-up players for the record, the Hall of fame and the player pages.
seedPlayers(SESSION.user);

function Harness() {
  const [signedIn, setSignedIn] = useState(true);
  // An organiser lands on the console, which is the screen with NO rail --
  // and therefore the one that breaks differently from every other. It was
  // squeezed into the rail's 210px column for a day because nothing here
  // could render it.
  const [admin, setAdmin] = useState(!PLAY);

  preview.session = signedIn ? SESSION : null;
  tableFixtures.profiles = [{ id: SESSION.user.id, is_admin: admin }];

  return (
    <>
      <div className="harness-bar">
        <button className="link" onClick={() => setSignedIn((v) => !v)}>
          {signedIn ? 'Signed in — sign out' : 'Signed out — sign in'}
        </button>
        <button className="link" onClick={() => setAdmin((v) => !v)}>
          {admin ? 'As organiser' : 'As player'}
        </button>
      </div>
      <App key={`${signedIn}-${admin}`} />
    </>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode><Harness /></StrictMode>
);
