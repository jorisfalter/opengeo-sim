// An aerodrome's lit shapes, from whichever OpenStreetMap answer there is.
//
// scripts/build-nightscape.mjs bakes a field's taxiways, aprons, stop bars,
// terminals, street lamps and roads into public/fly/nightscape/, and
// nightscape.js lays the lamps. That is forty-four fields. Every other field
// the simulator lands at already has its taxiways and aprons in the browser
// by the time it is dark: osmpaving.js asks OpenStreetMap for them to draw
// the concrete. They are the same ways the baker asks for, so the blue edges,
// the green centrelines and the apron floodlights can be laid from them at
// no cost to anybody's server. Stop bars and terminals are not in that
// answer, so a field done this way has none; the runway lights are
// lights.js's and do not depend on any of this.
//
// No Cesium in here: scripts/test-nightscape.mjs runs it in node, and the
// baker uses the same simplify and the same floodlight grid.

const M_PER_DEG = 111320;
const FLOOD_SPACING_M = 180; // apron floodlight masts stand about this far apart
export const SIMPLIFY_M = 2; // Douglas-Peucker tolerance along a taxiway

const round6 = (value) => Math.round(value * 1e6) / 1e6;
const metresPerLon = (lat) => M_PER_DEG * Math.cos((lat * Math.PI) / 180);

/** Perpendicular distance from [lat, lon] to a segment, in metres. */
function offLine(point, a, b, lat0) {
  const mx = metresPerLon(lat0);
  const px = (point[1] - a[1]) * mx;
  const py = (point[0] - a[0]) * M_PER_DEG;
  const bx = (b[1] - a[1]) * mx;
  const by = (b[0] - a[0]) * M_PER_DEG;
  const len = bx * bx + by * by;
  if (len === 0) return Math.hypot(px, py);
  const t = Math.max(0, Math.min(1, (px * bx + py * by) / len));
  return Math.hypot(px - bx * t, py - by * t);
}

/** Douglas-Peucker on [lat, lon] points: keep the corners, drop the points on the line. */
export function simplify(points, tolerance, lat0) {
  if (points.length < 3) return points;
  let worst = 0;
  let at = 0;
  for (let i = 1; i < points.length - 1; i += 1) {
    const d = offLine(points[i], points[0], points[points.length - 1], lat0);
    if (d > worst) {
      worst = d;
      at = i;
    }
  }
  if (worst <= tolerance) return [points[0], points[points.length - 1]];
  return [
    ...simplify(points.slice(0, at + 1), tolerance, lat0).slice(0, -1),
    ...simplify(points.slice(at), tolerance, lat0),
  ];
}

/**
 * Where to stand the floodlight masts over an apron, a ring of [lat, lon].
 *
 * A real apron is lit from masts around its edge, thirty metres up, throwing
 * overlapping pools across the stands. Rather than model that, the polygon is
 * covered with a grid at the spacing masts actually use and the points that
 * fall inside it are kept. On a long narrow apron that gives a row; on a
 * square one, a square — which is what is there.
 */
export function floodsFor(ring) {
  const lats = ring.map((p) => p[0]);
  const lons = ring.map((p) => p[1]);
  const [south, north] = [Math.min(...lats), Math.max(...lats)];
  const [west, east] = [Math.min(...lons), Math.max(...lons)];
  const lat0 = (south + north) / 2;
  const stepLat = FLOOD_SPACING_M / M_PER_DEG;
  const stepLon = FLOOD_SPACING_M / metresPerLon(lat0);
  const inside = (lat, lon) => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const a = ring[i];
      const b = ring[j];
      if ((a[0] > lat) !== (b[0] > lat)
        && lon < ((b[1] - a[1]) * (lat - a[0])) / (b[0] - a[0]) + a[1]) hit = !hit;
    }
    return hit;
  };
  const out = [];
  for (let lat = south + stepLat / 2; lat < north; lat += stepLat) {
    for (let lon = west + stepLon / 2; lon < east; lon += stepLon) {
      if (inside(lat, lon)) out.push([round6(lat), round6(lon)]);
    }
  }
  // A small apron falls through the grid entirely; it still has lights on it.
  if (!out.length && ring.length) {
    out.push([round6(lats.reduce((a, b) => a + b) / lats.length),
      round6(lons.reduce((a, b) => a + b) / lons.length)]);
  }
  return out;
}

/**
 * A field's nightscape from its pavement: osmpaving.js' payload (baked or
 * fetched) in the shape of a baked nightscape file.
 *
 * Taxiway centrelines become taxiways — not taxilanes, which are the lanes
 * across an apron and are lit by the apron's masts, which is also what the
 * baker leaves out — and aprons become floodlight masts. Surfaces the index
 * drew (`drawn`) are runways and carry nothing here. An outline of a taxiway
 * (`area:aeroway`) is skipped: the same taxiway is nearly always mapped as a
 * centreline too, and edge lamps round an outline would stand in its middle.
 *
 * @returns {object|null} null when there is nothing to light
 */
export function fieldFromPaving(paving, airport) {
  const lat = airport.lat;
  const lon = airport.lon;
  const taxiways = [];
  const floods = [];
  for (const s of paving?.surfaces ?? []) {
    if (s.drawn || !Array.isArray(s.points) || s.points.length < 2) continue;
    if (s.kind === 'taxiway' && !s.area) {
      const line = simplify(s.points, SIMPLIFY_M, lat).map(([a, b]) => [round6(a), round6(b)]);
      if (line.length > 1) taxiways.push(line);
    } else if (s.kind === 'apron' && s.points.length >= 3) {
      floods.push(...floodsFor(s.points));
    }
  }
  if (!taxiways.length && !floods.length) return null;
  return {
    icao: String(airport.ident ?? paving?.icao ?? '').toUpperCase(),
    lat: round6(lat),
    lon: round6(lon),
    from: 'paving',
    source: 'OpenStreetMap contributors, ODbL',
    taxiways,
    holds: [],
    floods,
    terminals: [],
    lamps: [],
    roads: [],
    obstructions: [],
  };
}
