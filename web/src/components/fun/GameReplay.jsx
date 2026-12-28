import { useEffect, useMemo, useRef, useState } from 'react';
import { markReplaySeen, replaySeen } from '../../lib/regionReplay.js';
import { markerColor } from '../../lib/snakes.js';
import { useGameServer } from '../../lib/gameServer.js';
import Fireworks from './Fireworks.jsx';
import Podium from '../Podium.jsx';
import { SectionTitle } from '../Icon.jsx';
import '../regions/moments.css';
import './replay.css';

const FIRST_MS = 1100;

/**
 * The replay of a finished game, read once it is over: { frames, seen, holding,
 * onSeen }. `holding` is true until this browser has seen it to the end (or
 * skipped it, or there is none), for whatever would give the winner away.
 *
 *   types       the lines of the feed it is made from
 *   build       (events) => frames, from lib/gameReplay.js
 *   refreshKey  the newest feed line: a screenshot taken back after the end
 *               changes the replay
 */
export function useGameReplay({ game, types, build, refreshKey }) {
  const { replayEvents } = useGameServer();
  const finished = game.status === 'finished';
  const [events, setEvents] = useState(null);
  const [seen, setSeen] = useState(() => replaySeen(game.id));
  const kinds = types.join();
  const make = useRef(build);
  make.current = build;

  useEffect(() => { setSeen(replaySeen(game.id)); setEvents(null); }, [game.id, finished]);
  useEffect(() => {
    if (!finished) return undefined;
    let live = true;
    // No replay is no reason for a red line: the result shows as it always did.
    replayEvents(game.id, kinds.split(',')).then((r) => { if (live) setEvents(r ?? []); }).catch(() => { if (live) setEvents([]); });
    return () => { live = false; };
  }, [game.id, finished, refreshKey, kinds, replayEvents]);

  const frames = useMemo(() => (finished && events ? make.current(events) : []), [events, finished]);
  return {
    frames,
    seen,
    holding: finished && !seen && (events === null || frames.length > 0),
    onSeen: () => { markReplaySeen(game.id); setSeen(true); },
  };
}

/**
 * A finished game in some twenty seconds: the board as it went, with the teams
 * racing beside it, and then the podium. It plays by itself the first time,
 * and after that waits on the podium for "Watch the replay".
 *
 *   points   (frame, team id) => what the race goes by
 *   shown    (frame, team id) => the same in words
 *   top      the longest bar
 *   winner   the team that won: its fireworks go off when the replay gets there
 *   podium   rows for Podium
 *   news     (frame) => { teamId, text } | null, the line under the board
 *   children (frame, over) => the board
 */
export default function GameReplay({ replay, teams, myTeamId, points, shown, top, podium, winner = null, news, children }) {
  const { frames, seen, onSeen } = replay;
  const [n, setN] = useState(() => (seen ? frames.length : 0));
  const [playing, setPlaying] = useState(!seen);
  const over = n >= frames.length;
  const told = useRef(onSeen);
  told.current = onSeen;
  const card = useRef(null);

  // The game ended while somebody was further down the page.
  useEffect(() => {
    if (!seen && window.scrollY > 0) card.current.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Once: the first time this browser gets to the end.
  const [party, setParty] = useState(false);
  const first = useRef(!seen);
  useEffect(() => {
    if (!over) return;
    if (first.current) { first.current = false; setParty(true); }
    told.current();
  }, [over]);
  useEffect(() => {
    if (!playing || over) return undefined;
    const id = setTimeout(() => setN((x) => x + 1), n === 0 ? FIRST_MS : frames[n - 1].ms);
    return () => clearTimeout(id);
  }, [n, playing, over, frames]);

  const now = n > 0 ? frames[Math.min(n, frames.length) - 1] : null;
  const has = (id) => (now ? points(now, id) ?? 0 : 0);
  const order = [...teams].sort((a, b) => has(b.id) - has(a.id) || a.slot - b.slot).map((t) => t.id);
  const line = over || !now ? null : news(now);
  const who = line && teams.find((t) => t.id === line.teamId);

  return (
    <section ref={card} className="card replay game-replay" aria-label="Replay of the game">
      {party && winner && (
        <Fireworks name={winner.name} color={markerColor(winner.slot)} mine={winner.id === myTeamId} onDone={() => setParty(false)} />
      )}
      <div className="replay-head">
        <h2><SectionTitle icon="standings">{over ? 'Final result' : 'How it went'}</SectionTitle></h2>
        {!over && <span className="replay-day">Day {now?.day ?? 1}</span>}
        <span className="replay-buttons">
          {over ? (
            <button type="button" className="ghost" onClick={() => { setN(0); setPlaying(true); }}>Watch the replay</button>
          ) : (
            <>
              <button type="button" className="ghost" onClick={() => setPlaying((p) => !p)}>{playing ? 'Pause' : 'Play'}</button>
              <button type="button" className="ghost" onClick={() => setN(frames.length)}>Skip</button>
            </>
          )}
        </span>
      </div>
      <div className="replay-body">
        <div className="replay-map">
          {children(now, over)}
          <p className="replay-news">
            {who && <><i className="regions-team-swatch" style={{ background: markerColor(who.slot) }} aria-hidden="true" /><strong>{who.name}</strong> {line.text}</>}
          </p>
        </div>
        {over ? <Podium empty="–" rows={podium} /> : (
          <ol className="replay-race" style={{ '--n': teams.length }}>
            {teams.map((t) => (
              <li key={t.id} className={t.id === myTeamId ? 'mine' : ''} style={{ '--row': order.indexOf(t.id) }}>
                <span className="team">{t.name}</span>
                <span className="points">{shown(now, t.id)}</span>
                <span className="bar" style={{ width: `${(100 * has(t.id)) / Math.max(1, top)}%`, background: markerColor(t.slot) }} />
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
