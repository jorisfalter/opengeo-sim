// What is already standing where a windsock would go.
//
// The rule in windsock.js knows the runways and nothing else, and beside a
// runway there is often a taxiway, and on an atoll the sea. The street map
// the lamps, the trees and the cars are read from (streettiles.js, the same
// zoom, so the browser mostly has the tile already) has all of it.
import { choices } from './windsock.js';
import { STREET_ZOOM, findStreetTiles, tileUrl } from './streettiles.js';
import { decodeLines, decodeTile, tileAt, tileToLonLat } from './vectortile.js';
import { steadyFetch } from './steadyfetch.js';

const M = 111320;
// Metres to keep from the middle of a line, and from the edge of a surface.
const LINE_M = { runway: 45, taxiway: 25, taxilane: 25, road: 14 };
const EDGE_M = 8;
// A place is only asked about if it is near one of the choices.
const REACH_M = 60;

/**
 * What one tile says about these spots (`{ lat, lon }` each): the ones that
 * are taken, as a Set of the spots themselves.
 */
export function takenIn(bytes, { z, x, y }, spots) {
  const taken = new Set();
  if (!spots.length || !bytes.length) return taken;
  const [lon0, lat0] = tileToLonLat(z, x, y, 0, 0, 1);
  const [lon1, lat1] = tileToLonLat(z, x, y, 1, 1, 1);
  const here = spots.map((spot) => ({ spot, u: (spot.lon - lon0) / (lon1 - lon0), v: (spot.lat - lat0) / (lat1 - lat0) }));
  const metres = (lat0 - lat1) * M;
  /** Metres from a spot to a run of points, and whether it is inside them. */
  const look = (points, extent, { u, v }) => {
    let best = Infinity;
    let inside = false;
    for (let i = 1; i < points.length; i += 1) {
      const ax = (points[i - 1][0] / extent - u) * metres;
      const ay = (points[i - 1][1] / extent - v) * metres;
      const dx = (points[i][0] / extent - u) * metres - ax;
      const dy = (points[i][1] / extent - v) * metres - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
      best = Math.min(best, Math.hypot(ax + dx * t, ay + dy * t));
      if ((ay > 0) !== (ay + dy > 0) && (dx * -ay) / dy + ax > 0) inside = !inside;
    }
    return { best, inside };
  };
  const nearBox = (points, extent) => {
    let [w, n, e, s] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [px, py] of points) {
      if (px < w) w = px; if (px > e) e = px;
      if (py < n) n = py; if (py > s) s = py;
    }
    const pad = REACH_M / metres;
    return here.filter(({ spot, u, v }) => !taken.has(spot)
      && u > w / extent - pad && u < e / extent + pad && v > n / extent - pad && v < s / extent + pad);
  };
  for (const { layer, extent, props, lines } of decodeLines(bytes, ['aeroway', 'transportation'])) {
    if (props.brunnel === 'tunnel') continue;
    const keep = layer === 'aeroway' ? LINE_M[props.class] : LINE_M.road;
    if (!keep) continue;
    for (const line of lines) {
      for (const at of nearBox(line, extent)) if (look(line, extent, at).best < keep) taken.add(at.spot);
    }
  }
  for (const { layer, extent, props, polygons } of decodeTile(bytes, ['aeroway', 'water', 'building'])) {
    // The aerodrome's own grounds are a surface too, and everything is on it.
    if (layer === 'aeroway' && !['runway', 'taxiway', 'apron'].includes(props.class)) continue;
    for (const polygon of polygons) {
      for (const at of nearBox(polygon[0], extent)) {
        const rings = polygon.map((ring) => look([...ring, ring[0]], extent, at));
        // Even-odd: in the outer ring and in a hole is on dry land again.
        const inside = rings.filter((ring) => ring.inside).length % 2 === 1;
        if (inside || rings.some((ring) => ring.best < EDGE_M)) taken.add(at.spot);
      }
    }
  }
  return taken;
}

/** Asks the tiles round a field, and answers with `taken(lat, lon)` for `socksFor`. */
export function createSockGround({ fetchImpl = steadyFetch } = {}) {
  let found = null;
  return async (airport) => {
    if (!found) {
      found = findStreetTiles(fetchImpl);
      found.catch(() => { found = null; });
    }
    const template = await found;
    const spots = choices(airport).flat();
    const tiles = new Map();
    for (const spot of spots) {
      const tile = tileAt(spot.lat, spot.lon, STREET_ZOOM);
      const key = `${tile.x}/${tile.y}`;
      if (!tiles.has(key)) tiles.set(key, { tile, spots: [] });
      tiles.get(key).spots.push(spot);
    }
    const taken = new Set();
    await Promise.all([...tiles.values()].map(async ({ tile, spots: inside }) => {
      const res = await fetchImpl(tileUrl(template, tile.z, tile.x, tile.y));
      // No tile is no map there, which takes nothing.
      if (res.status === 204 || res.status === 404) return;
      if (!res.ok) throw new Error(`tile HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      for (const spot of takenIn(bytes, tile, inside)) taken.add(`${spot.lat},${spot.lon}`);
    }));
    return (lat, lon) => taken.has(`${lat},${lon}`);
  };
}
