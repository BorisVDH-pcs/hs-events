import { OFFLINE_POLL_MS } from '../lib/liveWatch.js';

/**
 * The organiser's half of the player's "⚠ Reconnecting": shown only while the
 * live channel is down (hooks/useLiveGame.js), and gone again once it is back.
 *
 * Only when something is wrong, like the player's. A permanent "live" badge is
 * a light nobody reads until the day it matters. And it says what still holds,
 * so it reads as a fact about the screen rather than an alarm: the numbers
 * keep moving, just not the instant something happens.
 */
export default function LiveWarning({ live, what = 'these standings' }) {
  if (live !== 'offline') return null;
  return (
    <p className="live-warning" role="status">
      ⚠ Live updates are down — {what} refresh every {OFFLINE_POLL_MS / 1000} seconds
      until they are back.
    </p>
  );
}
