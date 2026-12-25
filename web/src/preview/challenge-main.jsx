/**
 * The player's challenge screen. Open /preview-challenge.html on
 * `npm run preview:evidence`.
 *
 * WHY THIS EXISTS. The evidence half of a challenge -- the start shots, the
 * finish shots and the declared figure -- was the one screen in this repo
 * with no harness at all, so the only way to look at it was to join a real
 * event on a real project and start pasting links. That is why it drifted:
 * nobody saw it.
 *
 * The REAL ChallengeGame against challengeFixtures, so adding a shot and
 * changing the number both stick. State lasts until a reload.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import ChallengeGame from '../components/challenge/ChallengeGame.jsx';
import BuyIn from '../components/BuyIn.jsx';
import { seedBuyins } from './buyin-fixtures.js';
import { previewGames, challengeFixtures, accountFixtures } from './stub-supabase.js';
import { evidenceHandlers } from './stub-evidence.js';
import { RAIDS } from '../lib/challenge.js';
import '../styles.css';
import '../admin.css';
import '../player.css';
import '../seasons.css';
import '../lib/season.js';

const GAME_ID = 'c1';

/*
 * Which half of the event to draw: `?phase=open` for the screen a player sees
 * before it starts, anything else for the one they play it on.
 *
 * The harness only ever drew a running event, which is how the sign-up screen
 * went years without anybody looking at it -- it was the one state you could
 * not reach here, so it was the one state that was never designed.
 */
const PHASE = new URLSearchParams(window.location.search).get('phase');
const OPEN = PHASE === 'open';
const HANDING_IN = PHASE === 'handin';

/*
 * Which ranking to draw: `?ladder=solo` for a solo event with you fifth -- the
 * podium full and you in the list under it -- and `?ladder=zero` for one
 * where nobody has scored yet. Anything else is the team ladder below.
 */
const LADDER = new URLSearchParams(window.location.search).get('ladder');
const ME = '00000000-0000-4000-8000-000000000001';

/*
 * `?who=all` for an event that counts every account, with two behind the
 * entry; `?who=broken` for a name Wise Old Man never found, which is the one
 * case the "Playing as" line must not fold away.
 */
const WHO = new URLSearchParams(window.location.search).get('who');
if (WHO === 'all') {
  challengeFixtures.entryAccounts = [
    { rsn: 'Zezima', wom_gained: 184, wom_found: true, wom_added: true },
    { rsn: 'Zezima Alt', wom_gained: 0, wom_found: true, wom_added: true },
  ];
}

// An event scored on the hiscores with a declared figure beside it, which is
// the shape that shows every part of the screen at once: the WOM reading, the
// number the player types, and both sets of shots behind it.
// `?raids=two` for Theatre of Blood and its Hard Mode counted together, and
// `?raids=all` for every raid: an event that counts a list (20261207120000).
const RAID_LIST = {
  two: ['theatre_of_blood', 'theatre_of_blood_hard_mode'],
  all: RAIDS,
}[new URLSearchParams(window.location.search).get('raids')];

previewGames.rows = [{
  game_id: GAME_ID,
  solo: LADDER === 'solo' || LADDER === 'zero',
  ranked_by: RAID_LIST ? 'wom' : 'declared',
  wom_metric: RAID_LIST?.[0] ?? 'zulrah',
  wom_metrics: RAID_LIST ?? ['zulrah'],
  declared_label: 'Loot value',
  declared_unit: 'gp',
  all_accounts: WHO === 'all',
  entrants: OPEN ? 3 : 7,
}];

// A competition behind it, which is the normal case for a hiscores event and
// the one the harness never drew: with this left null the link to Wise Old Man
// never rendered here, so nobody ever saw how it was presented.
challengeFixtures.womId = 162883;

accountFixtures.push(
  { id: 'a1', rsn: 'Zezima', is_primary: true, wom_found: true },
  { id: 'a2', rsn: 'Zezima Alt', is_primary: false, wom_found: true },
);

// Mid-event: a figure already sent in, one start shot up, nothing from the
// finish yet. The lopsided case is the useful one -- it is what the screen
// looks like for most of the week it is open.
challengeFixtures.entry = OPEN ? null : {
  id: 'e1',
  // What ChallengeGame builds the upload path from, so the harness exercises
  // the same `challenge/{game}/{entry}/` shape the bucket policy checks.
  entry_id: 'e1',
  team_id: 't1',
  rsn: 'Zezima',
  declared: 2500,
  verified: false,
  altered: false,
  wom_gained: 184,
  wom_found: WHO !== 'broken',
  evidence: [
    { id: 'shot-0', phase: 'start', url: 'https://i.imgur.com/start.png', note: 'Bank before' },
  ],
};

// This event runs in teams, so challenge_standings answers a team ladder: one
// row per team, with the entrants behind each number. These rows were people
// with entry ids -- the solo shape -- which is why the ladder in this harness
// could never draw the row that is yours, the one thing a player looks for.
// The Crimson Tide is in the middle on purpose: first and yours are two
// different marks and they should be seen apart.
challengeFixtures.standings = [
  { place: 1, name: 'Wise Old Men', team_id: 't2', declared: 4100, wom_gained: 301, entrants: 1 },
  { place: 2, name: 'The Crimson Tide', team_id: 't1', declared: 2500, wom_gained: 184, entrants: 2 },
  { place: 3, name: 'Varrock Vanguard', team_id: 't3', declared: 900, wom_gained: 77, entrants: 3 },
];

const SOLO_NAMES = ['Gunnarican', 'RisqueRaichu', 'Jashin', 'Themikkel', 'Zezima', 'Sub', 'Lynx Titan', 'B0aty'];
if (LADDER === 'solo') {
  const loot = [6120, 4380, 3950, 2710, 2500, 1340, 610, 0];
  const kills = [402, 288, 260, 190, 184, 97, 41, 0];
  challengeFixtures.standings = SOLO_NAMES.map((name, i) => ({
    place: i + 1, name, declared: loot[i], wom_gained: kills[i],
    profile_id: name === 'Zezima' ? ME : `p${i}`,
  }));
} else if (LADDER === 'zero') {
  challengeFixtures.standings = SOLO_NAMES.slice(0, 6).map((name, i) => ({
    place: i + 1, name, declared: 0, wom_gained: 0,
    profile_id: name === 'Zezima' ? ME : `p${i}`,
  }));
}

/*
 * A dropped picture lands here.
 *
 * The stub's uploadChallengeShot has already made an object URL for the file
 * under the path the real one would have used; this is the row that points at
 * it. Shot zero stays a pasted link on purpose, so the screen is drawn with
 * one of each -- which is exactly what a half-finished event will hold.
 */
let shots = 1;
evidenceHandlers.addChallengeShot = ({ phase, storage_path, note }) => {
  const entry = challengeFixtures.entry;
  challengeFixtures.entry = {
    ...entry,
    evidence: [...(entry.evidence ?? []),
               { id: `shot-${shots++}`, phase, storage_path, note }],
  };
};

const GAME = OPEN ? {
  id: GAME_ID,
  name: 'BOTW — Zulrah',
  status: 'setup',
  starts_at: new Date(Date.now() + 2 * 86400000 + 4 * 3600000).toISOString(),
} : {
  id: GAME_ID,
  name: 'BOTW — Zulrah',
  status: 'active',
  // `?phase=handin`: over, and the last numbers may still come in.
  ends_at: new Date(Date.now() + (HANDING_IN ? -4 * 60000 : 3 * 86400000)).toISOString(),
};

/*
 * The buy-in line above the game: `?buyin=unpaid|sent|refused|paid|out`.
 * Without the parameter there is none, which is the screen as it was.
 */
const BUYIN = new URLSearchParams(window.location.search).get('buyin');
if (BUYIN) seedBuyins(GAME_ID, { me: ME, mine: BUYIN });

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <main className={OPEN ? 'app game-app waiting-app' : 'app'}>
      {BUYIN && <BuyIn gameId={GAME_ID} profileId={ME} status={GAME.status} />}
      <ChallengeGame
        game={GAME}
        teams={[{ id: 't1', name: 'The Crimson Tide' }]}
        events={[]}
        profileId={ME}
      />
    </main>
  </StrictMode>
);
