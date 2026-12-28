import './dice3d.css';

/** How long the die is in the air and lying there. SnakesGame waits for it before the token walks. */
export const DICE_MS = 1900;

const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
/** Where each number is on the die, and the turn that brings it on top. */
const SIDES = {
  1: ['rotateY(0deg)', [0, 0]], 6: ['rotateY(180deg)', [0, 180]],
  2: ['rotateY(90deg)', [0, -90]], 5: ['rotateY(-90deg)', [0, 90]],
  3: ['rotateX(90deg)', [-90, 0]], 4: ['rotateX(-90deg)', [90, 0]],
};

/** My team's roll, large across the board, for everybody on it who is watching. */
export default function BigDice({ value, by = null }) {
  const [x, y] = SIDES[value]?.[1] ?? [0, 0];
  return (
    <div className="big-dice" role="status" aria-label={`${by ?? 'Your team'} rolled a ${value}`}>
      <div className="dice-path">
        <span className="dice-shadow" />
        <div className="dice-hop">
          <div className="dice-cube" style={{ '--rx': `${x}deg`, '--ry': `${y}deg` }}>
            {Object.entries(SIDES).map(([n, [turn]]) => (
              <span key={n} className={`side${Number(n) === value ? '' : ' off'}`} style={{ transform: `${turn} translateZ(calc(var(--d) / 2))` }}>
                {Array.from({ length: 9 }, (_, i) => <i key={i} className={PIPS[n].includes(i) ? 'on' : ''} />)}
              </span>
            ))}
          </div>
        </div>
      </div>
      <p><strong>{value}</strong>{by && <span>{by} rolled</span>}</p>
    </div>
  );
}
