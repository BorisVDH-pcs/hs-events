import { useEffect, useState } from 'react';
import { useGameServer } from '../lib/gameServer.js';
import { awardsView } from '../lib/groupFun.js';
import { SectionTitle } from './Icon.jsx';

/**
 * Who deserves a mention once a game is over, whoever won it (game_awards).
 *
 * Draws nothing until there is something to draw: a game nobody finished a
 * tile in has no awards, and a failed read is not worth a red line under a
 * result. `refreshKey` is the newest feed line, because an organiser taking a
 * screenshot back after the end can move an award.
 */
export default function Awards({ gameId, refreshKey = null }) {
  const { gameAwards } = useGameServer();
  const [rows, setRows] = useState([]);
  useEffect(() => {
    let live = true;
    gameAwards(gameId).then((r) => { if (live) setRows(r ?? []); }).catch(() => {});
    return () => { live = false; };
  }, [gameId, refreshKey, gameAwards]);

  const { awards, heroes } = awardsView(rows);
  if (awards.length === 0) return null;

  return (
    <section className="card awards" aria-labelledby="awards-title">
      <h2 id="awards-title"><SectionTitle icon="award">Awards</SectionTitle></h2>
      <ul className="awards-list">
        {awards.map((a) => (
          <li key={a.key} className={a.mine ? 'mine' : ''}>
            <span className="award-icon" aria-hidden="true">{a.icon}</span>
            <div>
              <span className="award-title">{a.title}</span>
              <strong>{a.who}{a.mine && <span className="award-you"> · that’s you!</span>}</strong>
              <span className="muted">{a.detail}</span>
            </div>
          </li>
        ))}
      </ul>
      {heroes.length > 1 && (
        <>
          <h3>Hero of each team</h3>
          <ul className="awards-heroes">
            {heroes.map((h) => (
              <li key={h.teamId} className={h.mine ? 'mine' : ''}>
                <span className="muted">{h.team}</span>
                <strong>{h.who}</strong>
                <span className="muted">{h.detail}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
