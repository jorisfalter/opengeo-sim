// Which ships sail where. No Cesium in here; scripts/test-ships.mjs runs it.
//
// Two sources, one zoom-10 tile (20 to 39 km) at a time:
//
// - **Merchant ships and fishing boats** from a grid of a tenth of a degree
//   baked out of the World Bank's AIS density (scripts/build-shiplanes.mjs):
//   how much of each cell is sailed, and which way the lane runs.
// - **Ferries** on the ferry lines of OpenFreeMap's tile.
//
// The same tile says what is water, and a ship is only put where its whole
// track is. Everything follows from hashes of the place, so the same ships
// are there for everybody.
import { fetchData } from '../base.js';
import { findStreetTiles, tileUrl } from './streettiles.js';
import { decodeLines, decodeTile, gunzip, tileAt, tileBounds, tileToLonLat } from './vectortile.js';

export const SHIP_ZOOM = 10;
export const SHIPS_CREDIT = 'Ships: World Bank/IMF Global Shipping Traffic Density (CC BY 4.0), ferry lines © OpenStreetMap contributors';

// The baked grid: files of 20 degrees, a byte a tenth of a degree.
export const TILE_DEG = 20;
export const CELLS = 200;
export const WAY_STEP = 12;
export const NO_WAY = 15;
/** The share of a cell that is sailed as four bits, half an octave a step. */
export const levelOf = (share) => (share < 0.0099 ? 0 : Math.min(15, Math.max(1, Math.round(15 + 2 * Math.log2(share)))));
export const shareOf = (level) => (level ? 2 ** ((level - 15) / 2) : 0);

// Ships under way on a square kilometre that is sailed all over; one sailed
// for a share s has s^1.5 of that, because a lane that fills its cells has
// more ships behind each other as well. Summed over the grid that is 70,000
// at sea at any moment (scripts/test-ships.mjs adds it up): about half the
// merchant fleet of 60,000, and the fishing boats.
export const PER_KM2 = 0.009;
export const densityOf = (level) => PER_KM2 * shareOf(level) ** 1.5;
const MAX_LANE = 40;
const MAX_FERRIES = 8;
const REACH_M = 6000; // how far a track runs either side of its middle
const LEAST_M = 3000; // shorter than this there is no room to sail
const FERRY_GAP_M = 30000;
const SHUTTLE_M = 12000; // a line this short has one boat, to and fro
const EARTH = 40075016.686;
const MASK = 512;
const ROOM_M = 500; // a wake is never wider than this to one side
const ROOM_EVERY_M = 250;

export const KIND = { cargo: 0, ferry: 1, small: 2 };

/** 0 to 1 from whole numbers, the same on every machine. */
export function hash(...n) {
  let h = 2166136261;
  for (const v of n) {
    h = Math.imul(h ^ (v | 0), 16777619);
    h = Math.imul(h ^ (h >>> 15), 2246822519);
  }
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Which tiles to have around a point, nearest first. */
export function planShips(lat, lon, reachM, max) {
  const here = tileAt(lat, lon, SHIP_ZOOM);
  const n = 2 ** SHIP_ZOOM;
  const side = (EARTH * Math.cos((lat * Math.PI) / 180)) / n;
  const r = Math.min(4, Math.ceil(reachM / side));
  const out = [];
  for (let dy = -r; dy <= r; dy += 1) {
    const y = here.y + dy;
    if (y < 0 || y >= n) continue;
    for (let dx = -r; dx <= r; dx += 1) {
      const x = (((here.x + dx) % n) + n) % n;
      const [s, w, nn, e] = tileBounds(SHIP_ZOOM, x, y);
      const past = (v, lo, hi) => Math.max(lo - v, 0, v - hi);
      const turn = Math.round((lon - (w + e) / 2) / 360) * 360;
      const distance = 111320 * Math.hypot(past(lat, s, nn), past(lon - turn, w, e) * Math.cos((lat * Math.PI) / 180));
      if (distance <= reachM) out.push({ key: `${x}/${y}`, x, y, distance });
    }
  }
  return out.sort((a, b) => a.distance - b.distance).slice(0, max);
}

/** A picture of the tile's water, MASK by MASK, one where it is wet. */
export function waterMask(bytes) {
  const mask = new Uint8Array(MASK * MASK);
  for (const { props, extent, polygons } of decodeTile(bytes, ['water'])) {
    if (props.intermittent === 1 || props.class === 'swimming_pool') continue;
    const k = MASK / extent;
    for (const rings of polygons) {
      const rows = new Map();
      for (const ring of rings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
          const [ax, ay, bx, by] = [ring[j][0] * k, ring[j][1] * k, ring[i][0] * k, ring[i][1] * k];
          const [lo, hi] = [Math.min(ay, by), Math.max(ay, by)];
          for (let y = Math.max(0, Math.ceil(lo - 0.5)); y < MASK && y + 0.5 < hi; y += 1) {
            if (!rows.has(y)) rows.set(y, []);
            rows.get(y).push(ax + ((y + 0.5 - ay) / (by - ay)) * (bx - ax));
          }
        }
      }
      for (const [y, xs] of rows) {
        xs.sort((a, b) => a - b);
        for (let i = 0; i + 1 < xs.length; i += 2) {
          const from = Math.max(0, Math.ceil(xs[i] - 0.5));
          const to = Math.min(MASK, Math.ceil(xs[i + 1] - 0.5));
          if (to > from) mask.fill(1, y * MASK + from, y * MASK + to);
        }
      }
    }
  }
  return mask;
}

/** How big and how fast, by what it is. */
function shipOf(kind, roll, size) {
  if (kind === KIND.small) return { kind, length: 18 + 16 * size, beam: 6 + 3 * size, speed: 3 + 2 * roll };
  if (kind === KIND.ferry) return { kind, length: size, beam: 8 + size * 0.13, speed: size < 70 ? 5.5 : 9 };
  const length = size < 0.4 ? 85 + 90 * size : 140 + 190 * ((size - 0.4) / 0.6) ** 1.5;
  return { kind, length, beam: length * 0.15, speed: 5.5 + 3 * roll };
}

/**
 * The ships of one tile, each with the line it sails.
 *
 * @param {Uint8Array} bytes  the tile
 * @param {(cx: number, cy: number) => number} lane  the grid's byte for a
 *   cell counted in tenths of a degree from 180 W and 90 N
 * @returns {{kind: number, length: number, beam: number, speed: number,
 *   seed: number, phase: number, shuttle: boolean, line: number[], room: number[]}[]}
 *   `line` is flat [lat, lon, ...] in the order it is sailed; `room` is how
 *   many metres of water there are beside it, evenly spaced along the line
 */
export function shipsOf(bytes, x, y, lane) {
  const z = SHIP_ZOOM;
  const [south, west, north, east] = tileBounds(z, x, y);
  const metres = (EARTH * Math.cos((((south + north) / 2) * Math.PI) / 180)) / 2 ** z;
  const ships = [];
  const latLon = (u, v, extent) => tileToLonLat(z, x, y, u, v, extent).reverse();

  // The ferries first. Each line is cut at the edge of the tile, because the
  // part in the tile's buffer is the neighbour's as well.
  const lines = [];
  for (const { props, extent, lines: raw } of decodeLines(bytes, ['transportation'])) {
    if (props.class !== 'ferry') continue;
    const inside = ([u, v]) => u >= 0 && v >= 0 && u <= extent && v <= extent;
    for (const line of raw) {
      let run = [];
      let whole = true;
      const close = () => {
        if (run.length > 1) lines.push({ run, extent, whole });
        run = [];
      };
      for (let i = 1; i < line.length; i += 1) {
        const [a, b] = [line[i - 1], line[i]];
        const cut = clip(a, b, extent);
        if (!cut) { whole = false; close(); continue; }
        if (!inside(a)) { whole = false; close(); }
        if (!run.length) run.push(cut[0]);
        run.push(cut[1]);
        if (!inside(b)) { whole = false; close(); }
      }
      close();
    }
  }
  const ferries = [];
  lines.forEach(({ run, extent, whole }, i) => {
    const long = run.slice(1).reduce((sum, p, k) => sum + Math.hypot(p[0] - run[k][0], p[1] - run[k][1]), 0) * (metres / extent);
    if (long < 250) return;
    const roll = hash(x, y, i, 1);
    const line = run.flatMap(([u, v]) => latLon(u, v, extent));
    const size = long < 3000 ? 28 + 25 * roll : long < 12000 ? 45 + 45 * roll : 100 + 80 * roll;
    const ship = { ...shipOf(KIND.ferry, roll, size), line };
    if (whole && long < SHUTTLE_M) {
      ferries.push({ ...ship, shuttle: true, seed: roll, phase: hash(x, y, i, 2) });
      return;
    }
    const back = [...run].reverse().flatMap(([u, v]) => latLon(u, v, extent));
    const count = Math.floor((2 * long) / FERRY_GAP_M + hash(x, y, i, 6));
    for (let k = 0; k < count; k += 1) {
      ferries.push({ ...ship, line: k % 2 ? back : line, shuttle: false, seed: hash(x, y, i, k, 3), phase: hash(x, y, i, k, 4) });
    }
  });
  // A harbour with forty lines gets a mix of them, not the first ten.
  ferries.sort((a, b) => a.seed - b.seed);
  ships.push(...ferries.slice(0, MAX_FERRIES));

  // Then what sails the lanes.
  const mask = waterMask(bytes);
  const wet = (u, v) => u >= 0 && v >= 0 && u < 1 && v < 1 && mask[Math.floor(v * MASK) * MASK + Math.floor(u * MASK)] === 1;
  const merc = (lat) => Math.asinh(Math.tan((lat * Math.PI) / 180));
  const [top, bottom] = [merc(north), merc(south)];
  /** Metres of water to the nearer shore, every so often along a line. */
  const roomAlong = (line) => {
    const at = [];
    const along = [0];
    for (let k = 0; k < line.length; k += 2) {
      at.push([(line[k + 1] - west) / (east - west), (top - merc(line[k])) / (top - bottom)]);
      if (k) along.push(along.at(-1) + Math.hypot(at.at(-1)[0] - at.at(-2)[0], at.at(-1)[1] - at.at(-2)[1]) * metres);
    }
    const steps = Math.max(1, Math.ceil(along.at(-1) / ROOM_EVERY_M));
    const dry = (u, v) => u >= 0 && v >= 0 && u < 1 && v < 1 && !wet(u, v);
    const out = [];
    for (let i = 0, k = 1; i <= steps; i += 1) {
      const to = (along.at(-1) * i) / steps;
      while (k < along.length - 1 && along[k] < to) k += 1;
      const [[au, av], [bu, bv]] = [at[k - 1], at[k]];
      const long = Math.max(1e-3, along[k] - along[k - 1]);
      const t = (to - along[k - 1]) / long;
      // A line cut at the edge ends on it, and past it nothing is known.
      const [u, v] = [au + (bu - au) * t, av + (bv - av) * t].map((n) => Math.min(1 - 1e-6, Math.max(1e-6, n)));
      const [du, dv] = [(bu - au) / long, (bv - av) / long]; // a metre ahead
      let m = 0;
      while (m < ROOM_M && !dry(u - dv * (m + 25), v + du * (m + 25)) && !dry(u + dv * (m + 25), v - du * (m + 25))) m += 25;
      out.push(m);
    }
    return out;
  };
  let laid = 0;
  for (let cy = Math.floor((90 - north) * 10); cy <= Math.floor((90 - south) * 10); cy += 1) {
    for (let cx = Math.floor((west + 180) * 10); cx <= Math.floor((east + 180) * 10); cx += 1) {
      const byte = lane(cx, cy);
      if (!byte) continue;
      const lat0 = 90 - cy / 10;
      const area = 123.9 * Math.cos((lat0 * Math.PI) / 180);
      const many = Math.floor(area * densityOf(byte >> 4) + hash(cx, cy, 5));
      for (let i = 0; i < many && laid < MAX_LANE; i += 1) {
        const r = (k) => hash(cx, cy, i, k);
        const small = r(1) < 0.3;
        const ship = shipOf(small ? KIND.small : KIND.cargo, r(2), r(3));
        const lies = byte & 15;
        const heading = (lies === NO_WAY || small ? r(4) * 360 : lies * WAY_STEP + (r(4) < 0.5 ? 180 : 0) + (r(5) - 0.5) * 10) * (Math.PI / 180);
        const [du, dv] = [Math.sin(heading) / metres, -Math.cos(heading) / metres];
        // A corridor as wide as the ship needs, never less than the mask can say.
        const side = Math.max(ship.beam * 2.5, metres / MASK);
        const clear = (u, v) => wet(u, v) && wet(u - dv * side, v + du * side) && wet(u + dv * side, v - du * side);
        for (let go = 0; go < 6; go += 1) {
          const u = ((cx + r(10 + go)) / 10 - 180 - west) / (east - west);
          const v = (top - merc(lat0 - r(20 + go) / 10)) / (top - bottom);
          // Whose ship it is, is decided by the first place it is offered,
          // so that a cell across two tiles does not sail it in both.
          if (!go && (u < 0 || v < 0 || u >= 1 || v >= 1)) break;
          const run = (sign) => {
            let m = 0;
            while (m < REACH_M && clear(u + du * sign * (m + 100), v + dv * sign * (m + 100))) m += 100;
            return m;
          };
          if (!clear(u, v)) continue;
          const [aft, fore] = [run(-1), run(1)];
          if (aft + fore < LEAST_M) continue;
          ships.push({
            ...ship, shuttle: false, seed: r(6), phase: r(7),
            line: [...latLon(u - du * aft, v - dv * aft, 1), ...latLon(u + du * fore, v + dv * fore, 1)],
          });
          laid += 1;
          break;
        }
      }
    }
  }
  return ships.map((ship) => ({ ...ship, room: roomAlong(ship.line) }));
}

/** The part of a segment inside the tile, or null. */
function clip([ax, ay], [bx, by], extent) {
  let [lo, hi] = [0, 1];
  for (const [p, d] of [[ax, bx - ax], [ay, by - ay]]) {
    if (d === 0) {
      if (p < 0 || p > extent) return null;
    } else {
      const [a, b] = [(0 - p) / d, (extent - p) / d];
      lo = Math.max(lo, Math.min(a, b));
      hi = Math.min(hi, Math.max(a, b));
    }
  }
  if (lo >= hi) return null;
  const at = (t) => [ax + (bx - ax) * t, ay + (by - ay) * t];
  return [at(lo), at(hi)];
}

/**
 * Where along its line a ship is, `seconds` into the flight.
 *
 * One on a lane sails off the end and begins again, fading over the last
 * few hundred metres; a ferry on a short line goes to and fro, and lies at
 * the quay, not halfway up it, for a while at either end. `run` is how much
 * water it has sailed since it set out, which is as long as its wake can be.
 *
 * @returns {{s: number, way: 1|-1, speed: number, seen: number, run: number}}
 */
export function sail({ speed, phase, shuttle, length = 0 }, total, seconds) {
  if (!shuttle) {
    const s = (phase * total + seconds * speed) % total;
    return { s, way: 1, speed, seen: Math.min(1, Math.min(s, total - s) / 300), run: Math.max(0, s - length / 2) };
  }
  const berth = Math.min(length, total) / 2;
  const far = total - 2 * berth;
  const leg = Math.max(1, far / speed);
  const rest = 240 + leg * 0.3;
  const t = (phase * 2 * (leg + rest) + seconds) % (2 * (leg + rest));
  const out = t < leg + rest;
  const gone = Math.min(1, (out ? t : t - leg - rest) / leg);
  // Under way and slowing down again over the first and last tenth.
  const pace = Math.min(1, gone * 10, (1 - gone) * 10);
  return { s: berth + (out ? gone : 1 - gone) * far, way: out ? 1 : -1, speed: speed * pace, seen: 1, run: gone * far };
}

/** A line with a point at least every `most` metres: over 30 km a straight
 * one runs 18 m under the sea, which is round. Flat [lat, lon, ...]. */
export function bend(line, most = 2000) {
  const out = [line[0], line[1]];
  for (let k = 2; k < line.length; k += 2) {
    const [a, o, b, p] = line.slice(k - 2, k + 2);
    const n = Math.max(1, Math.ceil((111320 * Math.hypot(b - a, (p - o) * Math.cos((a * Math.PI) / 180))) / most));
    for (let i = 1; i <= n; i += 1) out.push(a + ((b - a) * i) / n, o + ((p - o) * i) / n);
  }
  return out;
}

/** Reads the grid and the tile. `base` is where the grid's files are. */
export function createShipLoader({ fetchImpl = (...a) => fetch(...a), template = null } = {}) {
  let found = template ? Promise.resolve(template) : null;
  const grids = new Map();
  const grid = (base, row, col) => {
    const name = `${row}_${col}.bin`;
    if (!grids.has(name)) {
      const asked = fetchData(base + name, { fetchImpl, as: 'arrayBuffer' }).then(async (buffer) => {
        const raw = new Uint8Array(buffer);
        // A server may have unpacked it on the way.
        const cells = raw[0] === 0x1f && raw[1] === 0x8b ? await gunzip(raw) : raw;
        if (cells.length !== CELLS * CELLS) throw new Error('not a grid of shipping lanes');
        return cells;
      });
      asked.catch(() => grids.delete(name));
      grids.set(name, asked);
    }
    return grids.get(name);
  };
  return {
    async load({ x, y, base }, signal) {
      const [south, west, north, east] = tileBounds(SHIP_ZOOM, x, y);
      const rows = [Math.floor((90 - north) * 10), Math.floor((90 - south) * 10)];
      const cols = [Math.floor((west + 180) * 10), Math.floor((east + 180) * 10)];
      const have = new Map();
      for (const cy of rows) {
        for (const cx of cols) {
          const [row, col] = [Math.floor(cy / CELLS), Math.floor(cx / CELLS) % 18];
          if (row >= 0 && row < 9) have.set(row * 18 + col, await grid(base, row, col));
        }
      }
      const lane = (cx, cy) => {
        const cells = have.get(Math.floor(cy / CELLS) * 18 + (Math.floor(cx / CELLS) % 18));
        return cells ? cells[(cy % CELLS) * CELLS + (cx % CELLS)] : 0;
      };
      // Where no ship was ever heard there is nothing to fetch a tile for,
      // and that is nearly all of the land.
      let any = false;
      for (let cy = rows[0]; cy <= rows[1]; cy += 1) for (let cx = cols[0]; cx <= cols[1]; cx += 1) any ||= lane(cx, cy) > 0;
      if (!any) return [];
      if (!found) {
        found = findStreetTiles(fetchImpl);
        found.catch(() => { found = null; });
      }
      const res = await fetchImpl(tileUrl(await found, SHIP_ZOOM, x, y), { signal });
      if (res.status === 204 || res.status === 404) return [];
      if (!res.ok) throw new Error(`ship tile HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      return bytes.length ? shipsOf(bytes, x, y, lane) : [];
    },
  };
}
