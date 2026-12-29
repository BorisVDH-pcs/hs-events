import { REGIONS } from '../../lib/regions.js';
import { usePlayerView } from '../../lib/playerView.js';
import { SectionTitle } from '../Icon.jsx';
import RegionBar from './RegionBar.jsx';
import { REGION_TINT } from './RegionMap.jsx';

/**
 * What stands beside the map while nothing is pressed: the team's regions, how
 * far each one is, and a way into them. Bingo's GameHint, with something to say.
 *
 *   regions    the opened ones, in the order they were opened
 *   onSelect   (key) steps into a region on the map
 */
export default function RegionOverview({ regions, threshold, finished, onSelect }) {
  const { openGuide } = usePlayerView();
  return (
    <section className="bingo-tile-panel regions-overview" aria-labelledby="regions-overview-title">
      <div className="regions-overview-head">
        <h2 id="regions-overview-title"><SectionTitle icon="place">Your regions</SectionTitle></h2>
        <span className="muted">{regions.length} of {REGIONS.length}</span>
      </div>
      {regions.length > 0 && (
        <ul>
          {regions.map((r) => (
            <li key={r.key}>
              <button type="button" onClick={() => onSelect(r.key)}>
                <i className="dot" style={{ background: REGION_TINT[r.key] }} aria-hidden="true" />
                <span className="name">{r.name}</span>
                <span className="points"><b>{r.points ?? 0}</b>/{r.total}</span>
                <RegionBar region={r} note={false} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="muted">
        {finished ? 'Press a region on the map to see its tasks.'
          : regions.some((r) => r.need != null) ? `The white line is ${threshold}% of the points: reach it to open a new region.`
            : 'Your first region shows up here.'}
      </p>
      {openGuide && <button type="button" className="link" onClick={openGuide}>How to Play ›</button>}
    </section>
  );
}
