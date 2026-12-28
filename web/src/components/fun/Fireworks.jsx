import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion.js';
import { playTune } from '../../lib/tunes.js';
import { useLeaving } from './moment.jsx';
import './extras.css';

const SHOW_MS = 6500;

/**
 * The winner, once the replay has got there: fireworks in the team's colour
 * over the page. A press or Esc ends it.
 */
export default function Fireworks({ name, color, mine, onDone }) {
  const canvas = useRef(null);
  const still = usePrefersReducedMotion();
  const close = useLeaving(onDone, SHOW_MS, true);
  useEffect(() => { playTune('win'); }, []);

  useEffect(() => {
    if (still) return undefined;
    const cv = canvas.current;
    const c = cv.getContext('2d');
    const d = Math.min(2, window.devicePixelRatio || 1);
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    cv.width = w * d;
    cv.height = h * d;
    c.setTransform(d, 0, 0, d, 0, 0);
    const colours = [color, color, '#ffe08a', '#ffffff'];
    const big = Math.min(1.25, Math.max(0.7, w / 900));
    let rockets = [];
    let sparks = [];
    let next = 0;
    let last = performance.now();
    const t0 = last;
    let raf = 0;

    const burst = (x, y) => {
      const tint = colours[Math.floor(Math.random() * colours.length)];
      const ring = Math.random() < 0.35;
      const n = ring ? 46 : 80;
      for (let i = 0; i < n; i += 1) {
        const a = (i / n) * Math.PI * 2;
        const v = (ring ? 210 : 40 + Math.random() * 210) * big;
        sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, fade: 0.55 + Math.random() * 0.35, tint, size: 1.4 + Math.random() * 1.5 });
      }
    };
    const frame = (now) => {
      const dt = Math.min(0.04, (now - last) / 1000);
      last = now;
      if (now > next && now - t0 < SHOW_MS - 1700) {
        const x = w * (0.12 + Math.random() * 0.76);
        rockets.push({ x, y: h, vx: (w / 2 - x) * 0.12, to: h * (0.12 + Math.random() * 0.38) });
        next = now + 170 + Math.random() * 260;
      }
      // What was there fades, which draws the trails.
      c.globalCompositeOperation = 'destination-out';
      c.fillStyle = `rgba(0,0,0,${Math.min(1, dt * 7)})`;
      c.fillRect(0, 0, w, h);
      c.globalCompositeOperation = 'lighter';
      rockets = rockets.filter((r) => {
        r.y -= h * 1.05 * dt;
        r.x += r.vx * dt;
        c.fillStyle = '#ffe9b8';
        c.fillRect(r.x - 1, r.y, 2.4, 9);
        if (r.y > r.to) return true;
        burst(r.x, r.y);
        return false;
      });
      sparks = sparks.filter((s) => {
        s.life -= s.fade * dt;
        const drag = 1 - 1.5 * dt;
        s.vx *= drag;
        s.vy = s.vy * drag + 95 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        if (s.life <= 0) return false;
        c.globalAlpha = s.life < 0.35 && Math.random() < 0.4 ? 0.1 : s.life;
        c.fillStyle = s.tint;
        c.beginPath();
        c.arc(s.x, s.y, s.size * big, 0, 7);
        c.fill();
        return true;
      });
      c.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [color, still]);

  return createPortal(
    <button type="button" className="fireworks" onClick={close} style={{ '--tint': color }} aria-label={`${name} wins. Press to go on`}>
      <canvas ref={canvas} />
      <span className="fireworks-words">
        <strong>{name}</strong>
        <span>{mine ? 'Your team wins!' : 'wins the game!'}</span>
      </span>
    </button>,
    document.body,
  );
}
