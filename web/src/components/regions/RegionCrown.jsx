export const CROWN_BOX = '0 0 64 48';

/** The crown itself, drawn in CROWN_BOX. */
export function CrownArt() {
  return (
    <g strokeLinejoin="round">
      <path d="M6 14l14 13L32 5l12 22 14-13-5 27H11z" fill="#f2c14e" stroke="#4b2f04" strokeWidth="2.4" />
      <path d="M8.5 18l11 10.5L32 8v28H12z" fill="#ffe493" opacity=".55" />
      <path d="M11 38h42v7H11z" fill="#d99c25" stroke="#4b2f04" strokeWidth="2.4" />
      <circle cx="6" cy="12" r="4" fill="#ff6b5e" stroke="#4b2f04" strokeWidth="2" />
      <circle cx="32" cy="5.5" r="4.4" fill="#64b5ff" stroke="#4b2f04" strokeWidth="2" />
      <circle cx="58" cy="12" r="4" fill="#4cd97b" stroke="#4b2f04" strokeWidth="2" />
      <path d="M32 24l5 6-5 6-5-6z" fill="#e0362c" stroke="#7a1510" strokeWidth="1.2" />
    </g>
  );
}

const COLOURS = ['#f2c14e', '#fff', '#ff9f43', '#ffe08a'];
const BITS = Array.from({ length: 34 }, (_, i) => {
  const a = ((i * 137.5) % 360) * (Math.PI / 180);
  const d = 42 + ((i * 53) % 78);
  return {
    fill: COLOURS[i % COLOURS.length], size: 3 + (i % 3) * 1.5,
    style: { '--x': `${Math.cos(a) * d}px`, '--y': `${Math.sin(a) * d * 0.8 - 24}px`, '--t': `${(i % 5) * 30}ms` },
  };
});

/**
 * The crown over the name of a region done to its last task (RegionMap).
 * `fresh` is the moment it is earned: it falls out of a beam of light and
 * lands with a bounce (moments.css). `x` and `y` are map pixels, the foot of the
 * crown; everything inside is in screen pixels, which is what `k` is for.
 */
export default function RegionCrown({ x, y, k, size, fresh = false }) {
  const h = (size * 48) / 64;
  return (
    <g transform={`translate(${x} ${y}) scale(${k})`} className={`regions-crown${fresh ? ' fresh' : ''}`} aria-hidden="true">
      {fresh && (
        <g className="crown-beam">
          <path d="M-9 -420H9L46 14H-46Z" opacity=".22" />
          <path d="M-5 -420H5L28 12H-28Z" opacity=".34" />
        </g>
      )}
      <g className="crown-fall">
        <svg x={-size / 2} y={-h} width={size} height={h} viewBox={CROWN_BOX} overflow="visible"><CrownArt /></svg>
      </g>
      {fresh && BITS.map((b, i) => (
        <rect key={i} className="crown-bit" x={-b.size / 2} y={-h / 2} width={b.size} height={b.size * 0.65} fill={b.fill} style={b.style} />
      ))}
    </g>
  );
}
