import { useEffect, useMemo, useRef, useState } from 'react';
import { useGameServer } from '../../lib/gameServer.js';
import {
  markReplaySeen, openedBy, replayFrames, replaySeen,
} from '../../lib/regionReplay.js';
import { REGIONS, pts, regionByKey } from '../../lib/regions.js';
import { markerColor } from '../../lib/snakes.js';
import Fireworks from '../fun/Fireworks.jsx';
import Podium from '../Podium.jsx';
import { SectionTitle } from '../Icon.jsx';
import RegionMap from './RegionMap.jsx';
import './moments.css';

const FIRST_MS = 900;
const KEYS = REGIONS.map((r) => r.key);
const nothing = () => {};
const noWords = () => ({ sub: null, words: '' });

/**
 * The replay of a finished game, read once it is over: { frames, holding }.
 * `holding` is true until this browser has seen it to the end (or skipped it,
 * or there is none), for whatever would give the winner away.
 *
 *   refreshKey  the newest feed line: a screenshot taken back after the end
 *               changes the replay
 */
export function useReplay({ game, refreshKey }) {
  const { regionsReplay } = useGameServer();
  const finished = game.status === 'finished';
  const [rows, setRows] = useState(null);
  const [seen, setSeen] = useState(() => replaySeen(game.id));

  useEffect(() => { setSeen(replaySeen(game.id)); setRows(null); }, [game.id, finished]);
  useEffect(() => {
    if (!finished) return undefined;
    let live = true;
    // No replay is no reason for a red line: the result shows as it always did.
    regionsReplay(game.id).then((r) => { if (live) setRows(r ?? []); }).catch(() => { if (live) setRows([]); });
    return () => { live = false; };
  }, [game.id, finished, refreshKey, regionsReplay]);

  const frames = useMemo(() => (finished ? replayFrames(rows, game.started_at) : []), [rows, finished, game.started_at]);
  return {
    frames,
    seen,
    holding: finished && !seen && (rows === null || frames.length > 0),
    onSeen: () => { markReplaySeen(game.id); setSeen(true); },
  };
}

/**
 * The finished game in some twenty seconds: every team's regions, secret until
 * now, come out on the map one by one while the scores race, and then the
 * podium. It plays by itself the first time, with fireworks for the winner at
 * its end, and after that waits on the podium for "Watch the replay".
 * `passive` is the region every team had from the start: lit all along, no news.
 */
export default function RegionReplay({ replay, teams, standings, passive = null, myTeamId, winner = null }) {
  const { frames, seen, onSeen } = replay;
  const [n, setN] = useState(() => (seen ? frames.length : 0));
  const [playing, setPlaying] = useState(!seen);
  const over = n >= frames.length;
  const told = useRef(onSeen);
  told.current = onSeen;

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
  const news = over ? null : now?.opened ?? null;
  const team = news && teams.find((t) => t.id === news.teamId);

  // The map is the dear part to draw, so it is drawn again only when a region
  // comes out, not for every point scored.
  const openings = useMemo(() => frames.slice(0, n).filter((f) => f.opened).length, [frames, n]);
  const lastOpening = useMemo(() => {
    let left = openings;
    return left === 0 ? 0 : frames.findIndex((f) => f.opened && (left -= 1) === 0) + 1;
  }, [frames, openings]);
  const map = useMemo(() => {
    const presence = openedBy(frames, lastOpening, teams, KEYS);
    if (passive) presence.set(passive, teams);
    const ping = lastOpening > 0 && !over ? frames[lastOpening - 1].opened : null;
    return (
      <RegionMap
        view={{
          regions: new Map(REGIONS.map((r, i) => [r.key, {
            ...r, sort: i + 1, opened: presence.get(r.key).length > 0, tiles: [], total: null,
          }])),
        }}
        presence={presence} selected={null} onSelect={nothing} finished still describe={noWords}
        ping={ping && { key: ping.region, id: lastOpening, color: markerColor(teams.find((t) => t.id === ping.teamId)?.slot) }}
        aside={<TeamKey teams={teams} />}
      />
    );
  }, [frames, lastOpening, teams, over, passive]);

  const points = (id) => now?.points[id] ?? 0;
  const top = Math.max(1, ...standings.map((s) => s.points ?? 0));
  const order = [...teams].sort((a, b) => points(b.id) - points(a.id) || a.slot - b.slot).map((t) => t.id);

  return (
    <section className="card replay" aria-label="Replay of the game">
      {party && winner && (
        <Fireworks name={winner.name} color={markerColor(winner.slot)} mine={winner.id === myTeamId} onDone={() => setParty(false)} />
      )}
      <div className="replay-head">
        <h2><SectionTitle icon="standings">{over ? 'Final result' : 'How it went'}</SectionTitle></h2>
        {!over && <span className="replay-day">Day {now?.day ?? 1}</span>}
        <span className="replay-buttons">
          {over ? (
            <button type="button" className="ghost" onClick={() => { setN(0); setPlaying(true); }}>
              Watch the replay
            </button>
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
          {map}
          <p className="replay-news">
            {team && <><i className="regions-team-swatch" style={{ background: markerColor(team.slot) }} aria-hidden="true" /><strong>{team.name}</strong> opened {regionByKey.get(news.region)?.name}</>}
          </p>
        </div>
        {over ? (
          <Podium
            empty="–"
            rows={podiumRows(standings, myTeamId)}
          />
        ) : (
          <ol className="replay-race" style={{ '--n': teams.length }}>
            {teams.map((t) => (
              <li key={t.id} className={t.id === myTeamId ? 'mine' : ''} style={{ '--row': order.indexOf(t.id) }}>
                <span className="team">{t.name}</span>
                <span className="points">{points(t.id)}</span>
                <span className="bar" style={{ width: `${(100 * points(t.id)) / top}%`, background: markerColor(t.slot) }} />
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}

/** The first three, for Podium. */
export const podiumRows = (standings, myTeamId) => standings.filter((s) => s.points > 0).slice(0, 3).map((s) => ({
  s: { place: s.place, name: s.team_name },
  shown: pts(s.points),
  aside: `${(s.regions_open ?? []).length} ${(s.regions_open ?? []).length === 1 ? 'region' : 'regions'}`,
  mine: s.team_id === myTeamId,
}));

/** Whose dot is whose, beside the western part of the map on a phone. */
function TeamKey({ teams }) {
  return (
    <>
      <h4>Teams</h4>
      {teams.map((t) => (
        <p key={t.id}>
          <i className="regions-team-swatch" style={{ background: markerColor(t.slot) }} aria-hidden="true" />{t.name}
        </p>
      ))}
    </>
  );
}
