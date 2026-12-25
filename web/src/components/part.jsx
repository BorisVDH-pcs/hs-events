import { lazy } from 'react';
import { loadPart } from '../lib/lazyPart.js';

/** In the place of a part that would not load: the rest of the page goes on. */
function PartMissing() {
  return (
    <p className="error" role="alert">
      This part of the site did not load. Check your connection, then{' '}
      <button type="button" className="ghost" onClick={() => window.location.reload()}>reload the page</button>.
    </p>
  );
}

/**
 * A component fetched when it is first drawn (lib/lazyPart.js), or the one
 * called `name` from a file that holds several.
 */
export default function part(load, name = 'default') {
  return lazy(() => loadPart(load).then((m) => ({ default: m[name] }), () => ({ default: PartMissing })));
}
