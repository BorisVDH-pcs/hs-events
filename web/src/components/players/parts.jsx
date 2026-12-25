import { RANKINGS } from '../../lib/playerStats.js';
import TileIcon from '../TileIcon.jsx';
import './players.css';

/* What Home's two sections and the player pages share. */

export function Totals({ of }) {
  return (
    <dl className="ps-totals">
      {[['Events', of.events], ['Wins', of.wins], ['Top three', of.podiums], ['Tiles helped', of.tiles]].map(([label, n]) => (
        <div key={label}><dt>{label}</dt><dd>{n.toLocaleString('en-GB')}</dd></div>
      ))}
    </dl>
  );
}

export function Medal({ icon, off = false }) {
  return <span className={`ps-medal${off ? ' off' : ''}`} aria-hidden="true"><TileIcon slug={icon} fallback="★" /></span>;
}

export const Bar = ({ share }) => <span className="ps-bar" aria-hidden="true"><i style={{ width: `${share * 100}%` }} /></span>;

/** An achievement not earned yet, with how far along it is. */
export function ToEarn({ item, title = item.name }) {
  return (
    <>
      <Medal icon={item.icon} off />
      <div>
        <strong>{title}</strong>
        <span>{item.what}</span>
        {item.need > 1 && <Bar share={item.have / item.need} />}
      </div>
      {item.need > 1 && <span className="ps-of">{item.have} / {item.need}</span>}
    </>
  );
}

export const Face = ({ name }) => <span className="ps-face" aria-hidden="true">{[...name][0]?.toUpperCase() ?? '?'}</span>;

export function RankTabs({ by, onChange }) {
  return (
    <div className="tabs home-tabs" role="tablist" aria-label="Rank by">
      {RANKINGS.map((r) => (
        <button
          key={r.key} type="button" role="tab" aria-selected={by === r.key}
          className={by === r.key ? 'on' : ''} onClick={() => onChange(r.key)}
        >
          {r.label}
        </button>
      ))}
    </div>
  );
}

const counted = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Every row opens that player's page. */
export function PlayerRows({ rows, by, meId, onOpen }) {
  return (
    <ul className="ps-card ps-rows">
      {rows.map((p) => (
        <li key={p.id}>
          <button type="button" className={p.id === meId ? 'mine' : ''} onClick={() => onOpen(p.id)}>
            <span className={`ps-rank${p.rank === 1 ? ' first' : ''}`}>{p.rank}</span>
            <Face name={p.name} />
            <span className="ps-row-words">
              <strong>{p.name}{p.id === meId && <span className="ps-you">You</span>}</strong>
              <span>
                {by !== 'events' && counted(p.events, 'event')}
                {by === 'tiles' && ' · '}
                {by !== 'wins' && `${p.wins} won`}
                {by !== 'tiles' && ` · ${counted(p.tiles, 'tile')}`}
              </span>
            </span>
            <span className="ps-row-n">{p[by].toLocaleString('en-GB')}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
