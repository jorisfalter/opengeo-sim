// Buildings for anywhere on earth: which tiles, and what is in one.
//
// The baked boxes in public/scenery are a few dozen places. Everywhere else
// the ground was flat, and "bake another box" does not scale to every field
// somebody might land at. So outside the boxes the buildings are read on
// demand from Overture Maps' buildings archive: one PMTiles file on a CDN,
// read with range requests, open CORS, ODbL. Measured against OpenFreeMap's
// OSM vector tiles and against Overpass before choosing it, see
// docs/buildings.md — the deciding number was coverage where OSM is thin:
// around Kumasi 21,499 footprints in nine tiles against OSM's 2,081, because
// Overture merges Google's and Microsoft's machine-traced buildings in.
//
// This file has no Cesium and no DOM in it, so the same code runs in the
// worker that decodes tiles, in the main thread when there is no worker, and
// in a Node test. Two things live here:
//
// - `plan`: which tiles should be standing around the aeroplane, and at
//   which detail. Two levels of one quadtree. Close by, a zoom-13 cell is
//   drawn from its four zoom-14 children, which carry every footprint and
//   its height. Further out the cell is drawn from its own zoom-13 tile,
//   which Overture thins to the larger footprints and strips of heights —
//   about a twentieth of the bytes, and exactly the massing a town has at
//   five to ten kilometres. A cell is drawn at one level or the other,
//   never both, so a building cannot stand twice.
// - `footprints`: one decoded tile turned into what a primitive needs —
//   rings in degrees, a height, a footprint — sorted by volume and cut to a
//   budget, the same rule the bake uses.
import { clipRing, decodeTile, openPMTiles, ringArea, tileAt, tileBounds, tileToLonLat } from './vectortile.js';
import { PHOTO_MAX_ZOOM, photoReader, roofColours } from './roofcolour.js';
import { roofOf } from './roofs.js';
import { inEurope, isSpireHeight, naveHeight } from './steepletiles.js';
import { steadyFetch } from './steadyfetch.js';

export const BUILDINGS_CREDIT = '© Overture Maps Foundation, buildings ODbL (OpenStreetMap, Google Open Buildings, Microsoft)';

/** The release list. Overture keeps only the last two releases online; older ones answer 410. */
export const STAC_CATALOG = 'https://stac.overturemaps.org/catalog.json';
export const archiveFor = (release, theme = 'buildings') => `https://tiles.overturemaps.org/${release}/${theme}.pmtiles`;

/**
 * Archive URLs to try, newest first, from the STAC catalogue.
 *
 * Discovered rather than written down because a written-down release stops
 * existing within two months; that is a page that silently loses every
 * building in the world on a date nobody remembers.
 */
export async function findArchives(fetchImpl = steadyFetch, theme = 'buildings') {
  const res = await fetchImpl(STAC_CATALOG);
  if (!res.ok) throw new Error(`STAC HTTP ${res.status}`);
  const catalog = await res.json();
  const releases = (catalog.links ?? [])
    .filter((l) => l.rel === 'child')
    .map((l) => /\/(\d{4}-\d{2}-\d{2}\.\d+)\/catalog\.json$/.exec(l.href ?? '')?.[1])
    .filter(Boolean)
    .sort()
    .reverse();
  if (!releases.length) throw new Error('no Overture release in the catalogue');
  return releases.map((release) => archiveFor(release, theme));
}

const METERS_PER_DEGREE = 111320;
const EARTH = 40075016.686;
export const NEAR_ZOOM = 14;
export const FAR_ZOOM = 13;

/** Metres from a point to the nearest edge of a bbox, 0 inside. */
export function distanceToBox([south, west, north, east], lat, lon) {
  const dLat = Math.max(south - lat, 0, lat - north) * METERS_PER_DEGREE;
  const dLon = Math.max(west - lon, 0, lon - east) * METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
  return Math.hypot(dLat, dLon);
}

/**
 * The cells that should be standing around a point.
 *
 * A cell is a zoom-13 tile. It is `near` (drawn from its four zoom-14
 * children) within `near` metres and `far` (drawn from itself) within `far`.
 * Ordered nearest first, which is the order to fetch them in. `maxCells`
 * is the memory bound: the far ring is cut from the outside in.
 *
 * @returns {{key: string, x: number, y: number, mode: 'near'|'far', distance: number, bbox: number[]}[]}
 */
export function plan(lat, lon, { near = 1500, far = 6500, maxCells = 40 } = {}) {
  const z = FAR_ZOOM;
  const n = 2 ** z;
  const centre = tileAt(lat, lon, z);
  const cellMetres = (EARTH * Math.cos((lat * Math.PI) / 180)) / n;
  const reach = Math.ceil(far / Math.max(200, cellMetres)) + 1;
  const cells = [];
  for (let dy = -reach; dy <= reach; dy += 1) {
    const y = centre.y + dy;
    if (y < 0 || y >= n) continue;
    for (let dx = -reach; dx <= reach; dx += 1) {
      const x = (((centre.x + dx) % n) + n) % n;
      const bbox = tileBounds(z, x, y);
      const distance = distanceToBox(bbox, lat, lon);
      if (distance > far) continue;
      cells.push({ key: `${z}/${x}/${y}`, x, y, mode: distance <= near ? 'near' : 'far', distance, bbox });
    }
  }
  cells.sort((a, b) => a.distance - b.distance);
  return cells.slice(0, maxCells);
}

/** The tiles a cell is drawn from at its mode. */
export const tilesOf = (cell) => (cell.mode === 'far'
  ? [{ z: FAR_ZOOM, x: cell.x, y: cell.y }]
  : [0, 1].flatMap((dy) => [0, 1].map((dx) => ({ z: NEAR_ZOOM, x: cell.x * 2 + dx, y: cell.y * 2 + dy }))));

// How tall, when the archive does not say. The same table the bake uses
// (scripts/scenery-boxes.mjs), so a house is the same house either side of
// a box edge (but for a church, which goes by its size here); and for the many footprints that carry no type at all — which
// is nearly every machine-traced one — a guess from the footprint, because
// a 40 m² roof in Kumasi is one storey and an 8 m box would make the town
// twice as tall as it is.
const BY_TYPE = {
  cathedral: 30, hangar: 10, terminal: 12,
  apartments: 14, residential: 9, house: 7, detached: 7, bungalow: 5,
  hotel: 15, commercial: 9, retail: 7, industrial: 10, warehouse: 9,
  barn: 7, farm: 8, chalet: 9, garage: 3, garages: 3, shed: 3, roof: 3,
  school: 9, hospital: 18, office: 16, tower: 25,
};

/** Metres, from Overture's properties and the footprint in m². Exported for the test. */
export function heightOf(props, area) {
  const h = props.height;
  if (Number.isFinite(h) && h > 1 && h < 900) return h;
  const floors = props.num_floors;
  if (Number.isFinite(floors) && floors > 0 && floors < 250) return floors * 3 + 1.5;
  // By the churches that were measured; their tower is steepletiles.js'.
  if (props.class === 'church' || props.class === 'chapel') return naveHeight(area);
  const typed = BY_TYPE[props.class] ?? BY_TYPE[props.subtype];
  if (typed) return typed;
  if (area < 100) return 4.5;
  if (area < 400) return 7;
  return 9;
}

/**
 * How far down the walls go below the ground at a building's middle: the
 * fall over half its footprint, on a slope of `relief` metres in a lattice
 * square `square` metres wide. Three times the average slope, because a
 * street in a hill town is steeper than the hill, and no more than 12 m.
 */
export const wallDepth = (relief, square, area) =>
  1.5 + Math.min(12, 3 * (relief / square) * Math.sqrt(area) * 0.7);

const CHURCHES = new Set(['church', 'chapel', 'cathedral']);

const MIN_FOOTPRINT = 30; // m²: below this it is a shed or a tracing error

/**
 * Footprints that a model traced off a photograph rather than a person drew.
 *
 * Overture fills the gaps in OSM with Google's and Microsoft's machine-traced
 * buildings, which is what puts Kumasi on the map — and what puts a 5,000 m²
 * nine-metre block on runway 11 at George, 260 m past the threshold, where
 * you start: a model looking at piano keys, runway numbers and touchdown
 * marks from above sees roofs.
 * Measured 2026-12-24 at 90 hard-runway fields drawn at random, fifteen a
 * continent (`npm run test:buildings -- --runways 15 11`): 86 footprints
 * with their middle on a runway strip, at 28 of the 90 fields, and 82 of
 * them traced. A person mapping in OSM does not put a house on a runway —
 * the four that are left are OSM's, at two fields, and more likely a runway
 * OurAirports plotted a little off than a roof — so only these two sources
 * are thrown off it.
 */
const TRACED = new Set(['Google Open Buildings', 'Microsoft ML Buildings']);

// How far past its declared edges and ends a runway keeps a traced
// footprint off: OurAirports' ends are hand-plotted, and the threshold bars
// and the runway number are what gets traced. Twenty metres beyond the edge
// is still inside the runway strip ICAO keeps clear: at least 40 m either
// side of the centreline on the smallest paved runway, 75 m or more on an
// instrument runway. The width is capped at 100 m against a typo.
const STRIP_SIDE = 20;
const STRIP_END = 30;

/**
 * The runways that could reach into a tile, as strips to keep clear.
 *
 * `airports` are airports.js' records. A runway whose two plotted ends do not
 * measure its declared length is not trusted to say where it lies — the same
 * rule as `plainLine` — and keeps nothing clear. Grass, water and gravel
 * strips are not drawn as pavement and are not where the traced roofs are.
 *
 * @returns {{lat1: number, lon1: number, lat2: number, lon2: number, half: number}[]}
 *   `half` is half the width plus the margin, in metres
 */
export function runwayStrips(airports, [south, west, north, east]) {
  const out = [];
  const pad = 0.05; // degrees: a strip whose ends are outside the tile can still cross it
  for (const airport of airports ?? []) {
    for (const r of airport.runways ?? []) {
      if (r.surface !== 'hard' && r.surface !== 'other') continue;
      const { leLat: lat1, leLon: lon1, heLat: lat2, heLon: lon2 } = r;
      if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) continue;
      if (Math.max(lat1, lat2) < south - pad || Math.min(lat1, lat2) > north + pad) continue;
      if (Math.max(lon1, lon2) < west - pad || Math.min(lon1, lon2) > east + pad) continue;
      const k = Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180);
      const span = Math.hypot((lat2 - lat1) * METERS_PER_DEGREE, (lon2 - lon1) * METERS_PER_DEGREE * k);
      const length = (r.lengthFt ?? 0) * 0.3048;
      if (!(span > 100) || !(length > 0) || Math.abs(span - length) > Math.max(150, length * 0.35)) continue;
      const width = Number.isFinite(r.widthFt) && r.widthFt > 0 ? r.widthFt * 0.3048 : 30;
      out.push({ lat1, lon1, lat2, lon2, half: Math.min(width, 100) / 2 + STRIP_SIDE });
    }
  }
  return out;
}

/** Whether a point is on any of `runwayStrips`' strips. Exported for the test. */
export function onRunway(lat, lon, strips) {
  for (const { lat1, lon1, lat2, lon2, half } of strips) {
    const k = Math.cos((lat1 * Math.PI) / 180);
    const ax = (lon2 - lon1) * k;
    const ay = lat2 - lat1;
    const px = (lon - lon1) * k;
    const py = lat - lat1;
    const length = Math.hypot(ax, ay) * METERS_PER_DEGREE;
    const along = ((px * ax + py * ay) / Math.hypot(ax, ay)) * METERS_PER_DEGREE;
    const across = (Math.abs(px * ay - py * ax) / Math.hypot(ax, ay)) * METERS_PER_DEGREE;
    if (along > -STRIP_END && along < length + STRIP_END && across < half) return true;
  }
  return false;
}

// The same tracing on the rest of the airfield: yellow taxi lines, parked
// aeroplanes. Larger than this it may be a hangar nobody has mapped, and then
// only its middle on a taxiway counts and an apron does not.
const PARKED_MAX_M2 = 1500;

/**
 * A field's taxiways, aprons and overruns, as ground no traced roof stands on.
 *
 * The runways are known from the index before the first tile is asked for;
 * these come with the pavement (osmpaving.js), often after the buildings.
 * Measured 2026-12-28 at Fuerteventura, where Joris taxied into one: 37
 * traced footprints on the taxiways and eight on the apron, none of them
 * drawn by a person.
 *
 * @param {Array<object>} surfaces  the paving payload's
 * @param {(s: object) => number} widthOf  paving.js'
 * @returns {{bounds: number[], items: object[]}|null}
 */
export function pavedGround(surfaces, widthOf) {
  const items = [];
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of surfaces ?? []) {
    if (!Array.isArray(s.points) || s.points.length < 2) continue;
    const half = s.area ? 0 : widthOf(s) / 2;
    const padLat = half / METERS_PER_DEGREE;
    const padLon = padLat / Math.cos((s.points[0][0] * Math.PI) / 180);
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [la, lo] of s.points) {
      box[0] = Math.min(box[0], la - padLat);
      box[1] = Math.min(box[1], lo - padLon);
      box[2] = Math.max(box[2], la + padLat);
      box[3] = Math.max(box[3], lo + padLon);
    }
    for (const i of [0, 1]) bounds[i] = Math.min(bounds[i], box[i]);
    for (const i of [2, 3]) bounds[i] = Math.max(bounds[i], box[i]);
    items.push({ box, half, area: Boolean(s.area), apron: s.kind === 'apron', points: s.points });
  }
  return items.length ? { bounds, items } : null;
}

const within = ([s, w, n, e], lat, lon) => lat >= s && lat <= n && lon >= w && lon <= e;

/** Whether a point is on one item of `pavedGround`, `inM` metres in from the edge. */
function onItem(item, lat, lon, inM) {
  if (!within(item.box, lat, lon)) return false;
  const pts = item.points;
  if (item.area) {
    let hit = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
      const [yi, xi] = pts[i];
      const [yj, xj] = pts[j];
      if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  }
  const k = Math.cos((lat * Math.PI) / 180) * METERS_PER_DEGREE;
  for (let i = 1; i < pts.length; i += 1) {
    const ax = (pts[i - 1][1] - lon) * k;
    const ay = (pts[i - 1][0] - lat) * METERS_PER_DEGREE;
    const dx = (pts[i][1] - pts[i - 1][1]) * k;
    const dy = (pts[i][0] - pts[i - 1][0]) * METERS_PER_DEGREE;
    const n = dx * dx + dy * dy;
    const t = n ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / n)) : 0;
    if (Math.hypot(ax + t * dx, ay + t * dy) < item.half - inM) return true;
  }
  return false;
}

/** Whether a point is on any pavement of a field. */
export const onPaved = (ground, lat, lon) => within(ground.bounds, lat, lon)
  && ground.items.some((item) => onItem(item, lat, lon, 0));

/** Whether a traced footprint ({ lat, lon, area, rings }) is really pavement. */
export function tracedOnPaved(ground, b) {
  const [s, w, n, e] = ground.bounds;
  if (b.lat < s - 0.001 || b.lat > n + 0.001 || b.lon < w - 0.001 || b.lon > e + 0.001) return false;
  const small = b.area < PARKED_MAX_M2;
  const ring = b.rings[0];
  return ground.items.some((item) => {
    if (item.apron && !small) return false;
    if (onItem(item, b.lat, b.lon, 0)) return true;
    if (!small || item.area) return false;
    // A corner over the edge of a taxiway is in the way of a wheel.
    for (let i = 0; i < ring.length; i += 2) if (onItem(item, ring[i + 1], ring[i], 2)) return true;
    return false;
  });
}

/**
 * The buildings of one tile, ready to extrude.
 *
 * Rings are cut at the tile edge (a tile carries a buffer, and a building
 * on the line would otherwise be drawn twice, overlapping), turned into
 * degrees, and the set is sorted by volume and cut to `cap`.
 *
 * `skip(lat, lon)` drops a building by its centroid: that is how a baked
 * box keeps its own buildings and the stream does not add a second copy.
 * `runways` (from `runwayStrips`) drops a traced footprint whose centroid is
 * on a runway, before the cap, so the cap is not spent on them.
 *
 * @returns {{lat: number, lon: number, h: number, area: number, rings: number[][], traced?: boolean,
 *   cut?: boolean, shape?: string, kind?: string, roof?: number, cap?: object}[]}
 *   rings flat [lon, lat, lon, lat, ...], outer first; `cut` if the tile's
 *   edge runs through it; `shape` and `kind` what the data calls its roof
 *   and the building. The loader adds `roof` (0xRRGGBB) when the photograph
 *   under the tile could be read, and `cap` (roofs.js) if its roof slopes
 */
export function footprints(bytes, z, x, y, { cap = 2000, minArea = MIN_FOOTPRINT, skip = null, runways = [] } = {}) {
  const features = decodeTile(bytes, ['building']);
  const [south, , north] = tileBounds(z, x, y);
  const midLat = (south + north) / 2;
  const out = [];
  for (const f of features) {
    const p = f.props;
    if (p.is_underground || (Number.isFinite(p.min_height) && p.min_height > 0)) continue;
    const unit = (EARTH * Math.cos((midLat * Math.PI) / 180)) / 2 ** z / f.extent;
    for (const polygon of f.polygons) {
      const outer = clipRing(polygon[0], f.extent);
      if (outer.length < 3) continue;
      const area = Math.abs(ringArea(outer)) * unit * unit;
      if (area < minArea) continue;
      let cu = 0;
      let cv = 0;
      for (const [u, v] of outer) { cu += u; cv += v; }
      const [lon, lat] = tileToLonLat(z, x, y, cu / outer.length, cv / outer.length, f.extent);
      if (skip?.(lat, lon)) continue;
      const traced = TRACED.has(p['@geometry_source']);
      if (runways.length && traced && onRunway(lat, lon, runways)) continue;
      // Holes are courtyards; a sliver of one left over from the cut is not.
      const holes = polygon.slice(1).map((r) => clipRing(r, f.extent))
        .filter((r) => r.length >= 3 && Math.abs(ringArea(r)) * unit * unit >= minArea);
      const rings = [outer, ...holes]
        .map((ring) => {
          const flat = new Array(ring.length * 2);
          ring.forEach(([u, v], i) => {
            const [lo, la] = tileToLonLat(z, x, y, u, v, f.extent);
            flat[i * 2] = lo;
            flat[i * 2 + 1] = la;
          });
          return flat;
        });
      const kind = p.class ?? p.subtype;
      // The map may give a church the height of its spire: that is not a block
      // that tall, and steepletiles.js puts the spire on it.
      let h = heightOf(p, area);
      if (CHURCHES.has(kind) && isSpireHeight(h, area) && inEurope(lat, lon)) h = naveHeight(area);
      const cut = outer.some(([u, v]) => u <= 0 || v <= 0 || u >= f.extent || v >= f.extent);
      out.push({
        lat, lon, h, area, rings,
        ...(traced ? { traced } : {}),
        ...(cut ? { cut } : {}),
        ...(p.roof_shape ? { shape: p.roof_shape } : {}),
        ...(kind ? { kind } : {}),
      });
    }
  }
  out.sort((a, b) => b.area * b.h - a.area * a.h);
  if (out.length > cap) out.length = cap;
  return out;
}

/** Whether a point is inside any of a list of [south, west, north, east]. */
const insideAny = (boxes, lat, lon) => boxes.some(([s, w, n, e]) => lat >= s && lat < n && lon >= w && lon < e);

/**
 * The Netherlands, coarsely, as [lat, lon]: where PDOK's 3D tiles already
 * stand every building and the stream must not add a second one.
 *
 * Not providers.js' NETHERLANDS rectangle, because that rectangle runs to
 * 50.6° N and 7.4° E and so holds Antwerp, Brussels, Aachen, Düsseldorf and
 * Cologne, none of which PDOK draws. Drawn a kilometre or two outside the
 * border where it can be: a building in the strip between this line and the
 * real border is missing, which is better than standing twice.
 */
const NL_OUTLINE = [
  [51.38, 3.30], [51.25, 3.38], [51.19, 3.60], [51.19, 3.95], [51.30, 4.22],
  [51.37, 4.30], [51.44, 4.42], [51.44, 4.62], [51.42, 4.80], [51.40, 5.00],
  [51.30, 5.10], [51.26, 5.30], [51.20, 5.55], [51.13, 5.80], [51.00, 5.76],
  [50.86, 5.64], [50.74, 5.66], [50.74, 6.04], [50.86, 6.10], [50.98, 5.96],
  [51.06, 5.94], [51.18, 6.10], [51.30, 6.12], [51.40, 6.24], [51.55, 6.12],
  [51.72, 6.04], [51.86, 6.18], [51.88, 6.40], [51.84, 6.60], [52.00, 6.82],
  [52.15, 6.98], [52.30, 7.08], [52.45, 7.00], [52.65, 6.75], [52.68, 7.08],
  [53.00, 7.22], [53.25, 7.24], [53.35, 7.05], [53.55, 6.60], [53.55, 5.40],
  [53.30, 4.85], [53.00, 4.55], [52.50, 4.45], [52.00, 3.95], [51.70, 3.55],
  [51.50, 3.35],
];

/** Ray casting against NL_OUTLINE. Exported for the test. */
export function inNetherlands(lat, lon) {
  if (lat < 50.7 || lat > 53.6 || lon < 3.2 || lon > 7.3) return false;
  let inside = false;
  for (let i = 0, j = NL_OUTLINE.length - 1; i < NL_OUTLINE.length; j = i, i += 1) {
    const [ai, oi] = NL_OUTLINE[i];
    const [aj, oj] = NL_OUTLINE[j];
    if ((ai > lat) !== (aj > lat) && lon < ((oj - oi) * (lat - ai)) / (aj - ai) + oi) inside = !inside;
  }
  return inside;
}

/**
 * Whether the baked world already has every building a tile could hold:
 * the tile lies inside one box, or (sampled on a 5 × 5 lattice) inside the
 * Netherlands while PDOK stands. Such a tile is not fetched at all — over
 * Schiphol that is forty tiles, megabytes, downloaded only to be thrown away.
 */
export function tileOwned(z, x, y, { boxes = [], netherlands = false } = {}) {
  const [south, west, north, east] = tileBounds(z, x, y);
  if (boxes.some(([s, w, n, e]) => south >= s && north <= n && west >= w && east <= e)) return true;
  if (!netherlands) return false;
  for (let r = 0; r <= 4; r += 1) {
    for (let c = 0; c <= 4; c += 1) {
      if (!inNetherlands(south + ((north - south) * r) / 4, west + ((east - west) * c) / 4)) return false;
    }
  }
  return true;
}

/**
 * Fetching and decoding, without the drawing: what the worker runs.
 *
 * The archive is found once (two small requests: the release list and the
 * archive's header) and then every tile is one range request, plus one
 * leaf directory of a few kilobytes per region. A failure to find any
 * archive is `fatal`, so the caller can stop asking instead of retrying a
 * service that is down; a failure on one tile is not.
 *
 * `photo` reads the base photograph of a tile (roofcolour.js), from which
 * each building takes its roof colour; a photograph that does not come
 * costs the colour and nothing else. `null` (Node, an old browser, `roofs: false` in a request)
 * leaves the buildings without one. `open` is `openPMTiles`, replaceable
 * by a test.
 */
export function createLoader({ fetchImpl = steadyFetch, archives = null, photo = photoReader({ fetchImpl }), open = openPMTiles } = {}) {
  let reader = null;
  const source = () => {
    if (!reader) {
      reader = (async () => {
        const urls = archives ?? await findArchives(fetchImpl);
        let last = null;
        for (const url of urls) {
          const candidate = open(url, { fetchImpl });
          try {
            await candidate.header();
            return candidate;
          } catch (error) {
            last = error;
          }
        }
        throw last ?? new Error('no archive');
      })();
      reader.catch(() => { reader = null; });
    }
    return reader;
  };
  return {
    async load({ z, x, y, cap, boxes = [], netherlands = false, runways = [], roofs = true, sloped = true }, signal) {
      let archive;
      try {
        archive = await source();
      } catch (error) {
        error.fatal = true;
        throw error;
      }
      const bytes = await archive.tile(z, x, y, signal);
      if (!bytes) return [];
      const skip = (lat, lon) => insideAny(boxes, lat, lon) || (netherlands && inNetherlands(lat, lon));
      const buildings = footprints(bytes, z, x, y, { cap, skip, runways });
      // Asked only once there is something to colour: most of the earth's
      // tiles are sea and fields, and theirs would be fetched for nothing.
      if (buildings.length && photo && roofs && z <= PHOTO_MAX_ZOOM) {
        const picture = await photo(z, x, y, signal).catch(() => null);
        if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
        if (picture) roofColours(buildings, picture.pixels, picture.size, z, x, y);
      }
      // Close by only: the far ring's tile has the larger buildings, thinned.
      if (sloped && z >= NEAR_ZOOM) {
        for (const b of buildings) {
          const cap = b.rings.length === 1 && !b.cut ? roofOf(b.rings[0], b) : null;
          if (cap) b.cap = cap;
        }
      }
      return buildings;
    },
  };
}
