import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import TileIcon from '../TileIcon.jsx';
import { Confetti } from './kit.jsx';
import './unlock.css';

const WAIT_MS = 900;
const STAY_MS = 6500;
const LEAVE_MS = 400;

/**
 * "Achievement unlocked", in the stone of the game's own interface. It covers
 * nothing that needs pressing and leaves by itself; a press goes to it.
 */
export default function Unlock({ item, onOpen, onDone }) {
  const [stage, setStage] = useState('wait');
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const ids = [
      setTimeout(() => setStage('here'), WAIT_MS),
      setTimeout(() => setStage('leaving'), WAIT_MS + STAY_MS),
      setTimeout(() => done.current(), WAIT_MS + STAY_MS + LEAVE_MS),
    ];
    return () => ids.forEach(clearTimeout);
  }, []);
  if (stage === 'wait') return null;

  const { after } = item;
  return createPortal(
    <div className={`unlock${stage === 'leaving' ? ' leaving' : ''}`} role="status">
      <button type="button" className="unlock-box" onClick={onOpen}>
        <span className="unlock-glow" aria-hidden="true" />
        <span className="unlock-frame">
          <span className="unlock-head">Achievement unlocked</span>
          <span className="unlock-what">
            <span className="unlock-icon">
              <Confetti n={44} far={0.8} gold />
              <TileIcon slug={item.icon} fallback="★" />
            </span>
            <span><strong>{item.name}</strong><small>{item.what}</small></span>
          </span>
          {after && (
            <span className="unlock-next">
              <i style={{ '--share': `${(100 * after.have) / after.need}%` }} />
              <small>Next: {after.name}{after.need > 1 && `, ${after.have} of ${after.need}`}</small>
            </span>
          )}
        </span>
      </button>
    </div>,
    document.body,
  );
}
