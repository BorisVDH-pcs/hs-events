/**
 * The top three on their steps: first in the middle and tallest.
 *
 *   rows   up to three, in finishing order:
 *            s      { place, name }
 *            shown  the figure, already worded
 *            aside  optional: a quiet line under it
 *            mine   it is the player's own
 *            open   optional: what pressing the step does
 *   empty  what an empty step says. "Open" while there is still time to take it.
 */
export default function Podium({ rows, empty = 'Open' }) {
  return (
    <ol className="podium">
      {[0, 1, 2].map((slot) => (
        <PodiumSpot key={slot} slot={slot} row={rows[slot]} empty={empty} />
      ))}
    </ol>
  );
}

/**
 * One step of the podium. Slot 0 is first and stands in the middle; slots 1
 * and 2 stand either side. The list is in place order for a screen reader and
 * only the CSS `order` puts first in the middle.
 *
 * The medal colour follows the place, not the slot, so a tie for first shows
 * two golds. An empty slot -- an event with only one or two scorers so far --
 * is drawn as an open step rather than left out, so first stays in the middle.
 */
function PodiumSpot({ slot, row, empty }) {
  if (!row) {
    return (
      <li className={`podium-spot slot-${slot} medal-${slot + 1} empty`} aria-hidden="true">
        <span className="podium-name muted">{empty}</span>
        <span className="podium-base">{slot + 1}</span>
      </li>
    );
  }
  const { s, mine, shown, aside, open } = row;
  return (
    <li className={`podium-spot slot-${slot} medal-${Math.min(s.place, 3)}${mine ? ' mine' : ''}`}>
      {s.place === 1 && (
        <svg className="podium-crown" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 10H5L3 8z" fill="currentColor" />
        </svg>
      )}
      <span className="podium-name">
        {open
          ? <button type="button" className="name" onClick={open}>{s.name}</button>
          : <span className="name">{s.name}</span>}
        {mine && <span className="you-tag">You</span>}
      </span>
      <span className="podium-figure" style={{ '--chars': String(shown).length }}>{shown}</span>
      {aside && <span className="podium-sub">{aside}</span>}
      <span className="podium-base" aria-label={`Place ${s.place}`}>{s.place}</span>
    </li>
  );
}
