// Trees for anywhere on earth: where the woods are, and where each tree stands.
//
// The baked boxes carry their woods as OpenStreetMap maps them, and inside a
// box a forest is a forest: seven thousand trees clamped to the hillside.
// Everywhere else a forest was what the photograph shows of it, which from
// the cockpit on short final is a flat green smear with the buildings of the
// stream standing in it — and the eye has nothing to judge the last hundred
// feet by, because nothing but a wall is ever upright.
//
// The woods that are mapped are already on the wire: the zoom-13 tile of
// OpenFreeMap (the OpenMapTiles schema, OSM data, no key, open CORS) that
// the street lamps and the painted roads read carries `landcover` with
// class `wood` — natural=wood and landuse=forest — and a town's parks as
// `grass`/`park`. So the same tile, usually out of the browser's cache,
// says where the trees go.
//
// Where the map has them. Outside Europe most woods were never drawn (a
// quarter of the real trees round 42 random airfields, docs/trees.md), and
// nowhere is a garden suburb, a hedgerow or an orchard a wood. So the
// measured canopy (canopy.js: tree height in 2020, 30 m a pixel, the whole
// earth) is laid under the map: a point is a tree when the map says wood or
// the satellite says canopy, and what the map says is no place for a tree —
// water, a building, a road, a runway, an apron — still is none.
//
// A tile is cut into CHUNKS × CHUNKS squares of about 600 m, and the trees
// are handed back by square: the stream (treestream.js) plants only the
// squares round the aeroplane, which is what bounds it. A whole tile of
// rainforest is fourteen thousand trees; the two kilometres that can be
// told apart from a photograph are a few thousand.
//
// Where a tree stands is worked out from its place in the tile and nothing
// else, so a wood grows back the same wood on the next visit, and a tree
// does not jump when its square is let go and planted again.
//
// No Cesium in here, so scripts/test-trees.mjs runs it in node.
import { decodeLines, decodeTile, tileBounds, tileToLonLat } from './vectortile.js';
import { findStreetTiles, tileUrl } from './streettiles.js';
import { CANOPY_MIN_M, canopyHeight, canopyReader } from './canopy.js';
import { steadyFetch } from './steadyfetch.js';

export const TREE_ZOOM = 13;
export const CHUNKS = 8;
// The spacing the baked woods are planted at (trees.js): a crown every forty
// metres is thinner than a forest and reads as one from above, because the
// photograph underneath is already green.
export const TREE_SPACING_M = 42;
// A park is lawn with trees in it, not a wood.
export const PARK_SHARE = 0.3;
// Kept clear round a runway, whatever the map says is growing there: a bush
// strip is often one clearing inside one forest polygon, and an obstacle on
// the centreline is the one tree that must not be planted. Sixty metres
// either side of the centreline at least, and three hundred off each end,
// which is the strip and the start of the approach surface of a small field.
export const CLEAR_SIDE_M = 45;
export const CLEAR_HALF_MIN_M = 60;
export const CLEAR_END_M = 300;

// And round a road or a railway, from its centreline: a forest polygon is
// drawn across the roads that run through it, and a tree on the motorway is
// seen by everyone who follows the motorway in. Paths and forest tracks are
// under the canopy and stay there.
export const ROAD_CLEAR_M = { motorway: 20, trunk: 16, primary: 13, secondary: 12, tertiary: 11, minor: 10, service: 8, rail: 9 };

// And round an airport's own paving as the map has it: a canopy pixel is
// 30 m and spills over a taxiway's edge, and the index `clearways` reads can
// have a runway beside the asphalt that is drawn (field.js' fixRunways).
export const AEROWAY_CLEAR_M = { runway: CLEAR_HALF_MIN_M, taxiway: 25 };

const EARTH = 40075016.686;
const METERS_PER_DEGREE = 111320;

/** A stable 0..1 from three whole numbers. */
function hashed(a, b, c) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * The edges of a polygon ([outer, ...holes], one tile = 1) sorted into the
 * rows of the lattice they cross, as flat [xi, yi, xj, yj, ...] per row.
 *
 * A forest outline is thousands of points, and a tile is fourteen thousand
 * lattice points: every point against every edge was 640 ms for one tile of
 * the Tijuca forest. A point only ever crosses the edges of its own row.
 */
function edgesByRow(polygon, perSide) {
  const rows = new Array(perSide);
  for (const ring of polygon) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi === yj) continue;
      const first = Math.max(0, Math.floor(Math.min(yi, yj) * perSide));
      const last = Math.min(perSide - 1, Math.floor(Math.max(yi, yj) * perSide));
      for (let r = first; r <= last; r += 1) (rows[r] ??= []).push(xi, yi, xj, yj);
    }
  }
  return rows;
}

/**
 * The pieces of the tile's roads sorted into the lattice rows they come
 * near, as flat [ax, ay, bx, by, clear, ...] per row (one tile = 1).
 */
function roadsByRow(bytes, perSide, tileMetres) {
  const rows = new Array(perSide);
  for (const road of decodeLines(bytes, ['transportation', 'aeroway'])) {
    const metres = (road.layer === 'aeroway' ? AEROWAY_CLEAR_M : ROAD_CLEAR_M)[road.props.class];
    if (!metres || road.props.brunnel === 'tunnel') continue;
    const clear = metres / tileMetres;
    for (const line of road.lines) {
      for (let i = 1; i < line.length; i += 1) {
        const ax = line[i - 1][0] / road.extent;
        const ay = line[i - 1][1] / road.extent;
        const bx = line[i][0] / road.extent;
        const by = line[i][1] / road.extent;
        const first = Math.max(0, Math.floor((Math.min(ay, by) - clear) * perSide));
        const last = Math.min(perSide - 1, Math.floor((Math.max(ay, by) + clear) * perSide));
        for (let r = first; r <= last; r += 1) (rows[r] ??= []).push(ax, ay, bx, by, clear);
      }
    }
  }
  return rows;
}

/** Whether [u, v] is within a road's clearance of any of those pieces. */
function onRoad(pieces, u, v) {
  for (let k = 0; k < pieces.length; k += 5) {
    const ax = pieces[k];
    const ay = pieces[k + 1];
    const dx = pieces[k + 2] - ax;
    const dy = pieces[k + 3] - ay;
    const clear = pieces[k + 4];
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.min(1, Math.max(0, ((u - ax) * dx + (v - ay) * dy) / len2)) : 0;
    const ex = u - (ax + dx * t);
    const ey = v - (ay + dy * t);
    if (ex * ex + ey * ey < clear * clear) return true;
  }
  return false;
}

/**
 * Whether [u, v] is inside the polygon whose edges those are. Even-odd over
 * all the rings at once: inside the outer ring and inside a hole is outside,
 * which is a clearing.
 */
function insideEdges(edges, u, v) {
  let hit = false;
  for (let k = 0; k < edges.length; k += 4) {
    const yi = edges[k + 1];
    const yj = edges[k + 3];
    if ((yi > v) !== (yj > v) && u < ((edges[k + 2] - edges[k]) * (v - yi)) / (yj - yi) + edges[k]) hit = !hit;
  }
  return hit;
}

/**
 * How much of a wood here is spruce rather than broadleaf, 0..1.
 *
 * OpenMapTiles drops OSM's leaf_type, and OSM hardly ever has it anyway.
 * Latitude does most of it; the Alps are the exception south of the taiga.
 * The same rule trees.js plants the baked woods by.
 */
export function coldAt(lat, lon) {
  const alps = lat > 44.5 && lat < 47.6 && lon > 5.5 && lon < 15;
  return Math.min(1, Math.max(0, (Math.abs(lat) - 47) / 14 + (alps ? 0.6 : 0.1)));
}

/**
 * The ground to keep clear of trees round the runways that could reach
 * into a tile. `airports` are airports.js' records. Every runway with two
 * plotted ends counts, grass and gravel as well: being wrong here costs a
 * few trees, and being wrong the other way stands one on the centreline.
 *
 * @returns {{lat1: number, lon1: number, lat2: number, lon2: number, half: number}[]}
 */
export function clearways(airports, [south, west, north, east]) {
  const out = [];
  const pad = 0.06; // degrees: a runway whose ends are outside the tile can still cross it
  for (const airport of airports ?? []) {
    for (const r of airport.runways ?? []) {
      const { leLat: lat1, leLon: lon1, heLat: lat2, heLon: lon2 } = r;
      if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) continue;
      if (Math.max(lat1, lat2) < south - pad || Math.min(lat1, lat2) > north + pad) continue;
      if (Math.max(lon1, lon2) < west - pad || Math.min(lon1, lon2) > east + pad) continue;
      const width = Number.isFinite(r.widthFt) && r.widthFt > 0 ? Math.min(r.widthFt * 0.3048, 100) : 30;
      out.push({ lat1, lon1, lat2, lon2, half: Math.max(CLEAR_HALF_MIN_M, width / 2 + CLEAR_SIDE_M) });
    }
  }
  return out;
}

/** Whether a point is on any of `clearways`' strips. */
export function inClearway(lat, lon, strips) {
  for (const { lat1, lon1, lat2, lon2, half } of strips) {
    const k = Math.cos((lat1 * Math.PI) / 180);
    const ax = (lon2 - lon1) * k * METERS_PER_DEGREE;
    const ay = (lat2 - lat1) * METERS_PER_DEGREE;
    const px = (lon - lon1) * k * METERS_PER_DEGREE;
    const py = (lat - lat1) * METERS_PER_DEGREE;
    const length = Math.hypot(ax, ay);
    if (!(length > 0)) {
      if (Math.hypot(px, py) < half + CLEAR_END_M) return true;
      continue;
    }
    const along = (px * ax + py * ay) / length;
    const across = Math.abs(px * ay - py * ax) / length;
    if (along > -CLEAR_END_M && along < length + CLEAR_END_M && across < half) return true;
  }
  return false;
}

/**
 * How tall a tree is drawn for a measured canopy, as the 0..31 of `pack`:
 * the lowest canopy believed is the shortest sprite and thirty metres of
 * rainforest the tallest, a few steps either way so a wood is not mown
 * level.
 */
function tallStepOf(metres, dice) {
  return Math.min(31, Math.max(0, Math.round(((metres - CANOPY_MIN_M) / (30 - CANOPY_MIN_M)) * 31 + (dice - 0.5) * 8)));
}

/** What one tree looks like, packed in a byte and unpacked again. */
const pack = (spruce, which, tallStep) => (spruce ? 1 : 0) | (which << 1) | (tallStep << 3);
export function unpack(look) {
  const spruce = (look & 1) === 1;
  const t = (look >> 3) / 31;
  return {
    kind: spruce ? 'spruce' : 'broad',
    which: (look >> 1) & 3,
    // The heights trees.js gives the baked woods.
    tall: spruce ? 15 + t * 13 : 10 + t * 9,
  };
}

/**
 * The trees of one tile, by chunk.
 *
 * A jittered lattice is laid over the tile square (a tile carries a buffer,
 * and a tree on the line would stand twice) and a point becomes a tree when
 * it is in a wood, or — three times in ten — in a park. `skip(lat, lon)`
 * drops a tree where somebody else plants them (a baked box); `strips` are
 * `clearways`. `canopy` is canopy.js' picture of the measured tree cover
 * over this tile ({pixels, size, z, x, y}, a tile at this zoom or
 * shallower): where it has a tree the point is one, whatever the map says,
 * as tall as it was measured.
 *
 * @returns {{chunks: {i: number, j: number, lat: number, lon: number,
 *   spots: Float64Array, looks: Uint8Array}[], count: number}}
 *   one entry per chunk that has trees: its middle, its trees as flat
 *   [lat, lon, lat, lon, ...] and a byte a tree for `unpack`
 */
export function woodSpots(bytes, z, x, y, { spacing = TREE_SPACING_M, skip = null, strips = [], canopy = null } = {}) {
  const [south, , north] = tileBounds(z, x, y);
  const midLat = (south + north) / 2;
  const tileMetres = (EARTH * Math.cos((midLat * Math.PI) / 180)) / 2 ** z;
  const shapes = [];
  // Where no tree stands whatever the wood says: a park's pond, a river
  // drawn through a forest, a building in either.
  const bare = [];
  // The woods first and alone: most tiles of a town or a desert have none,
  // and then its ten thousand buildings need not be decoded at all.
  const land = decodeTile(bytes, ['landcover']).filter((f) => f.props.class === 'wood'
    || (f.props.class === 'grass' && f.props.subclass === 'park'));
  // This tile's corner of the canopy picture: a pixel for a place in the
  // tile (one tile = 1), and whether there is a tree in it at all.
  let canopyAt = null;
  if (canopy?.pixels && canopy.size > 0 && canopy.z <= z) {
    const { pixels, size } = canopy;
    const share = 2 ** (canopy.z - z); // of the picture, this tile's side
    const left = (x * share - canopy.x) * size;
    const top = (y * share - canopy.y) * size;
    const span = share * size;
    const read = (px, py) => {
      if (px < 0 || py < 0 || px >= size || py >= size) return 0;
      const i = (py * size + px) * 4;
      return canopyHeight(pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]);
    };
    let any = false;
    for (let py = Math.max(0, Math.floor(top)); !any && py < Math.min(size, top + span); py += 1) {
      for (let px = Math.max(0, Math.floor(left)); px < Math.min(size, left + span); px += 1) {
        if (read(px, py)) { any = true; break; }
      }
    }
    if (any) canopyAt = (u, v) => read(Math.floor(left + u * span), Math.floor(top + v * span));
  }
  if (!land.length && !canopyAt) return { chunks: [], count: 0 };
  for (const f of [...land, ...decodeTile(bytes, ['water', 'building', 'aeroway', 'landuse'])]) {
    // Of the land's uses only one says "no tree here": a pitch, which a park
    // often has in it, and which is painted with its lines (pitches.js).
    if (f.layer === 'landuse' && f.props.class !== 'pitch') continue;
    // The field's whole ground is not paving: there are trees on it.
    if (f.layer === 'aeroway' && (f.props.class === 'aerodrome' || f.props.class === 'heliport')) continue;
    const wood = f.layer === 'landcover' && f.props.class === 'wood';
    const into = f.layer === 'landcover' ? shapes : bare;
    // Everything in units of this feature's extent, scaled to one tile = 1.
    for (const polygon of f.polygons) {
      const scaled = polygon.map((ring) => ring.map(([u, v]) => [u / f.extent, v / f.extent]));
      let minU = Infinity; let minV = Infinity; let maxU = -Infinity; let maxV = -Infinity;
      for (const [u, v] of scaled[0]) {
        if (u < minU) minU = u; if (u > maxU) maxU = u;
        if (v < minV) minV = v; if (v > maxV) maxV = v;
      }
      if (maxU < 0 || maxV < 0 || minU > 1 || minV > 1) continue;
      into.push({ polygon: scaled, wood, minU, minV, maxU, maxV });
    }
  }
  if (!shapes.length && !canopyAt) return { chunks: [], count: 0 };
  // Woods first, so a point in a wood is settled before any park is asked.
  shapes.sort((a, b) => Number(b.wood) - Number(a.wood));

  const perSide = Math.max(1, Math.round(tileMetres / spacing));
  const step = 1 / perSide;
  const roads = roadsByRow(bytes, perSide, tileMetres);
  // Shapes by the lattice rows their box touches: a town tile has ten
  // thousand buildings, and a point need only ask the ones beside it.
  const byRow = (list) => {
    const rows = new Array(perSide);
    for (const s of list) {
      const first = Math.max(0, Math.floor(s.minV * perSide));
      const last = Math.min(perSide - 1, Math.floor(s.maxV * perSide));
      for (let r = first; r <= last; r += 1) (rows[r] ??= []).push(s);
    }
    return rows;
  };
  const woods = byRow(shapes);
  const clear = byRow(bare);
  const within = (row, r, u, v) => {
    if (!row) return null;
    for (const s of row) {
      if (u < s.minU || u > s.maxU) continue;
      const edges = (s.rows ??= edgesByRow(s.polygon, perSide))[r];
      if (edges && insideEdges(edges, u, v)) return s;
    }
    return null;
  };
  const lists = new Map(); // chunk index -> { lat: [], lon: [], look: [] }
  let count = 0;
  for (let r = 0; r < perSide; r += 1) {
    for (let c = 0; c < perSide; c += 1) {
      // Jittered, or a forest looks like an orchard; by nine tenths of a
      // step at most, so a tree stays in its own square of the lattice.
      const u = (c + 0.5 + (hashed(x, y, r * 4096 + c) - 0.5) * 0.9) * step;
      const v = (r + 0.5 + (hashed(y, x, c * 4096 + r) - 0.5) * 0.9) * step;
      const land = within(woods[r], r, u, v);
      const measured = canopyAt ? canopyAt(u, v) : 0;
      if (!land && !measured) continue;
      if (within(clear[r], r, u, v) || (roads[r] && onRoad(roads[r], u, v))) continue;
      const dice = hashed(x * 31 + r, y * 17 + c, 7);
      // A park is lawn with a tree here and there, unless the trees in it
      // were measured: then they stand where they stand.
      if (!measured && !land.wood && dice > PARK_SHARE) continue;
      const [lon, lat] = tileToLonLat(z, x, y, u, v, 1);
      if (skip?.(lat, lon) || (strips.length && inClearway(lat, lon, strips))) continue;
      const i = Math.min(CHUNKS - 1, Math.floor(u * CHUNKS));
      const j = Math.min(CHUNKS - 1, Math.floor(v * CHUNKS));
      const key = j * CHUNKS + i;
      let list = lists.get(key);
      if (!list) lists.set(key, list = { i, j, lat: [], lon: [], look: [] });
      const spruce = hashed(r, c, x + y) < coldAt(lat, lon);
      list.lat.push(lat);
      list.lon.push(lon);
      const tallStep = measured ? tallStepOf(measured, hashed(c, r, 11)) : Math.floor(hashed(c, r, 11) * 32);
      list.look.push(pack(spruce, Math.floor(hashed(c, r, 3) * 4), tallStep));
      count += 1;
    }
  }
  const chunks = [...lists.values()].map(({ i, j, lat, lon, look }) => {
    const spots = new Float64Array(lat.length * 2);
    for (let k = 0; k < lat.length; k += 1) {
      spots[k * 2] = lat[k];
      spots[k * 2 + 1] = lon[k];
    }
    const [midLon, midLatChunk] = tileToLonLat(z, x, y, (i + 0.5) / CHUNKS, (j + 0.5) / CHUNKS, 1);
    return { i, j, lat: midLatChunk, lon: midLon, spots, looks: Uint8Array.from(look) };
  });
  return { chunks, count };
}

const EMPTY = () => ({ chunks: [], count: 0 });

/**
 * Fetching and scattering, without the drawing: what treeworker.js runs.
 *
 * The tile set is the street lamps' (streettiles.js): its TileJSON is read
 * once, a failure to read it is `fatal` so the caller stops asking for a
 * while, and a tile that is not there (the sea) is empty. `boxes` are the
 * baked boxes that plant their own woods, as [south, west, north, east].
 *
 * The measured canopy is read alongside (`canopy`, canopy.js' reader; none
 * in Node) unless the request says `canopy: false`. It never fails a tile:
 * without it the mapped woods are planted, as they were before it existed.
 */
export function createTreeLoader({ fetchImpl = steadyFetch, template = null, canopy = canopyReader({ fetchImpl }) } = {}) {
  let found = template ? Promise.resolve(template) : null;
  return {
    async load({ z, x, y, spacing = TREE_SPACING_M, boxes = [], strips = [], canopy: measured = true }, signal) {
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
      // Asked for together; the picture is waited for only once the map
      // tile is in, and is nothing if it does not come.
      const cover = measured && canopy ? Promise.resolve().then(() => canopy(z, x, y)).catch(() => null) : null;
      const res = await fetchImpl(tileUrl(url, z, x, y), { signal });
      if (res.status === 204 || res.status === 404) return EMPTY();
      if (!res.ok) throw new Error(`tree tile HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (!bytes.length) return EMPTY();
      const skip = boxes.length
        ? (lat, lon) => boxes.some(([s, w, n, e]) => lat >= s && lat <= n && lon >= w && lon <= e)
        : null;
      return woodSpots(bytes, z, x, y, { spacing, skip, strips, canopy: await cover });
    },
  };
}
