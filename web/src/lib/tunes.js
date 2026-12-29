// The short sounds of the games: a tile done, a ladder, a snake, a win. Made in
// the page rather than fetched, so there is nothing to load before the first
// one. "Turn sound off" (lib/sound.js) silences these as well as the cannon.

import { readMuted } from './sound.js';

let ctx = null;
/** Browsers only let a page make noise once somebody has pressed something in it. */
function audio() {
  const Audio = window.AudioContext ?? window.webkitAudioContext;
  if (!Audio) return null;
  ctx ??= new Audio();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => { if (!readMuted()) audio(); }, { passive: true, capture: true });
}

function note(c, { f, to = f, at = 0, long = 0.25, loud = 0.12, type = 'triangle' }) {
  const t = c.currentTime + at;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f, t);
  if (to !== f) osc.frequency.exponentialRampToValueAtTime(to, t + long);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(loud, t + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + long);
  osc.connect(gain).connect(c.destination);
  osc.start(t);
  osc.stop(t + long + 0.02);
}

/** Air through teeth. */
function hiss(c, { at = 0, long = 0.6, loud = 0.09 }) {
  const t = c.currentTime + at;
  const buffer = c.createBuffer(1, Math.ceil(c.sampleRate * long), c.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buffer;
  const filter = c.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = 4200;
  const gain = c.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(loud, t + 0.08);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + long);
  src.connect(filter).connect(gain).connect(c.destination);
  src.start(t);
}

const TUNES = {
  done: (c) => {
    note(c, { f: 659, long: 0.18 });
    note(c, { f: 988, at: 0.11, long: 0.45, loud: 0.14 });
  },
  ladder: (c) => [523, 587, 659, 784, 880, 1047].forEach((f, i) => note(c, { f, at: 0.28 + i * 0.21, long: 0.24 })),
  snake: (c) => {
    hiss(c, { long: 0.65 });
    note(c, { f: 160, to: 70, at: 0.66, long: 0.16, loud: 0.2, type: 'square' });
    note(c, { f: 520, to: 130, at: 0.85, long: 1.15, loud: 0.09, type: 'sawtooth' });
  },
  win: (c) => {
    [523, 659, 784].forEach((f, i) => note(c, { f, at: i * 0.14, long: 0.2, type: 'square', loud: 0.07 }));
    [523, 659, 784, 1047].forEach((f) => note(c, { f, at: 0.44, long: 1.4, loud: 0.09 }));
  },
};

export function playTune(name) {
  if (readMuted()) return;
  try {
    const c = audio();
    if (c) TUNES[name](c);
  } catch { /* a game without sound is still a game */ }
}
