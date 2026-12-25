import { usePlayerView } from '../lib/playerView.js';

/**
 * What stands beside the board while nothing is pressed: one line on what to
 * press, and the way to the rules. The rules themselves are in How to Play.
 */
export default function GameHint({ title, text, children }) {
  const { openGuide } = usePlayerView();
  return (
    <section className="bingo-tile-panel bingo-hint">
      <div className="hint-head">
        <h2>{title}</h2>
        {openGuide && <button type="button" className="link" onClick={openGuide}>How to Play ›</button>}
      </div>
      {children}
      <p className="muted">{text}</p>
    </section>
  );
}
