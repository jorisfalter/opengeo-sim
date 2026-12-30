// Electrical substations, anywhere on earth: where they lie and what stands
// in them. substations.js puts them in the world.
//
// Measured 2026-12-30 at 48 paved fields drawn at random, eight in each of
// six regions (seed 134): 107 substations are mapped as an outline within
// about 7 km of 26 of them, 80 of those larger than 1,000 m². It is where the
// high-voltage lines of pylons.js end, and until now they ended in a field.
// They come from OpenStreetMap through the Overture tile that pylontiles.js
// reads, so they cost no download.
//
// What the map has is the fence. What stands inside is not mapped anywhere,
// so it is laid out the way a switchyard is built: rows of steel gantries
// across the yard, as tall and as far apart as the voltage asks, the
// switchgear in lines between them, and the transformers at one end.
//
// No Cesium and no DOM, so a worker, the page and a Node test all run it.
import { hashed, mainAngle } from './parktiles.js';
import { clipRing, decodeTile, ringArea, tileBounds, tileToLonLat } from './vectortile.js';

const EARTH = 40075016.686;
const SMALLEST_M2 = 60; // less is a kiosk on a pavement
const LARGEST_M2 = 250000; // more is a mapper's mistake or a whole power station
const EDGE_M = 4; // from the fence to the first steel
/** The most pieces of steel in one yard: a 400 kV yard of ten hectares has more, and is not counted from the air. */
export const MOST_BOXES = 420;
const SINK_M = 2.5; // into the ground, as the tanks: the ground drawn far off is coarser

export const STEEL = [0.63, 0.65, 0.66];
const GEAR = [0.72, 0.71, 0.68];
const TANK = [0.38, 0.41, 0.40];
const COOLER = [0.58, 0.60, 0.60];
/** The gravel of a yard, for where the ground is the 10 m satellite picture. */
export const GRAVEL = [0.55, 0.54, 0.51];

const tagsOf = (props) => {
  try {
    return JSON.parse(props.source_tags ?? '{}') ?? {};
  } catch {
    return {};
  }
};

/** The highest voltage in a tag ("110000;15000"), or 0. */
export const voltsIn = (value) => Math.max(0, ...String(value ?? '').split(/[;,/]/).map((s) => parseFloat(s)).filter(Number.isFinite));

/**
 * What a yard of this voltage is built of, in metres: how tall its gantries
 * are, how far apart their legs and their rows, and how large a transformer.
 * A yard nobody gave a voltage is judged by its size: 110 kV does not fit in
 * a garden, and a town's 20 kV station does not take a hectare.
 */
export function gearOf(volts, area) {
  const v = volts || (area >= 9000 ? 220000 : area >= 1800 ? 110000 : area >= 500 ? 33000 : 11000);
  if (v >= 300000) return { tall: 24, bay: 24, rows: 48, box: [11, 5.5, 6] };
  if (v >= 200000) return { tall: 19, bay: 17, rows: 40, box: [9.5, 5, 5.5] };
  if (v >= 100000) return { tall: 13, bay: 10, rows: 26, box: [7, 4, 4.4] };
  if (v >= 45000) return { tall: 10, bay: 7.5, rows: 19, box: [5, 3.2, 3.6] };
  if (v >= 20000) return { tall: 7.5, bay: 5.5, rows: 13, box: [3.6, 2.4, 2.8] };
  return { tall: 6, bay: 4.5, rows: 10, box: [2.6, 1.8, 2.2] };
}

const within = (ring, x, y) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [[xi, yi], [xj, yj]] = [ring[i], ring[j]];
    if ((yi > y) !== (yj > y) && x < xi + ((xj - xi) * (y - yi)) / (yj - yi)) hit = !hit;
  }
  return hit;
};
const edgeDistance = (ring, x, y) => {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [[ax, ay], [bx, by]] = [ring[j], ring[i]];
    const [dx, dy] = [bx - ax, by - ay];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return best;
};

/**
 * What stands in one yard.
 *
 * @param {number[][]} ring  the fence in metres, east and north of the yard's middle
 * @param {number} volts  0 if nobody said
 * @param {number} seed  0..1, the same every visit
 * @returns {{feet: number[][], legs: number[][], beams: number[][], blocks: number[][], tall: number}}
 *   `feet` are the points the ground is asked for, [east, north]; a leg is
 *   [foot, height], a beam [foot, foot, height] and a block [foot, wide, deep,
 *   high, turn, shade] with `turn` the way its width runs and shade 0 switchgear,
 *   1 a transformer, 2 its cooler.
 */
export function layYard(ring, volts, seed) {
  const said = layWith(ring, volts, seed);
  if (!volts || said.legs.length) return said;
  // A yard too narrow for the steel of the voltage it was given (a mapper's
  // fence round one bay of a larger station) gets what fits.
  const fitting = layWith(ring, 0, seed);
  return fitting.legs.length || !said.blocks.length ? fitting : said;
}

function layWith(ring, volts, seed) {
  const area = Math.abs(ringArea(ring));
  const gear = gearOf(volts, area);
  const turn = mainAngle(ring);
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  // Along the fence's own direction: u along, v across.
  const turned = ring.map(([x, y]) => [x * c + y * s, -x * s + y * c]);
  let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [u, v] of turned) { u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  // The rows of gantries stand across the long way of the yard.
  const long = u1 - u0 >= v1 - v0;
  const [a0, a1, b0, b1] = long ? [u0, u1, v0, v1] : [v0, v1, u0, u1];
  const back = (a, b) => {
    const [u, v] = long ? [a, b] : [b, a];
    return [u * c - v * s, u * s + v * c];
  };
  const clear = (a, b, room = EDGE_M) => {
    const [x, y] = back(a, b);
    return within(ring, x, y) && edgeDistance(ring, x, y) >= room;
  };
  const yard = { feet: [], legs: [], beams: [], blocks: [], tall: gear.tall };
  const boxes = () => yard.legs.length + yard.beams.length + yard.blocks.length;
  const foot = (a, b) => yard.feet.push(back(a, b)) - 1;
  const across = long ? turn + Math.PI / 2 : turn; // the way a row runs
  const [wide, deep, high] = gear.box;

  // The transformers at one end, the same end every visit, and the rows of
  // gantries over the rest.
  const flip = seed < 0.5 ? 1 : -1;
  const length = a1 - a0;
  const room = Math.max(deep + 2 * EDGE_M, Math.min(length * 0.3, gear.rows * 0.6));
  const mid = (a0 + a1) / 2;
  const at = (t) => mid + flip * t; // t from -length/2 (the switchyard end) to +length/2 (the transformers)
  const span = b1 - b0;
  const units = Math.max(1, Math.min(4, Math.floor((span - 2 * EDGE_M) / (wide * 2.2))));
  const line = length / 2 - room / 2;
  for (let i = 0; i < units; i += 1) {
    const b = b0 + (span * (i + 0.5)) / units;
    if (!clear(at(line), b, Math.min(EDGE_M, deep / 2 + 0.5))) continue;
    yard.blocks.push([foot(at(line), b), wide, deep, high, across, 1]);
    // Its radiators stand beside it, towards the switchyard.
    if (wide > 3 && clear(at(line - deep * 0.95), b, 1)) yard.blocks.push([foot(at(line - deep * 0.95), b), wide * 0.8, deep * 0.5, high * 0.8, across, 2]);
  }
  if (area < 150) return yard; // a transformer behind a fence and nothing else

  const first = -length / 2 + EDGE_M + 1;
  const last = length / 2 - room - 1;
  if (last < first) return yard;
  // The rows with everything `wider` apart than the voltage asks, and of each
  // the longest run of legs that stand inside the fence.
  const gridOf = (wider) => {
    const bay = gear.bay * wider;
    const rows = Math.floor((last - first) / (gear.rows * wider)) + 1;
    const pitch = rows > 1 ? (last - first) / (rows - 1) : 0;
    const columns = Math.max(2, Math.floor((span - 2 * EDGE_M) / bay) + 1);
    const start = (b0 + b1) / 2 - ((columns - 1) * bay) / 2;
    const runs = Array.from({ length: rows }, (_, r) => {
      const a = at(rows > 1 ? first + r * pitch : (first + last) / 2);
      let [best, run] = [[], []];
      for (let k = 0; k <= columns; k += 1) {
        if (k < columns && clear(a, start + k * bay)) { run.push(k); continue; }
        if (run.length > best.length) best = run;
        run = [];
      }
      return { a, best };
    });
    return { bay, rows, pitch, start, runs };
  };
  // A leg, its beam and two of switchgear for each. Where that is more than
  // one yard may have, everything stands further apart: filled row by row to
  // the limit, a large yard would be bare gravel over half its length.
  // It starts from what half the ground would hold, so that a large yard with a
  // low voltage does not try a hundred thousand legs first.
  const most = MOST_BOXES - 8;
  let wider = Math.max(1, Math.sqrt((area * 0.5 * 4) / (gear.bay * gear.rows * most)));
  let grid = gridOf(wider);
  for (let tries = 0; tries < 30; tries += 1) {
    const pieces = grid.runs.reduce((sum, { best }) => sum + best.length * 4, 0);
    if (pieces <= most) break;
    wider *= Math.max(1.05, Math.sqrt(pieces / most) * 0.97);
    grid = gridOf(wider);
  }
  const { bay, rows, pitch, start, runs } = grid;
  for (const [r, { a, best }] of runs.entries()) {
    if (best.length < 2 || boxes() + best.length * 2 > MOST_BOXES) continue;
    const feet = best.map((k) => foot(a, start + k * bay));
    for (const f of feet) yard.legs.push([f, gear.tall]);
    for (let k = 1; k < feet.length; k += 1) yard.beams.push([feet[k - 1], feet[k], gear.tall]);
    // The switchgear of each bay, in two lines towards the next row: breakers
    // and isolators, which from the air are low pale things in ranks.
    if (r === rows - 1 && rows > 1) continue;
    const gap = rows > 1 ? pitch : Math.min(gear.rows, last - first);
    for (let k = 1; k < best.length; k += 1) {
      const b = start + (best[k] - 0.5) * bay;
      [[0.33, 0.3], [0.66, 0.22]].forEach(([part, height]) => {
        const along = a + flip * gap * part;
        if (boxes() >= MOST_BOXES || !clear(along, b, 1.5)) return;
        yard.blocks.push([foot(along, b), gear.bay * 0.5, Math.max(1.2, gear.bay * 0.18), gear.tall * height, across, 0]);
      });
    }
  }
  return yard;
}

/**
 * The substations of one tile, the largest first. One that crosses the edge
 * is cut there: each tile has its own part.
 *
 * @returns {{lat: number, lon: number, area: number, volts: number, seed: number, ring: number[], yard: object}[]}
 *   `ring` is the fence, flat [lon, lat, ...]; `yard` is `layYard`'s, in
 *   metres east and north of (lat, lon).
 */
export function readSubstations(bytes, z, x, y) {
  const [south, , north] = tileBounds(z, x, y);
  const metres = (EARTH * Math.cos((((south + north) / 2) * Math.PI) / 180)) / 2 ** z;
  const out = [];
  for (const { props, extent, polygons } of decodeTile(bytes, ['infrastructure'])) {
    if (props.class !== 'substation') continue;
    const tags = tagsOf(props);
    // Inside a building there is nothing to see but the building, which stands already.
    if (tags.building || /indoor|underground|kiosk|platform/.test(`${tags.location ?? ''} ${tags.substation ?? ''}`) || Number(tags.layer) < 0) continue;
    const unit = metres / extent;
    for (const [outer] of polygons) {
      const cut = clipRing(outer, extent);
      if (cut.length < 3) continue;
      let [twice, cu, cv] = [0, 0, 0];
      cut.forEach(([ax, ay], i) => {
        const [bx, by] = cut[(i + 1) % cut.length];
        const cross = ax * by - bx * ay;
        twice += cross; cu += (ax + bx) * cross; cv += (ay + by) * cross;
      });
      const area = (Math.abs(twice) / 2) * unit * unit;
      if (area < SMALLEST_M2 || area > LARGEST_M2) continue;
      const [u, v] = [cu / (3 * twice), cv / (3 * twice)];
      const [lon, lat] = tileToLonLat(z, x, y, u, v, extent);
      const seed = hashed(lat * 1e5, lon * 1e5);
      const volts = voltsIn(tags.voltage);
      // North is up in the yard's own metres; a tile counts downwards.
      const local = cut.map(([a, b]) => [(a - u) * unit, (v - b) * unit]);
      out.push({
        lat, lon, area, volts, seed,
        ring: cut.flatMap(([a, b]) => tileToLonLat(z, x, y, a, b, extent)),
        yard: layYard(local, volts, seed),
      });
    }
  }
  return out.sort((a, b) => b.area - a.area);
}

// --- what they look like ---------------------------------------------------

/**
 * One yard as a mesh, in metres east, north and up of its middle on the
 * ground there.
 *
 * @param {object} yard  `layYard`'s
 * @param {number[]} lift  the ground under each foot, in metres above the ground under the middle
 * @returns {{position: number[], normal: number[], colour: number[], index: number[]}}
 */
export function yardMesh(yard, lift = []) {
  const [position, normal, colour, index] = [[], [], [], []];
  // A box from eight corners: four below (round, anticlockwise from above) and the four above them.
  const SIDES = [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7]];
  const box = (corners, paint) => {
    for (const side of SIDES) {
      const [p, q, , r] = side.map((k) => corners[k]);
      const [ax, ay, az, bx, by, bz] = [q[0] - p[0], q[1] - p[1], q[2] - p[2], r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const n = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
      const size = Math.hypot(...n) || 1;
      const base = position.length / 3;
      for (const k of side) {
        position.push(...corners[k]);
        normal.push(n[0] / size, n[1] / size, n[2] / size);
        colour.push(...paint);
      }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  };
  const ground = (f) => lift[f] ?? 0;
  // An upright box on one foot: `wide` along `turn`, `deep` across it.
  const upright = (f, wide, deep, from, to, turn, paint) => {
    const [x, y] = yard.feet[f];
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const round = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [x + (i * wide * c - j * deep * s) / 2, y + (i * wide * s + j * deep * c) / 2]);
    box([...round.map(([px, py]) => [px, py, ground(f) + from]), ...round.map(([px, py]) => [px, py, ground(f) + to])], paint);
  };
  const thick = Math.max(0.7, yard.tall * 0.06); // a lattice column, as one solid thing
  for (const [f, tall] of yard.legs) upright(f, thick, thick, -SINK_M, tall, 0, STEEL);
  for (const [f, g, tall] of yard.beams) {
    const [[ax, ay], [bx, by]] = [yard.feet[f], yard.feet[g]];
    const size = Math.hypot(bx - ax, by - ay) || 1;
    const [sx, sy] = [(-(by - ay) / size) * thick * 0.5, ((bx - ax) / size) * thick * 0.5];
    // It follows the ground from one leg to the next.
    const [za, zb] = [ground(f) + tall, ground(g) + tall];
    const ends = [[ax - sx, ay - sy, za], [bx - sx, by - sy, zb], [bx + sx, by + sy, zb], [ax + sx, ay + sy, za]];
    box([...ends.map(([px, py, pz]) => [px, py, pz - thick]), ...ends], STEEL);
  }
  for (const [f, wide, deep, high, turn, shade] of yard.blocks) {
    upright(f, wide, deep, -SINK_M, high, turn, [GEAR, TANK, COOLER][shade]);
    // The oil tank on top of a transformer.
    if (shade === 1) upright(f, wide * 0.7, deep * 0.3, high, high * 1.22, turn, COOLER);
  }
  return { position, normal, colour, index };
}
