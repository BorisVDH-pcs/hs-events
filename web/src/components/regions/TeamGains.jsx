import { useMemo } from 'react';
import { regionWomUrl } from '../../lib/challenge.js';
import { gainsTables, readAgo } from '../../lib/teamGains.js';
import { amountText } from '../../lib/xpTiles.js';
import { markerColor } from '../../lib/snakes.js';
import './regions.css';

/**
 * What each team has gained since the start: a list per number (total XP, EHB),
 * the most first. Every team sees every team. Only numbers that say nothing
 * about the tasks belong here: a boss or a single skill would give them away.
 *
 *   gains   { read_at, metrics: ['overall', 'ehb'], teams: [{ team_id, overall, ehb }] }
 *   wom     { id, metric } of the Wise Old Man competition, or null
 */
export default function TeamGains({ gains, teams, myTeamId, wom, finished }) {
  const tables = useMemo(() => gainsTables(gains, teams), [gains, teams]);
  const read = readAgo(gains.read_at);
  return (
    <section className="card team-gains" aria-label="XP and EHB per team">
      <div className="team-gains-lists">
        {tables.map(({ metric, title, rows }) => (
          <div className="bingo-standings regions-standings" key={metric}>
            <h2>{title}</h2>
            <ol>
              {rows.map((r) => (
                <li key={r.id} className={r.id === myTeamId ? 'mine' : ''}>
                  <div className="standings-row">
                    <span className="place">{r.place ?? '–'}</span>
                    <span className="team">
                      <i className="regions-team-swatch" style={{ background: markerColor(r.slot) }} aria-hidden="true" />
                      {r.name}
                      {r.id === myTeamId && <span className="muted"> (you)</span>}
                    </span>
                    <span className="count">{amountText(metric, r.gained)}</span>
                    <span className="bar" aria-hidden="true"><span style={{ width: `${r.share * 100}%` }} /></span>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
      <p className="muted">
        Gained since the start, all players of a team together. This does not score points.
        {read && !finished && ` Last read ${read}.`} XP shows up after a player logs out.
      </p>
      {wom && (
        <a className="region-wom-link" href={regionWomUrl(wom)} target="_blank" rel="noreferrer noopener">
          Per player, on Wise Old Man ↗
        </a>
      )}
    </section>
  );
}
