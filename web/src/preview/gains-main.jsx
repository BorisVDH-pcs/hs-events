/**
 * The XP and EHB tabs in the standings of a Region Bingo, on made-up teams and numbers.
 * Open /preview-gains.html on `npm run preview:evidence`.
 */
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import RegionsGame from '../components/regions/RegionsGame.jsx';
import PlayerBar from '../components/PlayerBar.jsx';
import Wordmark from '../components/Wordmark.jsx';
import { PlayerViewContext } from '../lib/playerView.js';
import { REGIONS, fromServer } from '../lib/regions.js';
import { createPractice } from '../lib/regionsPractice.js';
import '../styles.css';
import '../admin.css';
import '../player.css';

const GAINED = [[48_213_400, 212.4], [61_902_750, 187.9], [39_480_120, 246.3], [22_715_300, 98.6]];
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();

function Page() {
  const [{ game, teams, me }] = useState(() => createPractice({ stage: 'start' }));
  const [view] = useState(() => fromServer({
    tiles: [],
    regions: {
      threshold: 50, is_captain: false, needs_start: false, picks: 0, worth: {},
      gains: {
        read_at: ago(12), metrics: ['overall', 'ehb'],
        teams: teams.map((t, i) => ({ team_id: t.id, overall: GAINED[i][0], ehb: GAINED[i][1] })),
      },
      regions: REGIONS.map((r, i) => (i ? { key: r.key, opened: false }
        : { key: r.key, opened: true, opened_at: ago(300), points: 2, need: 3, total: 6, tiles: 3 })),
    },
  }));
  const [page, setPage] = useState('board');
  return (
    <main className="app game-app" data-view={page}>
      <header className="top"><Wordmark mode="regions" /></header>
      <p className="muted">Test page with made-up teams and numbers. Choose Points, XP or EHB under Standings.</p>
      <PlayerViewContext.Provider value={{ showBoard: () => setPage('board'), openGuide: null }}>
      <RegionsGame
        game={{ ...game, status: 'active' }} teams={teams} myTeamId={me} myRole="member" view={view}
        standings={teams.map((t, i) => ({ team_id: t.id, team_name: t.name, slot: t.slot ?? i + 1, place: i + 1, points: 17 - 5 * i, regions_open: [], picks: 0 }))}
        events={[]} evidence={[]} actions={{ openTile: async () => 'c', settle: async () => {} }} onRefresh={() => {}}
      />
      </PlayerViewContext.Provider>
      <PlayerBar on={page} hasGame hasViews onHome={() => {}} onPlayers={() => {}} onView={setPage} />
    </main>
  );
}

createRoot(document.getElementById('root')).render(<StrictMode><Page /></StrictMode>);
