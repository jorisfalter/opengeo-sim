// Car parks, anywhere on earth: their asphalt and where the cars stand in it.
//
// Measured 2026-12-28 at 48 paved fields drawn at random over six regions:
// 38 have a mapped car park within 2.5 km, and none of them had a car in it.
// The outline comes from OpenStreetMap through the same Overture tile that
// pylontiles.js reads, so a car park costs no download of its own. The rows
// are worked out here: OSM hardly ever maps a single bay, but a car park is
// built to one plan everywhere, a row of bays, an aisle, a row of bays.
//
// No Cesium and no DOM, so a worker, the page and a Node test all run it.
import { clipRing, decodeTile, ringArea, tileBounds, tileToLonLat } from './vectortile.js';

const EARTH = 40075016.686;
const BAY_M = 2.6; // wide
const DEEP_M = 5.2;
const AISLE_M = 6.2;
const TIGHT_M = 5; // an aisle narrower than this is not one
const KERB_M = 6; // the length of a place along a kerb
const SMALLEST_M2 = 150;
/** Bays in one run: the ground under it is taken as straight. */
export const RUN_BAYS = 8;
const BLOCK_BAYS = 20; // then a way through to the next aisle

// No cars to be seen from above, or not ours to put there.
const ROOFED = /multi-storey|underground|rooftop|sheds|carports|garage/;

/** A stable 0..1 from two numbers, so a car park is as full every visit. */
export function hashed(a, b) {
  let h = (Math.round(a) * 374761393 + Math.round(b) * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The way most of an outline runs, 0 to 90 degrees in radians. */
export function mainAngle(ring) {
  const quarter = Math.PI / 2;
  const sides = ring.map(([x, y], i) => {
    const [px, py] = ring[(i || ring.length) - 1];
    const turn = Math.atan2(y - py, x - px);
    return { turn: ((turn % quarter) + quarter) % quarter, length: Math.hypot(x - px, y - py) };
  });
  let best = [0, -1];
  for (const { turn } of sides) {
    let along = 0;
    for (const s of sides) {
      const off = Math.abs(s.turn - turn);
      if (Math.min(off, quarter - off) < 0.09) along += s.length;
    }
    if (along > best[1]) best = [turn, along];
  }
  return best[0];
}

/** Where a line at height t is inside the rings: [from, to] pairs, in order. */
function inside(rings, t) {
  const at = [];
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [[xi, yi], [xj, yj]] = [ring[i], ring[j]];
      if ((yi > t) !== (yj > t)) at.push(xi + ((xj - xi) * (t - yi)) / (yj - yi));
    }
  }
  at.sort((a, b) => a - b);
  const out = [];
  for (let i = 1; i < at.length; i += 2) out.push([at[i - 1], at[i]]);
  return out;
}

/** What two such lists have in common. */
const both = (a, b) => a.flatMap(([p, q]) => b.map(([r, s]) => [Math.max(p, r), Math.min(q, s)])).filter(([p, q]) => q > p);

/** The rows across a car park `deep` metres deep: where they lie, and whether the cars stand along them. */
export function rowsOf(deep) {
  if (deep < 4) return { along: true, at: [deep / 2] };
  if (deep < DEEP_M * 2) return { along: false, at: [deep / 2] };
  const n = Math.max(1, Math.round(deep / (2 * DEEP_M + AISLE_M)));
  const module = deep / n;
  const at = [];
  for (let i = 0; i < n; i += 1) {
    at.push(i * module + DEEP_M / 2);
    if (module - 2 * DEEP_M >= TIGHT_M) at.push((i + 1) * module - DEEP_M / 2);
  }
  return { along: false, at };
}

function layAt(rings, angle) {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const turned = rings.map((ring) => ring.map(([x, y]) => [x * c + y * s, y * c - x * s]));
  let [low, high, left] = [Infinity, -Infinity, Infinity];
  for (const [x, y] of turned[0]) { low = Math.min(low, y); high = Math.max(high, y); left = Math.min(left, x); }
  const { along, at } = rowsOf(high - low);
  const [step, half] = along ? [KERB_M, 0.9] : [BAY_M, DEEP_M / 2 - 0.35];
  // The ways through line up from row to row, so they are counted from the side.
  const block = along ? Infinity : BLOCK_BAYS * BAY_M + AISLE_M;
  const runs = [];
  let stalls = 0;
  for (const row of at) {
    const t = low + row;
    for (const [from, to] of both(both(inside(turned, t - half), inside(turned, t + half)), inside(turned, t))) {
      // Bays lie on one grid too, or two rows back to back would not match.
      let k = Math.ceil((from - left) / step - 0.02);
      const spot = (i) => left + i * step + (Number.isFinite(block) ? Math.floor(i / BLOCK_BAYS) * AISLE_M : 0);
      while (Number.isFinite(block) && k > 0 && spot(k - 1) >= from) k -= 1;
      while (spot(k) + step <= to + 0.02 * step) {
        const first = k;
        do k += 1; while (k - first < RUN_BAYS && k % BLOCK_BAYS && spot(k) + step <= to + 0.02 * step);
        const [a, b] = [spot(first), spot(k - 1) + step];
        runs.push({ a: [a * c - t * s, a * s + t * c], b: [b * c - t * s, b * s + t * c], n: k - first });
        stalls += k - first;
      }
    }
  }
  return { runs, stalls, along };
}

/**
 * Rows of bays in an outline of metres, [outer, ...holes]: of the two ways
 * they can run, the one that takes most cars, as the builder would have it.
 *
 * @returns {{runs: {a: number[], b: number[], n: number}[], stalls: number, along: boolean}}
 */
export function layOut(rings) {
  const angle = mainAngle(rings[0]);
  const [p, q] = [layAt(rings, angle), layAt(rings, angle + Math.PI / 2)];
  // A strip along a kerb is only one if it is laid along the strip.
  if (p.along !== q.along) return p.along ? p : q;
  return p.stalls >= q.stalls ? p : q;
}

const tagsOf = (props) => {
  try {
    return JSON.parse(props.source_tags ?? '{}') ?? {};
  } catch {
    return {};
  }
};

/**
 * The car parks of one tile, cut at its edge.
 *
 * @returns {{lat: number, lon: number, rings: number[][], ground: 'paved'|'loose'|null,
 *   stalls: number, said: number, full: number, along: boolean, runs: Float64Array, bays: Uint8Array}[]}
 *   rings flat [lon, lat, ...]; run i goes from runs[4i], runs[4i + 1] to the
 *   next two (lat, lon) and has bays[i] places; `said` is the mapper's own
 *   count or 0; `ground` null is grass
 */
export function readParks(bytes, z, x, y) {
  const [south, , north] = tileBounds(z, x, y);
  const metres = (EARTH * Math.cos((((south + north) / 2) * Math.PI) / 180)) / 2 ** z;
  const out = [];
  for (const { props, extent, polygons } of decodeTile(bytes, ['infrastructure'])) {
    if (props.class !== 'parking') continue;
    const tags = tagsOf(props);
    if (ROOFED.test(tags.parking ?? '') || tags.building || tags.access === 'no'
      || tags.location === 'underground' || Number(tags.layer) < 0) continue;
    const unit = metres / extent;
    const surface = props.surface ?? tags.surface ?? '';
    const ground = /grass/.test(surface) ? null
      : /unpaved|gravel|ground|dirt|earth|sand|compacted|pebble|mud/.test(surface) ? 'loose' : 'paved';
    const whole = polygons.reduce((sum, [ring]) => sum + ringArea(ring), 0);
    for (const polygon of polygons) {
      const cut = polygon.map((ring) => clipRing(ring, extent)).filter((ring) => ring.length > 2);
      if (!cut.length || cut[0].length < 3) continue;
      const area = Math.abs(ringArea(cut[0]));
      if (area * unit * unit < SMALLEST_M2) continue;
      const { runs, stalls, along } = layOut(cut.map((ring) => ring.map(([u, v]) => [u * unit, v * unit])));
      const place = ([mx, my]) => tileToLonLat(z, x, y, mx / unit, my / unit, extent);
      const flat = new Float64Array(runs.length * 4);
      runs.forEach(({ a, b }, i) => {
        const [[lonA, latA], [lonB, latB]] = [place(a), place(b)];
        flat.set([latA, lonA, latB, lonB], i * 4);
      });
      const [mid] = [cut[0].reduce((sum, p) => [sum[0] + p[0] / cut[0].length, sum[1] + p[1] / cut[0].length], [0, 0])];
      const [lon, lat] = tileToLonLat(z, x, y, mid[0], mid[1], extent);
      // As full as car parks are: some half empty, some nearly full. One that
      // says how many cars it holds never gets more than that.
      const said = (parseFloat(tags.capacity) || 0) * Math.min(1, area / whole);
      const full = (0.45 + 0.45 * hashed(lat * 1e5, lon * 1e5)) * (said && said < stalls ? said / stalls : 1);
      out.push({
        lat, lon, ground, stalls, said, full, along, runs: flat, bays: Uint8Array.from(runs, (r) => r.n),
        rings: cut.map((ring) => ring.flatMap(([u, v]) => tileToLonLat(z, x, y, u, v, extent))),
      });
    }
  }
  return out;
}

/** The number of parked cars a list of car parks asks for. */
export const wantedCars = (parks) => parks.reduce((sum, p) => sum + p.stalls * p.full, 0);

/**
 * The cars, one row of PARKED_FLOATS each: where (three numbers), the way
 * the nose points (two) and a number the paint is drawn from.
 *
 * `local` has two points a run, in the order of the parks, in metres east,
 * north and up. Over `cap` every car park gives up the same share.
 */
export const PARKED_FLOATS = 6;
export function parkedCars(parks, local, cap) {
  const share = Math.min(1, cap / Math.max(1, wantedCars(parks) * 1.03));
  // Flat lists: this runs on the page's own thread, for thousands of cars.
  const rows = new Float32Array(cap * PARKED_FLOATS);
  const order = new Float64Array(cap);
  let count = 0;
  let run = 0;
  for (const park of parks) {
    for (const bays of park.bays) {
      const [a, b] = [run * 6, run * 6 + 3];
      run += 1;
      const [dx, dy] = [local[b] - local[a], local[b + 1] - local[a + 1]];
      const length = Math.hypot(dx, dy);
      if (!length || !Number.isFinite(local[a + 2] + local[b + 2])) continue;
      for (let k = 0; k < bays; k += 1) {
        const luck = hashed(run * 31 + k, park.lat * 1e5);
        if (luck >= park.full * share || count >= cap) continue;
        const t = (k + 0.5) / bays;
        const seed = hashed(k * 17 + 5, run + park.lon * 1e5);
        const way = seed * 7 % 1 < 0.5 ? 1 : -1;
        const noseX = (park.along ? dx : -dy) / length;
        const noseY = (park.along ? dy : dx) / length;
        // Nobody parks dead in the middle.
        const slack = (seed * 13 % 1 - 0.5) * 0.5;
        const o = count * PARKED_FLOATS;
        rows[o] = local[a] + dx * t + noseX * slack;
        rows[o + 1] = local[a + 1] + dy * t + noseY * slack;
        rows[o + 2] = local[a + 2] + (local[b + 2] - local[a + 2]) * t;
        rows[o + 3] = noseX * way;
        rows[o + 4] = noseY * way;
        rows[o + 5] = seed;
        // A lot drawn for it, and its own number behind that.
        order[count] = Math.floor(((seed * 97) % 1) * 1e6) * 1e6 + count;
        count += 1;
      }
    }
  }
  // Shuffled, so that the first so many are a fair share of all of them:
  // that is how the night empties them (parkedcars.js).
  const data = new Float32Array(count * PARKED_FLOATS);
  order.subarray(0, count).sort().forEach((key, i) => {
    const from = (key % 1e6) * PARKED_FLOATS;
    data.set(rows.subarray(from, from + PARKED_FLOATS), i * PARKED_FLOATS);
  });
  return { data, count };
}
