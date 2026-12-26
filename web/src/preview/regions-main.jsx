/**
 * Region Bingo harness. Open /preview-regions.html on `npm run preview:evidence`.
 *
 * The organiser's practice game (components/regions/RegionsPractice.jsx) with a
 * choice of teams on its bar, and nothing around it. The simulation behind it is
 * lib/regionsPractice.js. "Show before start" is what the screen is before the
 * organiser starts the game, which a practice game never is.
 */
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import RegionsGame from '../components/regions/RegionsGame.jsx';
import RegionsPractice from '../components/regions/RegionsPractice.jsx';
import Wordmark from '../components/Wordmark.jsx';
import { REGIONS, fromServer } from '../lib/regions.js';
import { createPractice } from '../lib/regionsPractice.js';
import '../styles.css';
import '../admin.css';
import '../player.css';
import '../seasons.css';
import '../lib/season.js';

function BeforeStart() {
  const [{ game, teams, me }] = useState(() => createPractice({ stage: 'start' }));
  const view = fromServer({
    tiles: [],
    regions: {
      threshold: game.region_threshold, is_captain: true, needs_start: true, picks: 0,
      regions: REGIONS.map((r) => ({ key: r.key, opened: false })), worth: {},
    },
  });
  return (
    <RegionsGame
      game={{ ...game, status: 'placement', starts_at: new Date(Date.now() + 3 * 3600000).toISOString() }}
      teams={teams} myTeamId={me} myRole="captain" view={view}
      standings={[]} events={[]} evidence={[]} actions={{}} onRefresh={() => {}}
    />
  );
}

function Harness() {
  const [prep, setPrep] = useState(false);
  return (
    <main className="app game-app">
      <header className="top"><Wordmark mode="regions" /></header>
      <div className="tabs">
        <button onClick={() => setPrep((p) => !p)}>{prep ? 'Show running game' : 'Show before start'}</button>
      </div>
      {prep ? <BeforeStart /> : <RegionsPractice teams />}
    </main>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);
