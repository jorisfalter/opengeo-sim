// Which railway tracks have trains on them, and where a train is. No Cesium
// in here; scripts/test-trains.mjs reads tiles with it.
//
// The tracks are in the tile the cars read their roads from (cartiles.js),
// so they cost no download. What a train asks that a car does not: it is two
// hundred metres long and is watched for a minute, so it may not vanish at
// the end of a mapped way or at the edge of a tile. A tile knows nothing of
// its neighbour, so where a train is has to follow from the place alone.
//
// It does. A train is not placed along its track but along one of four
// compass axes, by a coordinate every tile works out the same way: Web
// Mercator metres along east, north-east, north or north-west, whichever the
// track runs nearest to. Trains are slots on that axis, moving at one speed;
// a piece of track shows the carriages whose slot is over it. Two tiles, or
// two ways end to end, agree without knowing of each other. The price is
// that a track 22° off its axis has trains 8 % longer and faster than one
// along it, and that a train is lost where a long curve changes axis.
//
// Which way a train goes follows from the place as well: on a double track
// each keeps to the right, the tracks between the outer two of a wider
// formation (sidings, a station) stay empty, and a single track is driven
// one way only, so that no two trains ever meet head on.
import { decodeLines, tileToLonLat } from './vectortile.js';

const EARTH = 40075016.686;
const PIECE_M = 90;
// On a bridge a piece is short, so that it follows the curve of the deck (bridgetiles.js).
const DECK_PIECE_M = 30;

/** Metres a second along the axis: 115 km/h. */
export const TRAIN_SPEED = 32;
/**
 * The clock of cars.js goes round every hour. In that time a train slot goes
 * exactly once round `ROUND_M`, so nothing jumps when it does.
 */
export const ROUND_M = 3600 * TRAIN_SPEED;
/** Train slots in a round: one every 14.4 km of track and direction, 7.5 minutes apart. */
export const TRAINS_ROUND = 8;
/** Carriage slots to a train slot, and so the length of one: 26.67 m. */
export const SLOTS = 540;
export const PITCH_M = ROUND_M / TRAINS_ROUND / SLOTS;
/** A track counts as running along an axis up to this far off it. */
const HOLD_DEG = 40;
/** Another track this far to the side is the other track of the same line. */
const BESIDE_M = [2.5, 7.5];

const AXES = [0, 1, 2, 3].map((i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)]);
const nearestAxis = (dx, dy) => (((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 4) + 4) % 4);
/** How much of a step is along an axis: 1 on it, 0 across. */
const along = (axis, dx, dy) => Math.abs(dx * AXES[axis][0] + dy * AXES[axis][1]) / (Math.hypot(dx, dy) || 1);

/** The share of train slots that run at this local hour: a few at night, most by day. */
export function trainsAt(hour) {
  const h = ((hour % 24) + 24) % 24;
  const day = 1 / (1 + Math.exp(-(h - 5.5) * 2)) - 1 / (1 + Math.exp(-(h - 22.5) * 1.5));
  return 0.2 + 0.6 * Math.max(0, day);
}

/** The part of a segment inside [0, extent)², or null. */
export function clip(a, b, extent) {
  let [t0, t1] = [0, 1];
  for (const k of [0, 1]) {
    const d = b[k] - a[k];
    for (const [p, q] of [[-d, a[k]], [d, extent - a[k]]]) {
      if (p === 0) { if (q < 0) return null; continue; }
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    }
  }
  if (t1 - t0 < 1e-9) return null;
  const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return [at(t0), at(t1)];
}

/**
 * The tracks of one tile as pieces that can carry a train.
 *
 * @returns {{points: Float64Array, runs: Float32Array, decks: Uint8Array, km: number, tracks: number[]}}
 *   a piece is four numbers of `points` (lat, lon of the end with the lower
 *   coordinate, lat, lon of the other) and four of `runs`: the axis
 *   coordinate of the first end within the round, how much of the axis the
 *   piece covers, which way trains go on it (1 up the axis, -1 down), and a
 *   number that keeps the trains of one kind of track apart. `tracks` is how
 *   many kilometres are single, left, right and left empty; `decks` says of
 *   each end of each piece whether it is on a bridge.
 */
export function railPieces(bytes, z, x, y) {
  const world = EARTH / 2 ** z;
  // Mercator metres, north up, brought back to about real ones. The scale is
  // that of a band of latitude and not of the tile, so that the tile to the
  // north measures with the same.
  const [, lat] = tileToLonLat(z, x, y, 0.5, 0.5, 1);
  const scale = Math.cos(((Math.floor(lat / 4) * 4 + 2) * Math.PI) / 180);
  const real = Math.cos((lat * Math.PI) / 180) / scale; // for the count of kilometres only
  const segments = []; // every track in the tile and its margin, for who lies beside whom
  const lines = [];
  for (const { props, extent, lines: found } of decodeLines(bytes, ['transportation'])) {
    if (props.class !== 'rail' || props.brunnel === 'tunnel' || props.service) continue;
    if (props.subclass && props.subclass !== 'rail' && props.subclass !== 'narrow_gauge') continue;
    const deck = props.brunnel === 'bridge';
    const metre = (p) => [((x + p[0] / extent) * world - EARTH / 2) * scale, (EARTH / 2 - (y + p[1] / extent) * world) * scale];
    for (const line of found) {
      const run = [];
      for (let i = 1; i < line.length; i += 1) {
        const [a, b] = [metre(line[i - 1]), metre(line[i])];
        if (a[0] === b[0] && a[1] === b[1]) continue;
        segments.push([a, b]);
        const inside = clip(line[i - 1], line[i], extent);
        if (inside) run.push(inside.map(metre));
        else if (run.length) { lines.push(Object.assign(run.splice(0), { deck })); }
      }
      if (run.length) lines.push(Object.assign(run, { deck }));
    }
  }

  // A grid over the segments, to find the track beside a piece.
  const CELL = 60;
  const grid = new Map();
  segments.forEach(([a, b], index) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (CELL / 2)));
    for (let k = 0; k <= steps; k += 1) {
      const key = `${Math.floor((a[0] + ((b[0] - a[0]) * k) / steps) / CELL)},${Math.floor((a[1] + ((b[1] - a[1]) * k) / steps) / CELL)}`;
      const cell = grid.get(key);
      if (!cell) grid.set(key, [index]);
      else if (cell[cell.length - 1] !== index) cell.push(index);
    }
  });
  /** Is there a parallel track to the left and to the right of this point? */
  const beside = (mx, my, dx, dy) => {
    const found = [false, false];
    const [cx, cy] = [Math.floor(mx / CELL), Math.floor(my / CELL)];
    for (let i = cx - 1; i <= cx + 1; i += 1) {
      for (let j = cy - 1; j <= cy + 1; j += 1) {
        for (const index of grid.get(`${i},${j}`) ?? []) {
          const [a, b] = segments[index];
          const [sx, sy] = [b[0] - a[0], b[1] - a[1]];
          const length = Math.hypot(sx, sy);
          if (Math.abs(sx * dx + sy * dy) < 0.95 * length) continue;
          const t = Math.max(0, Math.min(1, ((mx - a[0]) * sx + (my - a[1]) * sy) / (length * length)));
          const [ox, oy] = [a[0] + sx * t - mx, a[1] + sy * t - my];
          // Beside, and not ahead: the next piece of the same track is no neighbour.
          if (Math.abs(ox * dx + oy * dy) > 3) continue;
          const side = dx * oy - dy * ox;
          if (Math.abs(side) > BESIDE_M[0] && Math.abs(side) < BESIDE_M[1]) found[side > 0 ? 0 : 1] = true;
        }
      }
    }
    return found;
  };

  const points = [];
  const runs = [];
  const decks = [];
  const tracks = [0, 0, 0, 0];
  const hold = Math.cos((HOLD_DEG * Math.PI) / 180);
  const lonLat = ([mx, my]) => tileToLonLat(z, x, y, ((mx / scale + EARTH / 2) / world - x), ((EARTH / 2 - my / scale) / world - y), 1);
  for (const run of lines) {
    const [first, last] = [run[0][0], run[run.length - 1][1]];
    let axis = nearestAxis(last[0] - first[0], last[1] - first[1]);
    for (const [a, b] of run) {
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      if (along(axis, dx, dy) < hold) axis = nearestAxis(dx, dy);
      const [ax, ay] = AXES[axis];
      // From the end that is lower on the axis: that is the way "up" goes.
      const [from, to] = dx * ax + dy * ay >= 0 ? [a, b] : [b, a];
      const [wx, wy] = [to[0] - from[0], to[1] - from[1]];
      const length = Math.hypot(wx, wy);
      const n = Math.max(1, Math.ceil(length / (run.deck ? DECK_PIECE_M : PIECE_M)));
      for (let k = 0; k < n; k += 1) {
        const p = [from[0] + (wx * k) / n, from[1] + (wy * k) / n];
        const q = [from[0] + (wx * (k + 1)) / n, from[1] + (wy * (k + 1)) / n];
        const [left, right] = beside((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, wx / length, wy / length);
        const kind = left && right ? 3 : left ? 2 : right ? 1 : 0;
        tracks[kind] += (length / n / 1000) * real;
        if (kind === 3) continue;
        const u = p[0] * ax + p[1] * ay;
        const [lon0, lat0] = lonLat(p);
        const [lon1, lat1] = lonLat(q);
        points.push(lat0, lon0, lat1, lon1);
        decks.push(run.deck ? 1 : 0, run.deck ? 1 : 0);
        runs.push(((u % ROUND_M) + ROUND_M) % ROUND_M, (q[0] - p[0]) * ax + (q[1] - p[1]) * ay, kind === 2 ? 1 : -1, axis * 3 + kind);
      }
    }
  }
  return { points: new Float64Array(points), runs: new Float32Array(runs), decks: new Uint8Array(decks), km: tracks[0] + tracks[1] + tracks[2] + tracks[3], tracks };
}

/**
 * The places a carriage can be, for the graphics card: a piece of track and
 * a number on it. `local` is the pieces' ends in metres, three to a point,
 * two points to a piece.
 *
 * @returns {{data: Float32Array, count: number}}  eleven numbers a place:
 *   from xyz, to xyz, axis coordinate, number, axis length, way, seed
 */
export const TRAIN_FLOATS = 11;
export function trainPlaces({ runs }, local, cap) {
  const out = new Float32Array(cap * TRAIN_FLOATS);
  let count = 0;
  for (let piece = 0; piece < runs.length / 4; piece += 1) {
    const [u, du, way, seed] = runs.subarray(piece * 4, piece * 4 + 4);
    if (!(du > 0.5)) continue;
    const fit = Math.ceil(du / PITCH_M) + 1;
    for (let k = 0; k < fit; k += 1) {
      if (count >= cap) return { data: out, count };
      out.set(local.subarray(piece * 6, piece * 6 + 6), count * TRAIN_FLOATS);
      out.set([u, k, du, way, seed], count * TRAIN_FLOATS + 6);
      count += 1;
    }
  }
  return { data: out.subarray(0, count * TRAIN_FLOATS), count };
}

const fract = (v) => v - Math.floor(v);
/** The dice of the shader in trains.js, in the same words. */
export const roll = (n, seed, k) => fract(Math.sin(n * 12.9898 + (seed + k) * 78.233) * 43758.5453);

/** What train slot `q` of a kind of track is: how many carriages, and whether it carries goods. */
export function trainOf(q, seed) {
  const goods = roll(q, seed, 2) < 0.3;
  return { goods, cars: goods ? 14 + Math.floor(roll(q, seed, 3) * 15) : 3 + Math.floor(roll(q, seed, 3) * 8) };
}

/**
 * The carriage a place shows at a time, as the shader works it out: null, or
 * how far along the piece its middle is (0 to 1), which train and which
 * carriage of it. For the test, and the one description of the arithmetic.
 */
export function carriageAt([u, k, du, way, seed], seconds, share = 1) {
  const went = (seconds % 3600) * TRAIN_SPEED * way;
  const n = Math.floor((u - went) / PITCH_M) + k;
  const s = (n + 0.5) * PITCH_M + went - u;
  if (s < 0 || s >= du) return null;
  const m = ((n % (SLOTS * TRAINS_ROUND)) + SLOTS * TRAINS_ROUND) % (SLOTS * TRAINS_ROUND);
  const q = Math.floor(m / SLOTS);
  const j = m - q * SLOTS;
  const train = trainOf(q, seed);
  if (j >= train.cars || roll(q, seed, 1) > share) return null;
  return { t: s / du, q, j, ...train, front: way > 0 ? j === train.cars - 1 : j === 0, back: way > 0 ? j === 0 : j === train.cars - 1 };
}
