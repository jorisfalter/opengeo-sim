// The skyline: tall buildings at their real height, from further away than
// the streamed buildings have heights.
//
// buildingstream.js draws every footprint with its height within 1.5 km and,
// out to 6.5 km, the larger footprints from a tile that carries no heights
// at all, so every one of them is a 9 m box. That is right for a suburb and
// wrong for the one thing a city is recognised by from a cockpit: São
// Paulo, Hong Kong and Dubai were a flat carpet until twenty seconds before
// you were over them, and then the towers shot up.
//
// OpenFreeMap's zoom-14 tiles (OpenStreetMap, OpenMapTiles schema; the same
// tiles groundpaint.js paints the streets from, so over most of the world
// they are already in the browser's cache) carry `render_height` on every
// building. Measured 2026-12-25 on the tile over the centre of ten cities:
// buildings of 25 m and more with a height, São Paulo 210 of 250 features,
// Hong Kong 298, Singapore 508, Toronto 427, Dubai 252 (to 828 m), Nairobi
// 155, Frankfurt 130, Istanbul 26, Lagos 21. Overture's own tiles below
// zoom 14 were read at the same ten places: no height on any feature at
// zoom 11, 12 or 13.
//
// So this module reads those tiles and keeps only what stands out above the
// carpet: buildings of TALL_M and more, the ones with most volume above the
// boxes first, cut to a cap per tile. It has no Cesium in it; skyline.js
// draws what it returns.
import { clipRing, decodeTile, ringArea, tileAt, tileBounds, tileToLonLat } from './vectortile.js';
import { distanceToBox, inNetherlands, tileOwned } from './buildingtiles.js';
import { findStreetTiles, tileUrl } from './streettiles.js';
import { steeples } from './steepletiles.js';
import { steadyFetch } from './steadyfetch.js';

export const SKYLINE_CREDIT = 'Skyline: OpenFreeMap © OpenMapTiles, © OpenStreetMap contributors';
export const SKYLINE_ZOOM = 14;
/**
 * What counts as standing out. The far ring's boxes are 9 m, a church 8 to 16
 * and a block of flats 14 (heightOf in buildingtiles.js); six storeys and up is
 * above all of them, and is where a European centre starts to have a roofline.
 */
export const TALL_M = 20;
/** The height the far ring draws when it knows nothing, which is nearly always. */
export const CARPET_M = 9;
const MIN_FOOTPRINT = 50; // m²: a spire or a lift shaft mapped as a part
const EARTH = 40075016.686;

/**
 * The zoom-14 tiles to hold around a point, nearest first.
 *
 * @returns {{key: string, z: number, x: number, y: number, distance: number}[]}
 */
export function skylinePlan(lat, lon, { reach = 9000, maxTiles = 48 } = {}) {
  const z = SKYLINE_ZOOM;
  const n = 2 ** z;
  const centre = tileAt(lat, lon, z);
  const tileMetres = (EARTH * Math.cos((lat * Math.PI) / 180)) / n;
  const span = Math.ceil(reach / Math.max(200, tileMetres)) + 1;
  const tiles = [];
  for (let dy = -span; dy <= span; dy += 1) {
    const y = centre.y + dy;
    if (y < 0 || y >= n) continue;
    for (let dx = -span; dx <= span; dx += 1) {
      const x = (((centre.x + dx) % n) + n) % n;
      const distance = distanceToBox(tileBounds(z, x, y), lat, lon);
      if (distance > reach) continue;
      tiles.push({ key: `${z}/${x}/${y}`, z, x, y, distance });
    }
  }
  tiles.sort((a, b) => a.distance - b.distance);
  return tiles.slice(0, maxTiles);
}

/** The zoom-13 cell of buildingstream.js that a zoom-14 tile lies in. */
export const cellOf = (tile) => `${tile.z - 1}/${tile.x >> 1}/${tile.y >> 1}`;

/**
 * The tall buildings of one OpenMapTiles tile, ready to extrude.
 *
 * A building mapped in parts (a tower on a podium, a setback, a spire) comes
 * as its outline with `hide_3d` set and the parts beside it, each with the
 * height it starts at; the outline is dropped and the parts are kept, so
 * the Burj Khalifa tapers and is not a 828 m slab.
 *
 * `features` is the tile's building layer where it is decoded already, and
 * `without` those of them to leave out.
 *
 * Sorted by the volume above the carpet, because that is what is seen from
 * a distance: a 150 m tower on 900 m² before a 22 m block on 4,000.
 *
 * @returns {{lat: number, lon: number, h: number, from: number, area: number, rings: number[][]}[]}
 *   `h` the height of the roof and `from` of the underside, metres above the
 *   ground (0 for anything that stands on it); rings flat [lon, lat, ...],
 *   outer first
 */
export function towers(bytes, z, x, y, { cap = 300, tall = TALL_M, minArea = MIN_FOOTPRINT, skip = null, features = null, without = null } = {}) {
  const [south, , north] = tileBounds(z, x, y);
  const midLat = (south + north) / 2;
  const out = [];
  for (const f of features ?? decodeTile(bytes, ['building'])) {
    if (without?.has(f)) continue;
    const p = f.props;
    const h = p.render_height;
    if (!Number.isFinite(h) || h < tall || h > 900 || p.hide_3d) continue;
    const from = Number.isFinite(p.render_min_height) && p.render_min_height > 0 ? p.render_min_height : 0;
    if (h - from < 3) continue;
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
      const holes = polygon.slice(1).map((r) => clipRing(r, f.extent))
        .filter((r) => r.length >= 3 && Math.abs(ringArea(r)) * unit * unit >= minArea);
      const rings = [outer, ...holes].map((ring) => {
        const flat = new Array(ring.length * 2);
        ring.forEach(([u, v], i) => {
          const [lo, la] = tileToLonLat(z, x, y, u, v, f.extent);
          flat[i * 2] = lo;
          flat[i * 2 + 1] = la;
        });
        return flat;
      });
      out.push({ lat, lon, h, from, area, rings });
    }
  }
  const above = (b) => (b.h - Math.max(b.from, CARPET_M)) * b.area;
  out.sort((a, b) => above(b) - above(a));
  if (out.length > cap) out.length = cap;
  return out;
}

const insideAny = (boxes, lat, lon) => boxes.some(([s, w, n, e]) => lat >= s && lat < n && lon >= w && lon < e);

/**
 * Fetching and decoding, without the drawing: what the worker runs.
 *
 * The same contract as the street lamps' loader (streettiles.js), whose
 * TileJSON lookup it shares: a failure to find the tile set is `fatal`, a
 * tile that is not there (the sea) is empty. A tile inside the Netherlands,
 * where every building already stands at its height with its church towers,
 * is not fetched; one inside a baked box only for its church towers and
 * minarets (`spires`), which no box has.
 *
 * `load` gives `{ towers, steeples }`: what `towers` above returns, and the
 * list of steepletiles.js.
 */
export function createSkylineLoader({ fetchImpl = steadyFetch, template = null } = {}) {
  let found = template ? Promise.resolve(template) : null;
  return {
    async load({ z, x, y, cap, boxes = [], netherlands = false, spires = true }, signal) {
      const nothing = { towers: [], steeples: [] };
      if (tileOwned(z, x, y, { boxes: spires ? [] : boxes, netherlands })) return nothing;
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
      if (res.status === 204 || res.status === 404) return nothing;
      if (!res.ok) throw new Error(`skyline tile HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (!bytes.length) return nothing;
      const dutch = (lat, lon) => netherlands && inNetherlands(lat, lon);
      const skip = (lat, lon) => insideAny(boxes, lat, lon) || dutch(lat, lon);
      const features = decodeTile(bytes, ['building']);
      const { list, spired } = spires ? steeples(bytes, z, x, y, { skip: dutch, buildings: features }) : { list: [], spired: null };
      return { towers: towers(bytes, z, x, y, { cap, skip, features, without: spired }), steeples: list };
    },
  };
}
