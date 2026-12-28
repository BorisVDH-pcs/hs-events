import { Suspense, useEffect, useMemo, useState } from 'react';
import { useGameServer } from '../lib/gameServer.js';
import { awardsHeld, awardsView, inShowOrder, markAwardsSeen, showNames } from '../lib/groupFun.js';
import part from './part.jsx';
import TileIcon from './TileIcon.jsx';
import './fun/show.css';
import { SectionTitle } from './Icon.jsx';

const AwardsShow = part(() => import('./fun/AwardsShow.jsx'));

/**
 * Who deserves a mention once a game is over, whoever won it (game_awards).
 *
 * Draws nothing until there is something to draw: a game nobody finished a
 * tile in has no awards, and a failed read is not worth a red line under a
 * result. `refreshKey` is the newest feed line, because an organiser taking a
 * screenshot back after the end can move an award.
 *
 * They are told in a show first (fun/AwardsShow.jsx), which the player starts;
 * the list stays shut until then, so that it gives nothing away.
 *
 *   winner   the winning team's name, if any team won
 *   podium   rows for the Podium the show ends on, if the game has one
 */
export default function Awards({ game, refreshKey = null, winner = null, podium = [] }) {
  const gameId = game.id;
  const { gameAwards } = useGameServer();
  const [rows, setRows] = useState([]);
  useEffect(() => {
    let live = true;
    gameAwards(gameId).then((r) => { if (live) setRows(r ?? []); }).catch(() => {});
    return () => { live = false; };
  }, [gameId, refreshKey, gameAwards]);

  const [held, setHeld] = useState(() => awardsHeld(gameId, game.ended_at));
  const [playing, setPlaying] = useState(false);
  useEffect(() => { setHeld(awardsHeld(gameId, game.ended_at)); setPlaying(false); }, [gameId, game.ended_at]);
  const open = () => { markAwardsSeen(gameId); setHeld(false); setPlaying(false); };

  const { awards, heroes } = useMemo(() => awardsView(rows), [rows]);
  const told = useMemo(() => inShowOrder(awards), [awards]);
  const names = useMemo(() => showNames(rows), [rows]);
  if (awards.length === 0) return null;

  const show = playing && (
    <Suspense fallback={null}>
      <AwardsShow
        title={game.name} awards={told} heroes={heroes} names={names} podium={podium}
        headline={winner ? `${winner} wins!` : 'That was the event!'} onDone={open}
      />
    </Suspense>
  );

  if (held) {
    return (
      <section className="card awards-tease" aria-label="Awards">
        <span aria-hidden="true"><TileIcon slug="onyx" fallback="🏅" /></span>
        <div>
          <strong>The awards are in</strong>
          <small>
            {awards.length} {awards.length === 1 ? 'award' : 'awards'}{heroes.length > 1 && ' and a hero for every team'}
          </small>
        </div>
        <button type="button" onClick={() => setPlaying(true)}>Watch the show</button>
        <button type="button" className="ghost" onClick={open}>Show the list</button>
        {show}
      </section>
    );
  }

  return (
    <section className="card awards" aria-labelledby="awards-title">
      <div className="awards-head">
        <h2 id="awards-title"><SectionTitle icon="award">Awards</SectionTitle></h2>
        <button type="button" className="ghost" onClick={() => setPlaying(true)}>Watch the show</button>
      </div>
      {show}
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
