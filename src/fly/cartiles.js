// Which roads have cars on them, and how many. No Cesium in here;
// scripts/test-cars.mjs reads a tile with it.
//
// OpenFreeMap's zoom-13 tile, the one the street lamps come from. Each road
// becomes a polyline cut into pieces short enough to lie on the terrain;
// cars.js turns the pieces into places a car can be, and the graphics card
// does the driving.
import { decodeLines, tileBounds, tileToLonLat } from './vectortile.js';
import { findStreetTiles, tileUrl } from './streettiles.js';
import { steadyFetch } from './steadyfetch.js';
import { clip, railPieces } from './traintiles.js';
import { bridgeChains } from './bridgetiles.js';

export const CAR_ZOOM = 13;
const EARTH = 40075016.686;
const PIECE_M = 90;
// On a bridge a piece is short, so that it follows the curve of the deck (bridgetiles.js).
const DECK_PIECE_M = 30;

/** Metres a second, and metres between cars in one direction at the busy hour. */
export const ROADS = {
  motorway: { speed: 30, gap: 85, lanes: 2 },
  trunk: { speed: 23, gap: 110, lanes: 1 },
  primary: { speed: 16, gap: 130, lanes: 1 },
  secondary: { speed: 14, gap: 190, lanes: 1 },
  tertiary: { speed: 12, gap: 300, lanes: 1 },
  minor: { speed: 8, gap: 650, lanes: 1 },
};
const ORDER = Object.keys(ROADS);

// Where they drive on the left: [south, west, north, east].
const LEFT = [
  [49.8, -11, 61, 1.9], [24, 122.9, 45.6, 146], [-48, 112, -9, 179], [-35, 11.7, -8, 41], [-12, 29, 5, 42],
  [5.5, 68, 28, 89], [5.6, 97.3, 20.5, 105.6], [-11, 95, 7.5, 141], [22.1, 113.8, 22.6, 114.5], [17.6, -78.5, 18.6, -76.1],
];
export const drivesLeft = (lat, lon) => LEFT.some(([s, w, n, e]) => lat >= s && lat <= n && lon >= w && lon <= e);

/** How busy the roads are at this local hour, 0.06 to 1: two peaks and a night. */
export function busyAt(hour) {
  const h = ((hour % 24) + 24) % 24;
  const peak = (at, width) => Math.exp(-(((h - at) / width) ** 2));
  const day = 1 / (1 + Math.exp(-(h - 6.2) * 2.2)) - 1 / (1 + Math.exp(-(h - 21) * 1.1));
  return Math.min(1, 0.06 + 0.58 * Math.max(0, day) + 0.36 * peak(8, 1.3) + 0.36 * peak(17.3, 1.7));
}

/**
 * The roads of one tile as pieces.
 *
 * @returns {{points: Float64Array, starts: Uint32Array, kinds: Uint8Array, oneway: Int8Array, decks: Uint8Array, km: number}}
 *   points flat [lat, lon, ...]; road i runs from starts[i] to starts[i + 1];
 *   `decks` says of each point whether it is on a bridge
 */
export function roadPieces(bytes, z, x, y) {
  const [south, , north] = tileBounds(z, x, y);
  const metres = (EARTH * Math.cos((((south + north) / 2) * Math.PI) / 180)) / 2 ** z;
  const roads = [];
  for (const { props, extent, lines } of decodeLines(bytes, ['transportation'])) {
    const kind = ORDER.indexOf(props.class);
    if (kind < 0 || props.brunnel === 'tunnel') continue;
    const unit = metres / extent;
    const deck = props.brunnel === 'bridge';
    for (const line of lines) {
      // Out of the tile is the neighbour's: a tile carries a buffer, and a
      // car on it would drive twice.
      let run = [];
      const close = () => {
        if (run.length > 1) roads.push({ kind, deck, oneway: Math.sign(Number(props.oneway) || 0), run });
        run = [];
      };
      for (let i = 1; i < line.length; i += 1) {
        // A road on a bridge is cut on the edge itself, where its deck is
        // (bridgetiles.js): past it there is nothing to stand on.
        const inside = deck ? clip(line[i - 1], line[i], extent) : [line[i - 1], line[i]];
        if (!inside) { close(); continue; }
        const [[ax, ay], [bx, by]] = inside;
        if (deck && (ax !== line[i - 1][0] || ay !== line[i - 1][1])) close();
        const n = Math.max(1, Math.ceil((Math.hypot(bx - ax, by - ay) * unit) / (deck ? DECK_PIECE_M : PIECE_M)));
        for (let k = 0; k < n; k += 1) {
          const at = (t) => [ax + (bx - ax) * t, ay + (by - ay) * t];
          const a = at(k / n);
          const b = at((k + 1) / n);
          const mx = (a[0] + b[0]) / 2;
          const my = (a[1] + b[1]) / 2;
          if (mx < 0 || my < 0 || mx >= extent || my >= extent) { close(); continue; }
          if (!run.length) run.push([...a, extent]);
          run.push([...b, extent]);
        }
      }
      close();
    }
  }
  // The big roads first, so that a cap takes from the back streets.
  roads.sort((a, b) => a.kind - b.kind);
  const count = roads.reduce((sum, road) => sum + road.run.length, 0);
  const points = new Float64Array(count * 2);
  const starts = new Uint32Array(roads.length + 1);
  const kinds = new Uint8Array(roads.length);
  const oneway = new Int8Array(roads.length);
  const decks = new Uint8Array(count);
  let at = 0;
  let km = 0;
  roads.forEach((road, i) => {
    starts[i] = at;
    kinds[i] = road.kind;
    oneway[i] = road.oneway;
    road.run.forEach(([u, v, extent], j) => {
      const [lon, lat] = tileToLonLat(z, x, y, u, v, extent);
      points[at * 2] = lat;
      points[at * 2 + 1] = lon;
      decks[at] = road.deck ? 1 : 0;
      at += 1;
      if (j) km += (Math.hypot(u - road.run[j - 1][0], v - road.run[j - 1][1]) * metres) / extent / 1000;
    });
  });
  starts[roads.length] = at;
  return { points, starts, kinds, oneway, decks, km };
}

/**
 * The places a car can be, for the graphics card: a piece of road and a
 * number on it. `local` is the road's points in metres, three to a point.
 *
 * Cars of one road and direction stand on a line that slides along it; a
 * piece shows the ones that are passing over it. That takes one place more
 * than fit on the piece, and nothing at all to move them.
 *
 * @returns {{data: Float32Array, count: number}}  eleven numbers a place:
 *   from xyz, to xyz, metres along the road, number, gap, speed, seed
 */
export const PLACE_FLOATS = 11;
export function carPlaces({ starts, kinds, oneway }, local, cap) {
  const out = new Float32Array(cap * PLACE_FLOATS);
  let count = 0;
  for (let road = 0; road < kinds.length; road += 1) {
    const { speed, gap } = ROADS[ORDER[kinds[road]]];
    const [first, last] = [starts[road], starts[road + 1] - 1];
    const ways = oneway[road] > 0 ? [1] : oneway[road] < 0 ? [-1] : [1, -1];
    for (const way of ways) {
      let along = 0;
      const seed = ((road * 7 + (way > 0 ? 0 : 3)) % 97) + (oneway[road] ? 100 : 0);
      for (let i = way > 0 ? first : last; way > 0 ? i < last : i > first; i += way) {
        const [a, b] = [i * 3, (i + way) * 3];
        const length = Math.hypot(local[b] - local[a], local[b + 1] - local[a + 1], local[b + 2] - local[a + 2]);
        if (length > 0.5) {
          const fit = Math.ceil(length / gap) + 1;
          for (let k = 0; k < fit; k += 1) {
            if (count >= cap) return { data: out, count };
            out.set([local[a], local[a + 1], local[a + 2], local[b], local[b + 1], local[b + 2], along, k, gap, speed, seed], count * PLACE_FLOATS);
            count += 1;
          }
        }
        along += length;
      }
    }
  }
  return { data: out.subarray(0, count * PLACE_FLOATS), count };
}

const EMPTY = () => ({
  points: new Float64Array(0), starts: new Uint32Array(1), kinds: new Uint8Array(0), oneway: new Int8Array(0), decks: new Uint8Array(0), km: 0,
});

export function createCarLoader({ fetchImpl = steadyFetch, template = null } = {}) {
  let found = template ? Promise.resolve(template) : null;
  return {
    async load({ z, x, y }, signal) {
      if (!found) {
        found = findStreetTiles(fetchImpl);
        found.catch(() => { found = null; });
      }
      let url;
      try { url = await found; } catch (error) { error.fatal = true; throw error; }
      const res = await fetchImpl(tileUrl(url, z, x, y), { signal });
      if (res.status === 204 || res.status === 404) return EMPTY();
      if (!res.ok) throw new Error(`road tile HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      // The railways are in the same tile: read here, drawn by trains.js.
      // And the bridges both of them cross: bridgetiles.js, drawn by bridges.js.
      return bytes.length
        ? { ...roadPieces(bytes, z, x, y), rails: railPieces(bytes, z, x, y), bridges: bridgeChains(bytes, z, x, y) }
        : EMPTY();
    },
  };
}
