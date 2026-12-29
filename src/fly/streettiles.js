// Street lamps for anywhere on earth: which roads are lit, and where the lamps stand.
//
// The baked fields carry their street lamps as OpenStreetMap maps them, for
// the four kilometres round the aerodrome. Everywhere else a town at night
// had lit windows at most and dark streets between them, and from a
// thousand feet it is the streets that make a town read as a town: lines
// of warm points in the pattern of the roads, and the fields between dark.
//
// OpenStreetMap's seven million mapped lamps are too thin a layer to use
// everywhere (most towns have none mapped), but the roads are mapped nearly
// everywhere, and so is what the land round them is: whether a road runs
// through a residential or commercial area or through fields. A street in
// a built-up area is lit and a lane between two farms is not, and that rule
// is most of what a Black Marble photograph shows. So the lamps are laid
// along the roads of OpenFreeMap's vector tiles (the OpenMapTiles schema,
// OSM data, no key, open CORS) wherever the road lies in built-up land, one
// every forty metres, which is how far apart street lamps stand.
//
// One zoom-13 tile per cell, the same cells the building stream uses: it
// carries every residential street (`minor`) and the land use, and is 30 to
// 190 kB on the wire. The tile has buildings as well, but at zoom 13 they
// are merged into one shape, so it is the land use that says "town".
//
// No Cesium in here, so scripts/test-streets.mjs runs it in node.
import { decodeLines, decodeTile, tileBounds, tileToLonLat } from './vectortile.js';
import { steadyFetch } from './steadyfetch.js';

export const STREETS_TILEJSON = 'https://tiles.openfreemap.org/planet';
export const STREETS_CREDIT = 'Street lamps: OpenFreeMap © OpenMapTiles, © OpenStreetMap contributors';
export const STREET_ZOOM = 13;

const EARTH = 40075016.686;
// Street lamps stand 30 to 50 m apart on a residential street; forty is the
// middle, and from the air the spacing is what makes a line read as lamps.
export const LAMP_SPACING_M = 40;

// The roads that carry lamps when they run through a town. Service roads,
// tracks and paths do not: a car park or a footpath is lit sometimes and
// mapped as a line always, and lit as a line it doubles the density of a
// town. Tunnels are lit inside, where nobody above can see it.
export const LIT_CLASSES = new Set([
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor',
]);
// What counts as built-up. OpenMapTiles' `landuse` classes.
export const BUILT_CLASSES = new Set([
  'residential', 'commercial', 'industrial', 'retail', 'suburb', 'quarter',
  'neighbourhood', 'garages', 'bus_station', 'school', 'university', 'college',
  'hospital', 'kindergarten', 'library',
]);
// A share of the lamps are LED now, the rest sodium. A third is roughly
// where European towns were in 2025; elsewhere it varies, and a town of
// two colours reads more like a town than a town of one.
export const LED_SHARE = 0.35;

/**
 * The tile URL template for OpenFreeMap's current planet, from its
 * TileJSON. Read rather than written down: the path carries the build date
 * and an old one stops being served.
 */
export async function findStreetTiles(fetchImpl = steadyFetch) {
  const res = await fetchImpl(STREETS_TILEJSON);
  if (!res.ok) throw new Error(`TileJSON HTTP ${res.status}`);
  const json = await res.json();
  const template = (json.tiles ?? []).find((t) => typeof t === 'string' && t.includes('{z}'));
  if (!template) throw new Error('no tile URL in the TileJSON');
  return template;
}

export const tileUrl = (template, z, x, y) => template
  .replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));

/** A stable 0..1 from two numbers, so a lamp is the same colour every visit. */
function hashed(a, b) {
  let h = (Math.round(a) * 374761393 + Math.round(b) * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Whether [u, v] is inside a polygon given as [outer, ...holes]. */
function insidePolygon(polygon, u, v) {
  let hit = false;
  for (const ring of polygon) {
    let inRing = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if ((yi > v) !== (yj > v) && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) inRing = !inRing;
    }
    // Inside the outer ring and inside a hole is outside.
    if (inRing) hit = !hit;
  }
  return hit;
}

/**
 * The street lamps of one tile.
 *
 * Lamps are laid in tile units along every lit road, kept only inside the
 * tile square (a tile carries a buffer, and a lamp on the line would stand
 * twice) and inside built-up land, then thinned evenly to `cap`.
 *
 * @returns {{lamps: Float64Array, led: Uint8Array, count: number, litKm: number}}
 *   lamps flat [lat, lon, lat, lon, ...]; led 1 where the lamp is white
 */
export function streetLamps(bytes, z, x, y, { cap = 5000, spacing = LAMP_SPACING_M } = {}) {
  const [south, , north] = tileBounds(z, x, y);
  const midLat = (south + north) / 2;
  const tileMetres = (EARTH * Math.cos((midLat * Math.PI) / 180)) / 2 ** z;
  const built = decodeTile(bytes, ['landuse'])
    .filter((f) => BUILT_CLASSES.has(f.props.class))
    .flatMap((f) => f.polygons.map((polygon) => {
      let minU = Infinity; let minV = Infinity; let maxU = -Infinity; let maxV = -Infinity;
      for (const [u, v] of polygon[0]) {
        if (u < minU) minU = u; if (u > maxU) maxU = u;
        if (v < minV) minV = v; if (v > maxV) maxV = v;
      }
      return { polygon, minU, minV, maxU, maxV };
    }));
  const inTown = (u, v) => built.some((b) => u >= b.minU && u <= b.maxU && v >= b.minV && v <= b.maxV
    && insidePolygon(b.polygon, u, v));

  const spots = []; // u, v, extent triples
  let litM = 0;
  for (const road of decodeLines(bytes, ['transportation'])) {
    const { props, extent } = road;
    if (!LIT_CLASSES.has(props.class) || props.brunnel === 'tunnel') continue;
    const step = (spacing / tileMetres) * extent;
    for (const line of road.lines) {
      // Half a step in, so two roads meeting at a junction do not both put
      // a lamp on the same point.
      let carry = step / 2;
      for (let i = 1; i < line.length; i += 1) {
        const [ax, ay] = line[i - 1];
        const [bx, by] = line[i];
        const length = Math.hypot(bx - ax, by - ay);
        if (length <= 0) continue;
        let s = carry;
        for (; s < length; s += step) {
          const u = ax + ((bx - ax) * s) / length;
          const v = ay + ((by - ay) * s) / length;
          if (u < 0 || v < 0 || u >= extent || v >= extent) continue;
          if (!inTown(u, v)) continue;
          spots.push(u, v, extent);
          litM += spacing;
        }
        carry = s - length;
      }
    }
  }
  const all = spots.length / 3;
  const stride = all > cap ? all / cap : 1;
  const keep = Math.min(all, cap);
  const lamps = new Float64Array(keep * 2);
  const led = new Uint8Array(keep);
  for (let k = 0; k < keep; k += 1) {
    const i = Math.floor(k * stride) * 3;
    const [lon, lat] = tileToLonLat(z, x, y, spots[i], spots[i + 1], spots[i + 2]);
    lamps[k * 2] = lat;
    lamps[k * 2 + 1] = lon;
    led[k] = hashed(spots[i] * 7, spots[i + 1] * 13) < LED_SHARE ? 1 : 0;
  }
  // Of road, not of lamps: what the town has lit, before the cap thinned it.
  return { lamps, led, count: keep, litKm: litM / 1000 };
}

const EMPTY = () => ({ lamps: new Float64Array(0), led: new Uint8Array(0), count: 0, litKm: 0 });

/**
 * Fetching and laying, without the drawing: what streetworker.js runs.
 *
 * The TileJSON is read once; a failure to read it is `fatal`, so the caller
 * stops asking for a while instead of retrying a service that is down. A
 * tile that is not there (the sea, beyond the edge of the map) is empty.
 */
export function createStreetLoader({ fetchImpl = steadyFetch, template = null } = {}) {
  let found = template ? Promise.resolve(template) : null;
  return {
    async load({ z, x, y, cap }, signal) {
      if (!found) {
        found = findStreetTiles(fetchImpl);
        found.catch(() => { found = null; });
      }
      let url;
      try {
        url = await found;
      } catch (error) {
        error.fatal = true;
        throw error;
      }
      const res = await fetchImpl(tileUrl(url, z, x, y), { signal });
      if (res.status === 204 || res.status === 404) return EMPTY();
      if (!res.ok) throw new Error(`street tile HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      return bytes.length ? streetLamps(bytes, z, x, y, { cap }) : EMPTY();
    },
  };
}
