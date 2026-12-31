// The trees somebody mapped one by one: a street's planes, the poplars along
// a canal, the oak in the middle of a field.
//
// The tree stream (treetiles.js) plants woods: OpenStreetMap's forests and
// parks, and the canopy measured from orbit at 30 m a pixel. Neither has a
// street tree or a row of them along a country road: a row is one tree wide,
// under the 7 m a 30 m pixel has to average before it counts as canopy, and
// OpenFreeMap's tiles leave natural=tree and natural=tree_row out
// altogether. Round 155 drew 48 paved fields at random, eight a region
// (2026-12-31; 47 different ones): the zoom-13 tile each lies in held 5,275
// mapped trees at 17 of them and 10.3 km of tree rows at 12, and 98 % of
// those trees and all of those rows had no tree planted within 21 m. Recife
// has 3,456 mapped trees in the tile of its airport, Cambridge 617 and 1.7 km
// of rows (docs/trees.md, `npm run test:mappedtrees -- --live`).
//
// They are in Overture's `base` archive, in the zoom-13 tile pylontiles.js
// already reads for the pylons, the car parks and the tanks, so they cost no
// download. `readMappedTrees` takes them out of that tile and `mergeMapped`
// puts them into the tree stream's squares, inside the same budget: a square
// never holds more trees than it would as unbroken forest, so the tree
// ceiling, and the reach it was set for, hold in a city of street trees too.
//
// No Cesium in here: the pylon worker runs the reading, scripts/test-
// mappedtrees.mjs both halves.
import { CHUNKS, coldAt, inClearway, pack } from './treetiles.js';
import { decodeLines, decodePoints, tileBounds, tileToLonLat } from './vectortile.js';

/** Metres between two trees of a mapped row: an avenue is planted at 8 to 12. */
export const ROW_STEP_M = 11;
/** And no two mapped trees closer than this: the crown of a sprite is 8 to 15 m. */
export const MIN_GAP_M = 10;

const EARTH = 40075016.686;
const METERS_PER_DEGREE = 111320;

/** A stable 0..1 from three whole numbers (treetiles.js' own). */
function hashed(a, b, c) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const tagsOf = (props) => {
  try {
    return JSON.parse(props.source_tags ?? '{}') ?? {};
  } catch {
    return {};
  }
};

/** A height in metres from a tag, if it is one a tree can have. */
const metresIn = (value) => {
  const m = parseFloat(String(value ?? '').replace(',', '.'));
  return Number.isFinite(m) && m >= 2 && m <= 45 ? m : null;
};

/**
 * What one mapped tree looks like, as treetiles' byte.
 *
 * The kind from `leaf_type` where the map has it (a city's inventory often
 * does), from the latitude as the woods are where it has not. The height
 * from `height` onto the sprites' range (broadleaf 10 to 19 m, spruce 15 to
 * 28: unpack in treetiles.js), and otherwise the lower half of it, because
 * a tree in a street or a hedge is no forest giant.
 */
function lookOf(tags, lat, lon, a, b) {
  const leaf = String(tags.leaf_type ?? '');
  const spruce = leaf === 'needleleaved' ? true
    : leaf === 'broadleaved' ? false
      : hashed(a, b, 5) < coldAt(lat, lon);
  const which = Math.floor(hashed(a, b, 3) * 4);
  const h = metresIn(tags.height);
  const t = h === null
    ? hashed(a, b, 11) * 0.5
    : Math.min(1, Math.max(0, spruce ? (h - 15) / 13 : (h - 10) / 9));
  return pack(spruce, which, Math.round(t * 31));
}

/**
 * The mapped trees of one tile: every natural=tree in it, and a tree every
 * ROW_STEP_M along every natural=tree_row, no two closer than MIN_GAP_M.
 *
 * What lies in the tile's buffer is the neighbour's, so a tree at a tile edge
 * stands once. Of two trees closer than the gap the first in the map's order
 * stands: a city's inventory has a plane every 6 m along a boulevard, and
 * sprites that close are one green wall. This is the worker's half, because
 * a tile of Paris has 20,000 of them.
 *
 * @returns {{spots: Float64Array, uv: Float32Array, looks: Uint8Array, single: number, rows: number}}
 *   `spots` flat [lat, lon, ...], `uv` the same as fractions of the tile
 *   (0..1, west to east and north to south), a byte a tree for `unpack`;
 *   the first `single` are the map's trees, the rest stand in its `rows`
 */
export function readMappedTrees(bytes, z, x, y) {
  const lat = [];
  const lon = [];
  const uv = [];
  const looks = [];
  const [south, , north] = tileBounds(z, x, y);
  const tileMetres = (EARTH * Math.cos((((south + north) / 2) * Math.PI) / 180)) / 2 ** z;
  const cells = Math.ceil(tileMetres / MIN_GAP_M);
  const taken = new Map(); // cell -> [u, v, u, v, ...] of the trees in it
  const free = (u, v) => {
    const ci = Math.floor((u * tileMetres) / MIN_GAP_M);
    const cj = Math.floor((v * tileMetres) / MIN_GAP_M);
    for (let di = -1; di <= 1; di += 1) {
      for (let dj = -1; dj <= 1; dj += 1) {
        const there = taken.get((ci + di) * (cells + 2) + cj + dj);
        if (!there) continue;
        for (let q = 0; q < there.length; q += 2) {
          if (Math.hypot(there[q] - u, there[q + 1] - v) * tileMetres < MIN_GAP_M) return false;
        }
      }
    }
    const key = ci * (cells + 2) + cj;
    const list = taken.get(key);
    if (list) list.push(u, v);
    else taken.set(key, [u, v]);
    return true;
  };
  const add = (u, v, tags, a, b) => {
    if (!(u >= 0 && u < 1 && v >= 0 && v < 1) || !free(u, v)) return false;
    const [lo, la] = tileToLonLat(z, x, y, u, v, 1);
    lat.push(la);
    lon.push(lo);
    uv.push(u, v);
    looks.push(lookOf(tags, la, lo, a, b));
    return true;
  };
  let single = 0;
  for (const p of decodePoints(bytes, ['land'])) {
    if (p.props.class !== 'tree') continue;
    if (add(p.x / p.extent, p.y / p.extent, tagsOf(p.props), p.x, p.y)) single += 1;
  }
  let rows = 0;
  for (const f of decodeLines(bytes, ['land'])) {
    if (f.props.class !== 'tree_row') continue;
    rows += 1;
    const tags = tagsOf(f.props);
    const step = ROW_STEP_M / tileMetres; // in tiles
    for (const line of f.lines) {
      // Walked from the line's first point, a tree every step and the first
      // half a step in, so a row does not start with two trees at a corner.
      let carry = step / 2;
      for (let i = 1; i < line.length; i += 1) {
        const au = line[i - 1][0] / f.extent;
        const av = line[i - 1][1] / f.extent;
        const du = line[i][0] / f.extent - au;
        const dv = line[i][1] / f.extent - av;
        const length = Math.hypot(du, dv);
        let along = carry;
        for (; along < length; along += step) {
          const u = au + (du * along) / length;
          const v = av + (dv * along) / length;
          add(u, v, tags, Math.round(u * 1e6), Math.round(v * 1e6));
        }
        carry = along - length;
      }
    }
  }
  const spots = new Float64Array(lat.length * 2);
  for (let k = 0; k < lat.length; k += 1) {
    spots[k * 2] = lat[k];
    spots[k * 2 + 1] = lon[k];
  }
  return { spots, uv: Float32Array.from(uv), looks: Uint8Array.from(looks), single, rows };
}

/**
 * The tree stream's squares with the mapped trees put in. On the main
 * thread, so it only ever looks at one square's trees at a time.
 *
 * - None where the woods would have none: a baked box (`skip`), a runway's
 *   clearway (`strips`). The rest stand where they were mapped, beside a road
 *   or a wall too, because that is where a street tree is.
 * - A lattice tree within half a `spacing` of a mapped one in its square
 *   goes: it was the canopy's guess at the same tree.
 * - A square holds no more than it would as unbroken forest at `spacing`;
 *   past that the mapped trees are thinned evenly, every second or third one
 *   along a street, so a boulevard keeps its whole length.
 *
 * @param {{chunks: object[], count: number}} woods  treetiles' woodSpots
 * @param {ReturnType<typeof readMappedTrees>|null} mapped
 * @returns {{chunks: object[], count: number, mapped: number}} `mapped` is how
 *   many of the trees are the map's
 */
export function mergeMapped(woods, mapped, z, x, y, { spacing, skip = null, strips = [] } = {}) {
  const chunks = woods?.chunks ?? [];
  const n = mapped?.looks?.length ?? 0;
  if (!n) return { chunks, count: woods?.count ?? 0, mapped: 0 };
  const [south, , north] = tileBounds(z, x, y);
  const midLat = (south + north) / 2;
  const tileMetres = (EARTH * Math.cos((midLat * Math.PI) / 180)) / 2 ** z;
  const k = Math.cos((midLat * Math.PI) / 180);

  // The mapped trees that may stand, by square.
  const bySquare = new Map(); // j * CHUNKS + i -> [index into mapped]
  for (let t = 0; t < n; t += 1) {
    const la = mapped.spots[t * 2];
    const lo = mapped.spots[t * 2 + 1];
    if (skip?.(la, lo) || (strips.length && inClearway(la, lo, strips))) continue;
    const i = Math.min(CHUNKS - 1, Math.floor(mapped.uv[t * 2] * CHUNKS));
    const j = Math.min(CHUNKS - 1, Math.floor(mapped.uv[t * 2 + 1] * CHUNKS));
    const key = j * CHUNKS + i;
    const list = bySquare.get(key);
    if (list) list.push(t);
    else bySquare.set(key, [t]);
  }
  if (!bySquare.size) return { chunks, count: woods?.count ?? 0, mapped: 0 };

  // What unbroken forest is in one square, at this spacing.
  const perSide = Math.max(1, Math.round(tileMetres / spacing));
  const forest = Math.ceil((perSide / CHUNKS) ** 2);
  const evenly = (list, most) => (list.length > most
    ? Array.from({ length: most }, (_, q) => list[Math.floor((q * list.length) / most)])
    : list);
  const reach = spacing / 2;
  const cellOf = (la, lo) => Math.floor((la * METERS_PER_DEGREE) / reach) * 4194304 + Math.floor((lo * METERS_PER_DEGREE * k) / reach);
  const out = [];
  let count = 0;
  let fromMap = 0;
  const old = new Map(chunks.map((c) => [c.j * CHUNKS + c.i, c]));
  for (const key of new Set([...old.keys(), ...bySquare.keys()])) {
    const chunk = old.get(key);
    let mine = evenly(bySquare.get(key) ?? [], forest);
    const keptLat = [];
    const keptLon = [];
    const keptLook = [];
    if (chunk) {
      const here = new Map(); // cell -> [lat, lon, ...] of this square's mapped trees
      for (const t of mine) {
        const c = cellOf(mapped.spots[t * 2], mapped.spots[t * 2 + 1]);
        const list = here.get(c);
        if (list) list.push(mapped.spots[t * 2], mapped.spots[t * 2 + 1]);
        else here.set(c, [mapped.spots[t * 2], mapped.spots[t * 2 + 1]]);
      }
      const near = (la, lo) => {
        const c = cellOf(la, lo);
        for (const d of [-4194305, -4194304, -4194303, -1, 0, 1, 4194303, 4194304, 4194305]) {
          const there = here.get(c + d);
          if (!there) continue;
          for (let q = 0; q < there.length; q += 2) {
            if (Math.hypot((there[q] - la) * METERS_PER_DEGREE, (there[q + 1] - lo) * METERS_PER_DEGREE * k) < reach) return true;
          }
        }
        return false;
      };
      for (let q = 0; q < chunk.looks.length; q += 1) {
        const la = chunk.spots[q * 2];
        const lo = chunk.spots[q * 2 + 1];
        if (mine.length && near(la, lo)) continue;
        keptLat.push(la);
        keptLon.push(lo);
        keptLook.push(chunk.looks[q]);
      }
    }
    mine = evenly(mine, Math.max(0, forest - keptLat.length));
    for (const t of mine) {
      keptLat.push(mapped.spots[t * 2]);
      keptLon.push(mapped.spots[t * 2 + 1]);
      keptLook.push(mapped.looks[t]);
    }
    if (!keptLat.length) continue;
    const spots = new Float64Array(keptLat.length * 2);
    for (let q = 0; q < keptLat.length; q += 1) {
      spots[q * 2] = keptLat[q];
      spots[q * 2 + 1] = keptLon[q];
    }
    const i = key % CHUNKS;
    const j = Math.floor(key / CHUNKS);
    const [midLon, midLatChunk] = chunk ? [chunk.lon, chunk.lat] : tileToLonLat(z, x, y, (i + 0.5) / CHUNKS, (j + 0.5) / CHUNKS, 1);
    out.push({ i, j, lat: midLatChunk, lon: midLon, spots, looks: Uint8Array.from(keptLook) });
    count += keptLat.length;
    fromMap += mine.length;
  }
  return { chunks: out, count, mapped: fromMap };
}
