import { useSyncExternalStore } from 'react';
import { connectionDown, onConnection } from '../lib/keepTrying.js';

/**
 * "No connection, trying again", at the bottom of whatever is on screen, while
 * the site cannot be reached (lib/keepTrying.js). It goes away by itself.
 */
export default function NoConnection() {
  const down = useSyncExternalStore(onConnection, connectionDown);
  if (!down) return null;
  return <div className="new-version no-connection" role="status">No connection. Trying again…</div>;
}
