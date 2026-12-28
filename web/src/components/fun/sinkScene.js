// The sinking ship, drawn for any moment t (seconds). Pure: same t, same picture.
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const prog = (t, a, b) => clamp((t - a) / (b - a));
const inn = (p) => p * p;
const out = (p) => 1 - (1 - p) ** 3;
const rnd = (i) => { const s = Math.sin(i * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };
export const HIT = 1.0; export const BREAK = 1.75; export const GONE = 5.0;

const wave = (x, t, k) => Math.sin(x * 0.021 * k + t * 1.5) * 4 + Math.sin(x * 0.047 * k - t * 2.1) * 2.2;

function sail(c, x, y, w, h, fill) {
  c.beginPath();
  c.moveTo(x - w / 2, y); c.lineTo(x + w / 2, y);
  c.quadraticCurveTo(x + w / 2 + h * 0.34, y + h * 0.5, x + w / 2 + 2, y + h);
  c.quadraticCurveTo(x, y + h * 0.86, x - w / 2 + 2, y + h);
  c.quadraticCurveTo(x - w / 2 + h * 0.26, y + h * 0.5, x - w / 2, y);
  const g = c.createLinearGradient(x - w / 2, 0, x + w / 2 + h * 0.3, 0);
  g.addColorStop(0, '#8f8264'); g.addColorStop(0.45, fill); g.addColorStop(1, '#fff6dc');
  c.fillStyle = g; c.fill();
  c.strokeStyle = 'rgba(60,40,18,.45)'; c.lineWidth = 1; c.stroke();
  c.beginPath();
  for (const f of [0.33, 0.67]) { c.moveTo(x - w / 2 + w * f, y + 1); c.quadraticCurveTo(x - w / 2 + w * f + h * 0.3, y + h * 0.5, x - w / 2 + w * f + 2, y + h * 0.9); }
  c.strokeStyle = 'rgba(80,60,30,.18)'; c.stroke();
}

/** The ship in its own units: x -100..100, deck at y 0, keel at y 34. */
function ship(c, size, color, t) {
  const masts = size <= 2 ? [2] : size === 3 ? [-34, 32] : [-52, 2, 52];
  // rigging
  c.strokeStyle = 'rgba(210,180,130,.35)'; c.lineWidth = 0.7;
  c.beginPath(); c.moveTo(128, -26); c.lineTo(masts.at(-1), -98); c.lineTo(-96, -20); c.stroke();
  masts.forEach((m, i) => {
    const mid = masts.length === 1 || i === (masts.length === 3 ? 1 : 0);
    const top = mid ? -122 : -100;
    c.fillStyle = '#4a2f1a'; c.fillRect(m - 1.8, top, 3.6, -top + 4);
    const w = masts.length === 1 ? 66 : 44;
    sail(c, m, top + 14, w * 0.72, 32, '#e6d9b6');
    sail(c, m, top + 50, w, -top - 62, '#efe3c4');
    c.fillStyle = '#5b3a20'; c.fillRect(m - w * 0.42, top + 12, w * 0.84, 2.4); c.fillRect(m - w * 0.56, top + 48, w * 1.12, 2.6);
    // flag
    const f = Math.sin(t * 7 + i) * 2.5;
    c.beginPath(); c.moveTo(m, top - 2); c.quadraticCurveTo(m - 10, top - 4 + f, m - 22, top + 1 - f); c.lineTo(m - 20, top + 9 - f); c.quadraticCurveTo(m - 10, top + 5 + f, m, top + 8); c.closePath();
    c.fillStyle = color; c.fill();
    if (mid) { // skull and bones on the main sail
      const y = top + 50 + (-top - 62) * 0.46; const x = m + 9;
      c.fillStyle = 'rgba(40,26,16,.72)';
      c.beginPath(); c.arc(x, y - 3, 8, 0, 7); c.fill(); c.fillRect(x - 4.6, y + 3, 9.2, 5);
      c.fillStyle = '#e9ddbd'; c.beginPath(); c.arc(x - 3, y - 3, 2.1, 0, 7); c.arc(x + 3, y - 3, 2.1, 0, 7); c.fill();
      c.strokeStyle = 'rgba(40,26,16,.72)'; c.lineWidth = 2.4;
      c.beginPath(); c.moveTo(x - 12, y + 9); c.lineTo(x + 12, y + 16); c.moveTo(x + 12, y + 9); c.lineTo(x - 12, y + 16); c.stroke();
    }
  });
  // bowsprit
  c.strokeStyle = '#5b3a20'; c.lineWidth = 3; c.beginPath(); c.moveTo(94, -10); c.lineTo(128, -26); c.stroke();
  // hull
  const hull = () => {
    c.beginPath(); c.moveTo(-104, -26); c.lineTo(-66, -24); c.lineTo(-62, -5); c.lineTo(64, -5);
    c.lineTo(70, -15); c.lineTo(104, -17); c.quadraticCurveTo(98, 16, 74, 34); c.lineTo(-80, 34); c.quadraticCurveTo(-100, 10, -104, -26); c.closePath();
  };
  hull();
  const g = c.createLinearGradient(0, -26, 0, 36);
  g.addColorStop(0, '#9a6234'); g.addColorStop(0.4, '#6f4222'); g.addColorStop(1, '#2f1a0d');
  c.fillStyle = g; c.fill();
  c.save(); hull(); c.clip();
  c.strokeStyle = 'rgba(25,12,4,.42)'; c.lineWidth = 0.9;
  for (let y = -18; y < 34; y += 6.5) { c.beginPath(); c.moveTo(-110, y); c.quadraticCurveTo(0, y + 5, 110, y - 3); c.stroke(); }
  c.strokeStyle = '#d8a53c'; c.lineWidth = 2.2; c.beginPath(); c.moveTo(-110, -1); c.quadraticCurveTo(0, 4, 110, -8); c.stroke();
  c.fillStyle = '#ffd873';
  for (const x of [-94, -82, -70]) c.fillRect(x, -18, 6, 6);
  const guns = size + 2;
  for (let i = 0; i < guns; i += 1) {
    const x = -54 + (i * 116) / Math.max(1, guns - 1);
    c.fillStyle = '#1c0e06'; c.fillRect(x - 4.5, 8, 9, 8); c.fillStyle = '#c9942e'; c.fillRect(x - 4.5, 6.6, 9, 1.4);
    c.fillStyle = '#4c4c52'; c.fillRect(x - 1.8, 10.5, 3.6, 3.4);
  }
  c.restore();
  c.strokeStyle = '#d8a53c'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(-104, -26); c.lineTo(-66, -24); c.moveTo(70, -15); c.lineTo(104, -17); c.stroke();
}

function flame(c, x, y, s, t, seed) {
  for (let i = 0; i < 3; i += 1) {
    const h = s * (1.4 - i * 0.36) * (0.85 + 0.2 * Math.sin(t * 17 + seed * 3 + i * 2));
    const w = s * (0.62 - i * 0.15); const l = Math.sin(t * 11 + seed + i) * s * 0.16;
    c.beginPath(); c.moveTo(x - w, y); c.quadraticCurveTo(x - w * 0.9, y - h * 0.5, x + l, y - h); c.quadraticCurveTo(x + w * 0.9, y - h * 0.5, x + w, y); c.closePath();
    c.fillStyle = ['rgba(255,94,28,.85)', 'rgba(255,170,44,.92)', 'rgba(255,240,170,.95)'][i]; c.fill();
  }
}

const HALF = (left) => { // the crack: a jagged line down the middle
  const z = [[6, -140], [-4, -96], [7, -60], [-5, -30], [6, -8], [-6, 6], [5, 18], [-3, 40]];
  return left ? [[-150, -140], ...z, [-150, 40]] : [[150, -140], ...z, [150, 40]];
};

export function draw(c, W, H, t, { size = 4, color = '#64b5ff' } = {}) {
  const u = Math.min(W, H * 1.15); const sea = H * 0.64; const cx = W / 2;
  const shake = (t > HIT ? Math.exp(-(t - HIT) * 5) * 7 : 0) + (t > BREAK ? Math.exp(-(t - BREAK) * 4) * 13 : 0);
  c.save(); c.clearRect(0, 0, W, H);
  c.translate(Math.sin(t * 91) * shake, Math.cos(t * 77) * shake);

  let g = c.createLinearGradient(0, 0, 0, sea);
  g.addColorStop(0, '#0a1024'); g.addColorStop(0.6, '#22325a'); g.addColorStop(1, '#7a5a56');
  c.fillStyle = g; c.fillRect(-20, -20, W + 40, sea + 40);
  for (let i = 0; i < 46; i += 1) { c.fillStyle = `rgba(255,255,255,${0.2 + 0.5 * rnd(i)})`; c.fillRect(rnd(i + 50) * W, rnd(i + 90) * sea * 0.62, 1.5, 1.5); }
  const mx = W * 0.86; const my = H * 0.4; const mr = u * 0.062;
  g = c.createRadialGradient(mx, my, mr * 0.6, mx, my, mr * 5); g.addColorStop(0, 'rgba(255,240,205,.42)'); g.addColorStop(1, 'rgba(255,240,205,0)');
  c.fillStyle = g; c.fillRect(0, 0, W, sea);
  c.fillStyle = '#fff1cf'; c.beginPath(); c.arc(mx, my, mr, 0, 7); c.fill();
  c.fillStyle = 'rgba(190,165,120,.35)'; c.beginPath(); c.arc(mx - mr * 0.3, my - mr * 0.1, mr * 0.22, 0, 7); c.arc(mx + mr * 0.3, my + mr * 0.35, mr * 0.15, 0, 7); c.fill();
  for (let i = 0; i < 4; i += 1) {
    const x = ((rnd(i + 7) * W * 1.4 + t * 7 * (1 + i * 0.3)) % (W * 1.5)) - W * 0.25; const y = H * (0.1 + 0.1 * i);
    c.fillStyle = 'rgba(20,28,56,.55)'; c.beginPath(); c.ellipse(x, y, u * 0.2, u * 0.018, 0, 0, 7); c.ellipse(x + u * 0.07, y - u * 0.014, u * 0.1, u * 0.02, 0, 0, 7); c.fill();
  }

  const water = (dy, k, top, bottom, alpha) => {
    c.beginPath(); c.moveTo(-20, H + 30);
    for (let x = -20; x <= W + 20; x += 6) c.lineTo(x, sea + dy + wave(x + k * 90, t, k) * (1 + dy / 60));
    c.lineTo(W + 20, H + 30); c.closePath();
    const w = c.createLinearGradient(0, sea + dy, 0, H); w.addColorStop(0, top); w.addColorStop(1, bottom);
    c.globalAlpha = alpha; c.fillStyle = w; c.fill(); c.globalAlpha = 1;
    c.strokeStyle = `rgba(190,220,255,${0.32 * alpha})`; c.lineWidth = 1.4; c.stroke();
  };
  water(-7, 1.4, '#1e4a72', '#081a30', 1);
  c.fillStyle = 'rgba(255,236,190,.20)';
  for (let i = 0; i < 9; i += 1) { const y = sea + i * 7; c.fillRect(mx - (26 - i) * 0.8 + Math.sin(t * 2 + i) * 6, y, 42 - i * 2, 2); }

  // ---- the ship
  const s = (u * (0.29 + size * 0.028)) / 104;
  const sail0 = (1 - out(prog(t, 0, 1.0))) * -W * 0.22;
  const bob = Math.sin(t * 1.7) * 3; const rock = Math.sin(t * 1.3) * 0.018 + (t > HIT ? Math.exp(-(t - HIT) * 3) * Math.sin((t - HIT) * 11) * 0.09 : 0);
  const p = prog(t, BREAK, GONE); const lean = out(prog(t, BREAK, BREAK + 2.2)); const down = inn(prog(t, BREAK + 0.45, GONE)) * 178 + prog(t, BREAK, BREAK + 0.8) * 10;
  c.save(); c.translate(cx + sail0, sea - 15 * s + bob); c.scale(s, s); c.rotate(rock);
  if (t < BREAK) {
    ship(c, size, color, t);
    if (t > HIT) { // the hole
      c.fillStyle = '#140803'; c.beginPath(); for (let i = 0; i < 11; i += 1) { const a = (i / 11) * 6.283; const r = 8 + rnd(i) * 5; c.lineTo(4 + Math.cos(a) * r, 8 + Math.sin(a) * r * 0.8); } c.fill();
      flame(c, 2, 0, 13 * prog(t, HIT, HIT + 0.4), t, 1); flame(c, -16, -4, 9 * prog(t, HIT + 0.2, BREAK), t, 2);
    }
  } else {
    for (const left of [true, false]) {
      const d = left ? -1 : 1;
      c.save(); c.translate(d * (52 + lean * 15), down * (left ? 1 : 0.86)); c.rotate(-d * lean * (left ? 0.62 : 0.8)); c.translate(-d * 52, 0);
      c.beginPath(); HALF(left).forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.save(); c.clip();
      ship(c, size, color, t); c.restore();
      flame(c, d * 12, -4, 17 * (1 - p * 0.8), t, left ? 3 : 4); flame(c, d * 34, -5, 12 * (1 - p), t, left ? 5 : 6);
      c.restore();
    }
  }
  c.restore();

  // cannonball
  const b = prog(t, HIT - 0.5, HIT);
  if (b > 0 && b < 1) {
    const tx = cx + 4 * s; const ty = sea - 8 * s;
    for (let i = 6; i >= 0; i -= 1) {
      const q = clamp(b - i * 0.035); const x = -20 + (tx + 20) * q; const y = H * 0.36 + (ty - H * 0.36) * q - Math.sin(q * Math.PI) * H * 0.13;
      c.fillStyle = i ? `rgba(255,170,80,${0.3 - i * 0.04})` : '#17171b'; c.beginPath(); c.arc(x, y, (i ? 6 - i * 0.6 : 7) * s * 0.9, 0, 7); c.fill();
    }
  }
  const blast = (at, x, y, r, n, seed) => {
    const q = t - at; if (q < 0 || q > 2.6) return;
    for (let i = 0; i < 12; i += 1) { // smoke
      const a = rnd(seed + i) * 6.28; const k = prog(q, 0.05, 2.5); const d = out(k) * r * (0.5 + rnd(seed + i + 30));
      const sx = x + Math.cos(a) * d; const sy = y + Math.sin(a) * d * 0.6 - k * r * 1.3; const sr = r * (0.3 + 0.5 * k); const v = Math.round(48 + 34 * rnd(i));
      const m = c.createRadialGradient(sx, sy, 0, sx, sy, sr); m.addColorStop(0, `rgba(${v},${v - 6},${v - 4},${0.6 * (1 - k)})`); m.addColorStop(1, `rgba(${v},${v - 6},${v - 4},0)`);
      c.fillStyle = m; c.beginPath(); c.arc(sx, sy, sr, 0, 7); c.fill();
    }
    const f = prog(q, 0, 0.5);
    if (f < 1) {
      const R = r * (0.35 + out(f) * 0.95); const e = c.createRadialGradient(x, y, 0, x, y, R);
      e.addColorStop(0, `rgba(255,255,235,${1 - f})`); e.addColorStop(0.35, `rgba(255,205,90,${1 - f})`); e.addColorStop(0.7, `rgba(255,96,30,${0.8 * (1 - f)})`); e.addColorStop(1, 'rgba(255,60,20,0)');
      c.fillStyle = e; c.beginPath(); c.arc(x, y, R, 0, 7); c.fill();
    }
    for (let i = 0; i < n; i += 1) { // planks and sparks
      const a = -Math.PI * (0.08 + 0.84 * rnd(seed + i * 3)); const v = r * (1.7 + 2.2 * rnd(seed + i * 5));
      const px = x + Math.cos(a) * v * q; const py = y + Math.sin(a) * v * q + r * 2.7 * q * q;
      if (py > sea + 12 || q > 1.9) continue;
      if (i % 3) { c.fillStyle = i % 2 ? '#ffd46b' : '#ff8a35'; c.globalAlpha = clamp(1.5 - q); c.beginPath(); c.arc(px, py, 2.1, 0, 7); c.fill(); c.globalAlpha = 1; } else {
        c.save(); c.translate(px, py); c.rotate(q * 9 * (rnd(i) - 0.5) * 3); c.fillStyle = '#7d4d28'; c.fillRect(-r * 0.09, -2, r * 0.18, 4); c.restore();
      }
    }
  };
  blast(HIT, cx + 4 * s, sea - 8 * s, 42 * s, 26, 3);
  blast(BREAK, cx, sea - 14 * s, 82 * s, 54, 40);

  // foam where it goes under, bubbles after
  water(8, 1, '#17426a', '#06162a', 0.9);
  const churn = prog(t, BREAK + 0.3, BREAK + 1.2) * (1 - prog(t, GONE, GONE + 1.2));
  if (churn > 0) for (let i = 0; i < 34; i += 1) {
    const life = (t * (0.8 + rnd(i)) + rnd(i + 9)) % 1; const x = cx + (rnd(i + 3) - 0.5) * 190 * s;
    c.fillStyle = `rgba(225,242,255,${0.62 * churn * (1 - life)})`; c.beginPath(); c.arc(x, sea + 10 - life * 14 * s, (2 + 5 * rnd(i + 5)) * s * (0.5 + life), 0, 7); c.fill();
  }
  const ring = prog(t, GONE - 0.5, GONE + 1.8);
  if (ring > 0 && ring < 1) for (const o of [0, 0.22, 0.44]) { const q = clamp(ring - o); if (!q) continue; c.strokeStyle = `rgba(200,228,255,${0.6 * (1 - q)})`; c.lineWidth = 2; c.beginPath(); c.ellipse(cx, sea + 18, q * 150 * s, q * 20 * s, 0, 0, 7); c.stroke(); }
  // what floats: two planks, a barrel, the flag
  const fl = prog(t, GONE - 0.9, GONE - 0.1);
  if (fl > 0) [[-62, 0], [48, 1], [-8, 2], [84, 0]].forEach(([x, kind], i) => {
    c.save(); c.globalAlpha = fl; c.translate(cx + x * s, sea + 15 + wave(x, t, 1) + (1 - fl) * 16); c.rotate(Math.sin(t * 1.6 + i) * 0.16); c.scale(s, s);
    if (kind === 0) { c.fillStyle = '#8a5730'; c.fillRect(-15, -2.5, 30, 5); } else if (kind === 1) { c.fillStyle = '#7a4a26'; c.beginPath(); c.ellipse(0, -2, 11, 8, 0, 0, 7); c.fill(); c.strokeStyle = '#c9942e'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(-4, -9); c.lineTo(-4, 5); c.moveTo(4, -9); c.lineTo(4, 5); c.stroke(); } else { c.fillStyle = '#5b3a20'; c.fillRect(-1.5, -25, 3, 27); c.fillStyle = color; c.beginPath(); c.moveTo(1, -25); c.quadraticCurveTo(12, -28 + Math.sin(t * 6) * 2, 24, -22); c.lineTo(22, -11); c.quadraticCurveTo(12, -15, 1, -12); c.fill(); }
    c.restore();
  });
  water(30, 0.8, '#0f3154', '#04101f', 0.82);
  const fz = t > BREAK ? Math.exp(-(t - BREAK) * 9) * 0.75 : 0;
  if (fz > 0.02) { c.fillStyle = `rgba(255,240,210,${fz})`; c.fillRect(-20, -20, W + 40, H + 40); }
  c.restore();
}
