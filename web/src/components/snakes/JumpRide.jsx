import { useLayoutEffect, useMemo, useRef } from 'react';
import { ladderShape, snakePath, tileCenter } from '../../lib/snakes.js';
import './ride.css';

/** How long a team is on its way. SnakesGame waits as long before it walks on. */
export const RIDE_MS = { snake: 2700, ladder: 2200 };

const clamp = (v) => Math.min(1, Math.max(0, v));
/** How far `t` is between two moments, 0 to 1. */
const span = (t, a, b) => clamp((t - a) / (b - a));
const ease = (v) => v * v * (3 - 2 * v);
const f = (n) => n.toFixed(2);
const SPINE = 48;

/**
 * A team going down a snake or up a ladder, over the board: the snake opens
 * its mouth, swallows the team's token and lets it out at its tail; on a
 * ladder the token hops up, and the rungs light up under it.
 *
 * Drawn frame by frame into the SVG rather than through React, for as long as
 * RIDE_MS says. The board hides its own copy of the snake and of the token.
 *
 *   ride   { from, to }: squares
 *   token  { label, color, mine }
 */
export default function JumpRide({ ride, token }) {
  const Ride = ride.to > ride.from ? LadderRide : SnakeRide;
  return (
    <svg className="snakes-overlay snakes-ride" viewBox="0 0 100 100" aria-hidden="true">
      <Ride from={ride.from} to={ride.to} token={token} />
    </svg>
  );
}

/** Calls draw(ms since it began) on every frame until it is over. */
function useFrames(ms, draw) {
  const fn = useRef(draw);
  fn.current = draw;
  useLayoutEffect(() => {
    const t0 = performance.now();
    let raf = 0;
    const go = () => {
      const t = Math.min(ms, performance.now() - t0);
      fn.current(t);
      if (t < ms) raf = requestAnimationFrame(go);
    };
    go();
    return () => cancelAnimationFrame(raf);
  }, [ms]);
}

function Token({ token, inner }) {
  return (
    <g ref={inner} className={`marker ride-token${token.mine ? ' mine' : ''}`}>
      <circle r="2.6" fill={token.color} />
      <text y={token.label.length > 1 ? 0.73 : 0.85} textAnchor="middle" className={token.label.length > 1 ? 'two' : undefined}>{token.label}</text>
    </g>
  );
}

/** Stars that jump out where the token lands. */
function Landing({ inner, x, y, color }) {
  return (
    <g ref={inner} transform={`translate(${f(x)} ${f(y)})`} opacity="0">
      <circle r="1" fill="none" stroke={color} strokeWidth=".5" />
      {Array.from({ length: 10 }, (_, i) => <path key={i} d="M0 -1.1L.3 -.3 1.1 0 .3 .3 0 1.1 -.3 .3 -1.1 0 -.3 -.3Z" fill={i % 2 ? '#fff' : color} />)}
    </g>
  );
}
function drawLanding(g, v) {
  g.setAttribute('opacity', v > 0 && v < 1 ? f(1 - v * v) : 0);
  const out = 1 - (1 - v) ** 3;
  g.children[0].setAttribute('r', f(2 + out * 7));
  for (let i = 1; i < g.children.length; i += 1) {
    const a = i * 0.628 + 0.3;
    const d = (4 + (i % 3) * 2.2) * out + 2;
    g.children[i].setAttribute('transform', `translate(${f(Math.cos(a) * d)} ${f(Math.sin(a) * d)}) rotate(${f(v * 160)}) scale(${f(1.3 - v * 0.6)})`);
  }
}

/** Points along the snake as it lies on the board, from its head to its tail, each with the way off it. */
function spineOf(from, to) {
  const n = snakePath(from, to).match(/-?[\d.]+/g).map(Number);
  const [a, c1, m, c2, b] = [0, 2, 4, 6, 8].map((i) => ({ x: n[i], y: n[i + 1] }));
  const curve = (p, q, r, t) => ({
    x: (1 - t) ** 2 * p.x + 2 * t * (1 - t) * q.x + t * t * r.x,
    y: (1 - t) ** 2 * p.y + 2 * t * (1 - t) * q.y + t * t * r.y,
  });
  const points = Array.from({ length: SPINE + 1 }, (_, i) => {
    const t = (2 * i) / SPINE;
    return t <= 1 ? curve(a, c1, m, t) : curve(m, c2, b, t - 1);
  });
  return points.map((p, i) => {
    const q = points[Math.min(SPINE, i + 1)];
    const o = points[Math.max(0, i - 1)];
    const len = Math.hypot(q.x - o.x, q.y - o.y) || 1;
    return { ...p, nx: -(q.y - o.y) / len, ny: (q.x - o.x) / len };
  });
}

const GULP = 720;
const OUT = 2050;

function SnakeRide({ from, to, token }) {
  const spine = useMemo(() => spineOf(from, to), [from, to]);
  const tail = tileCenter(to);
  const body = useRef(null);
  const scales = useRef(null);
  const head = useRef(null);
  const upper = useRef(null);
  const lower = useRef(null);
  const mark = useRef(null);
  const puff = useRef(null);

  useFrames(RIDE_MS.snake, (t) => {
    // It draws back, lunges, swallows; then the lump goes down to its tail.
    const back = ease(span(t, 0, 430)) * (1 - span(t, 560, GULP) ** 2);
    const alive = ease(span(t, 0, 300)) * (1 - ease(span(t, OUT, RIDE_MS.snake)));
    const lump = span(t, GULP - 40, OUT) * SPINE;
    const full = span(t, GULP - 60, GULP + 80) * (1 - span(t, OUT - 60, OUT + 60));
    const first = Math.round(back * SPINE * 0.13);
    const at = spine.map((p, i) => {
      const swing = Math.sin((i / SPINE) * Math.PI) * Math.sin((i / SPINE) * 11 - t / 95) * 1.1 * alive;
      const w = (0.62 + 0.75 * alive) * Math.min(1, 0.25 + ((SPINE - i) / SPINE) * 3) + 1.9 * full * Math.exp(-(((i - lump) / 3.2) ** 2));
      return { x: p.x + p.nx * swing, y: p.y + p.ny * swing, nx: p.nx, ny: p.ny, w };
    }).slice(first);
    const side = (p, s) => `${f(p.x + p.nx * p.w * s)} ${f(p.y + p.ny * p.w * s)}`;
    body.current.setAttribute('d', `M${at.map((p) => side(p, 1)).join('L')}L${[...at].reverse().map((p) => side(p, -1)).join('L')}Z`);
    scales.current.setAttribute('d', `M${at.map((p) => `${f(p.x)} ${f(p.y)}`).join('L')}`);

    const h = at[0];
    const neck = at[Math.min(at.length - 1, 4)];
    const dx = h.x - neck.x;
    const turn = (Math.atan2(h.y - neck.y, dx) * 180) / Math.PI;
    const size = 0.62 + 0.75 * alive + 0.18 * full;
    head.current.setAttribute('transform', `translate(${f(h.x)} ${f(h.y)}) rotate(${f(turn)}) scale(${f(size)} ${f(dx < 0 ? -size : size)})`);
    const open = 38 * ease(span(t, 120, 430)) * (1 - span(t, 600, GULP));
    upper.current.setAttribute('transform', `rotate(${f(-open)} -1.6 0)`);
    lower.current.setAttribute('transform', `rotate(${f(open * 0.8)} -1.6 0)`);

    if (t < GULP) {
      const scared = span(t, 80, 400);
      const p = tileCenter(from);
      mark.current.setAttribute('transform', `translate(${f(p.x + Math.sin(t / 17) * 0.35 * scared)} ${f(p.y)}) scale(${f(1 - 0.85 * span(t, 600, GULP))})`);
      mark.current.setAttribute('opacity', t > GULP - 25 ? 0 : 1);
    } else {
      const v = span(t, OUT, OUT + 420);
      mark.current.setAttribute('transform', `translate(${f(tail.x)} ${f(tail.y - Math.sin(v * Math.PI) * 4)}) rotate(${f((1 - v) * -300)}) scale(${f(0.3 + 0.7 * v + Math.sin(v * Math.PI) * 0.45)})`);
      mark.current.setAttribute('opacity', v > 0 ? 1 : 0);
    }
    drawLanding(puff.current, span(t, OUT + 40, RIDE_MS.snake));
  });

  return (
    <>
      <path ref={body} className="ride-body" />
      <path ref={scales} className="ride-scales" />
      <Landing inner={puff} x={tail.x} y={tail.y} color="#ff8a80" />
      <Token token={token} inner={mark} />
      <g ref={head} className="ride-head">
        <g ref={lower}>
          <path className="mouth" d="M-1.8 0L3 0C2.6 1 1 1.3 -1.6 1.3Z" />
          <path d="M-2.4 0C-2.4 1.9 .8 2.1 3.2 .5L3.2 .15C1.6 .9 -.4 .9 -1.6 .1Z" />
        </g>
        <g ref={upper}>
          <path className="mouth" d="M-1.8 0L3 0C2.6 -1 1 -1.3 -1.6 -1.3Z" />
          <path className="fang" d="M1.9 -.5L2.5 -.45 2.05 .75Z" />
          <path d="M-2.4 0C-2.6 -2.4 1 -2.7 3.6 -.7C3.8 -.4 3.6 0 3.2 -.1C1.6 -.9 -.4 -.8 -1.6 0Z" />
          <circle className="eye" cx=".5" cy="-1.35" r=".5" />
          <ellipse className="pupil" cx=".6" cy="-1.35" rx=".16" ry=".4" />
        </g>
      </g>
    </>
  );
}

function LadderRide({ from, to, token }) {
  const a = tileCenter(from);
  const b = tileCenter(to);
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const { rails, rungs } = useMemo(() => ladderShape(from, to), [from, to]);
  const steps = useMemo(() => rungs.match(/M [^M]+/g) ?? [], [rungs]);
  const hops = Math.min(8, Math.max(3, Math.round(len / 6)));
  const lit = useRef(null);
  const glow = useRef(null);
  const mark = useRef(null);
  const stars = useRef(null);
  const up = [260, 1550];

  useFrames(RIDE_MS.ladder, (t) => {
    const v = span(t, ...up) * hops;
    const k = Math.floor(v);
    const along = Math.min(1, (k + ease(v - k)) / hops);
    const jump = v < hops ? Math.sin((v - k) * Math.PI) : 0;
    const x = a.x + (b.x - a.x) * along + (v < hops ? (k % 2 ? 0.8 : -0.8) * jump : 0);
    const y = a.y + (b.y - a.y) * along - jump * 1.9;
    const land = span(t, up[1], up[1] + 380);
    const pop = Math.sin(land * Math.PI) * 0.5;
    mark.current.setAttribute('transform', `translate(${f(x)} ${f(y)}) scale(${f(1.15 + pop - jump * 0.08 - 0.15 * land)} ${f(1.15 + pop + jump * 0.14 - 0.15 * land)})`);
    const fade = 1 - ease(span(t, up[1] + 250, RIDE_MS.ladder));
    glow.current.setAttribute('opacity', f(ease(span(t, 0, up[0])) * fade));
    lit.current.setAttribute('opacity', f(fade));
    [...lit.current.children].forEach((rung, i) => {
      rung.setAttribute('opacity', (i + 0.5) / steps.length <= along ? 1 : 0);
    });
    drawLanding(stars.current, span(t, up[1], RIDE_MS.ladder));
  });

  return (
    <>
      <path ref={glow} className="ride-rails" d={rails} opacity="0" />
      <g ref={lit} className="ride-rungs">{steps.map((d, i) => <path key={i} d={d} opacity="0" />)}</g>
      <Landing inner={stars} x={b.x} y={b.y} color="#ffd666" />
      <Token token={token} inner={mark} />
    </>
  );
}
