import { useEffect, useState } from 'react';
import { WORLD } from '../../lib/regionWorld.js';

// The eleven region outlines, as SVG paths (tools/region_map.py). Fetched
// rather than imported, so they stay out of the app bundle for the modes that
// never draw them, and only once however many maps a page shows.
let request;
export default function useRegionAreas() {
  const [areas, setAreas] = useState(null);
  useEffect(() => {
    let live = true;
    request ??= fetch(`${import.meta.env.BASE_URL}${WORLD.areas}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    request.then((a) => { if (live) setAreas(a); });
    return () => { live = false; };
  }, []);
  return areas;
}
