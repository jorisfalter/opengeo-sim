// Where an airfield's control tower stands and what it looks like, without Cesium.
//
// Round 99 (2026-12-28) drew 48 ordinary paved airports at random on six
// continents. Runway, taxiways, apron, houses and pylons were there; the one
// building an airport is known by was not. Of the 29,000 fields in the index
// 3,075 have a runway we can place and a tower that talks. OpenStreetMap has the tower itself at 1,749
// fields; those are baked into public/airports/controltowers.json by
// scripts/build-controltowers.mjs. A field that has a tower frequency and no
// mapped tower gets it beside its largest apron, which is where the mapped
// ones stand (docs/controltowers.md has how well that agrees).
import { takenIn } from './windsockground.js';
import { clearOf, trustedLines } from './windsock.js';
import { STREET_ZOOM, findStreetTiles, tileUrl } from './streettiles.js';
import { decodeTile, tileAt, tileToLonLat } from './vectortile.js';

const M = 111320;
const DEG = Math.PI / 180;

/** From the floor of the cab to the top of its roof. */
export const CAB_M = 5;
/** A red lamp on the roof at night from here up, as Annex 14 has it. */
export const LAMP_FROM_M = 45;

/**
 * The height of the cab's floor where nobody measured it: the median of the
 * 338 mapped towers with a height, by the field's longest runway, less the
 * cab. Over 3,000 m that median is 60 m, but it is the great hubs that get
 * measured there, so the rest are given two thirds of it.
 */
export const floorFor = (length) => (length < 1200 ? 10 : length < 1800 ? 16 : length < 3000 ? 25 : 38);

export const longestOf = (airport) => Math.max(0, ...trustedLines(airport).map((line) => line.length));

// --- where, at a field that has a tower and no map of it -------------------

const APRON_M2 = 2500; // less is a turning pad
const OFF_APRON_M = [30, 55, 85];
const OFF_RUNWAY_M = 130; // clear of the strip and of the slope beside it
const REACH_M = 2500; // from the field's own point

/** The aprons in one tile as rings of metres east and north of the field. */
function apronsIn(bytes, { z, x, y }, airport) {
  const scale = M * Math.cos(airport.lat * DEG);
  const out = [];
  for (const { props, extent, polygons } of decodeTile(bytes, ['aeroway'])) {
    if (props.class !== 'apron') continue;
    for (const [ring] of polygons) {
      const points = ring.map(([u, v]) => {
        const [lon, lat] = tileToLonLat(z, x, y, u, v, extent);
        return [(lon - airport.lon) * scale, (lat - airport.lat) * M];
      });
      let [twice, e, n] = [0, 0, 0];
      points.forEach(([ax, ay], i) => {
        const [bx, by] = points[(i + 1) % points.length];
        const cross = ax * by - bx * ay;
        twice += cross; e += (ax + bx) * cross; n += (ay + by) * cross;
      });
      const area = Math.abs(twice) / 2;
      if (area >= APRON_M2) out.push({ points, area, e: e / (3 * twice), n: n / (3 * twice) });
    }
  }
  return out;
}

/**
 * Places for a tower beside an apron, best first: `{ lat, lon, e, n }`.
 *
 * Best is behind the middle of the apron as seen from the runway, where the
 * terminal is; then along its sides.
 */
export function besideApron(airport, apron, lines) {
  if (!lines.length) return [];
  const main = lines.reduce((a, b) => (b.length > a.length ? b : a));
  const [c, s] = [Math.cos(main.heading * DEG), Math.sin(main.heading * DEG)];
  // Away from the runway, square to it.
  const side = Math.sign(-(apron.n - main.n) * s + (apron.e - main.e) * c) || 1;
  const away = [c * side, -s * side]; // east, north
  const depth = Math.max(...apron.points.map(([e, n]) => (e - apron.e) * away[0] + (n - apron.n) * away[1]));
  const best = [apron.e + away[0] * depth, apron.n + away[1] * depth];
  const scale = M * Math.cos(airport.lat * DEG);
  const out = [];
  const { points } = apron;
  for (let i = 0; i < points.length; i += 1) {
    const [ax, ay] = points[i];
    const [bx, by] = points[(i + 1) % points.length];
    const long = Math.hypot(bx - ax, by - ay);
    if (long < 1) continue;
    const steps = Math.max(1, Math.round(long / 40));
    for (let k = 0; k < steps; k += 1) {
      const t = (k + 0.5) / steps;
      for (const off of OFF_APRON_M) {
        for (const way of [1, -1]) {
          const e = ax + (bx - ax) * t + ((by - ay) / long) * off * way;
          const n = ay + (by - ay) * t - ((bx - ax) / long) * off * way;
          if (lines.some((line) => clearOf(line, n, e) < OFF_RUNWAY_M)) continue;
          out.push({ e, n, lat: airport.lat + n / M, lon: airport.lon + e / scale, far: Math.hypot(e - best[0], n - best[1]) });
        }
      }
    }
  }
  return out.sort((a, b) => a.far - b.far).slice(0, 80);
}

/**
 * Asks the street map (the tiles the lamps and the trees read) where a field's
 * tower could stand: `[lat, lon]`, or null where no apron is mapped or every
 * place beside it is taken by a road, a taxiway, a building or the sea.
 */
export function createTowerGround({ fetchImpl = (...a) => fetch(...a) } = {}) {
  let found = null;
  return async (airport) => {
    if (!found) {
      found = findStreetTiles(fetchImpl);
      found.catch(() => { found = null; });
    }
    const template = await found;
    const lines = trustedLines(airport);
    if (!lines.length) return null;
    const scale = M * Math.cos(airport.lat * DEG);
    const tiles = new Map();
    const want = (lat, lon) => {
      const tile = tileAt(lat, lon, STREET_ZOOM);
      const key = `${tile.x}/${tile.y}`;
      if (!tiles.has(key)) {
        tiles.set(key, { tile, bytes: (async () => {
          const res = await fetchImpl(tileUrl(template, tile.z, tile.x, tile.y));
          if (res.status === 204 || res.status === 404) return new Uint8Array(0);
          if (!res.ok) throw new Error(`tile HTTP ${res.status}`);
          return new Uint8Array(await res.arrayBuffer());
        })() });
      }
      return tiles.get(key);
    };
    // The tiles along every runway, half a kilometre to either side.
    for (const { n, e, heading, length } of lines) {
      const [c, s] = [Math.cos(heading * DEG), Math.sin(heading * DEG)];
      for (const along of [-0.5, 0, 0.5]) {
        for (const across of [-500, 500]) {
          const north = n + along * length * c - across * s;
          const east = e + along * length * s + across * c;
          if (Math.hypot(north, east) < REACH_M) want(airport.lat + north / M, airport.lon + east / scale);
        }
      }
    }
    const aprons = (await Promise.all([...tiles.values()].map(async ({ tile, bytes }) => {
      const read = await bytes;
      return read.length ? apronsIn(read, tile, airport) : [];
    }))).flat().sort((a, b) => b.area - a.area).slice(0, 3);
    for (const apron of aprons) {
      const spots = besideApron(airport, apron, lines);
      const by = new Map();
      for (const spot of spots) {
        const cell = want(spot.lat, spot.lon);
        if (!by.has(cell)) by.set(cell, []);
        by.get(cell).push(spot);
      }
      const taken = new Set();
      for (const [{ tile, bytes }, here] of by) for (const spot of takenIn(await bytes, tile, here)) taken.add(spot);
      const free = spots.find((spot) => !taken.has(spot));
      if (free) return [free.lat, free.lon];
    }
    return null;
  };
}

// --- what it looks like ----------------------------------------------------

export const PART = { wall: 0, glass: 1, lamp: 2 };
const SINK_M = 3; // into the ground: the ground drawn far off is coarser
const SIDES = 8;

/**
 * One tower as flat faces, metres east, north and up from its foot.
 *
 * A shaft, a flare, a gallery, a cab of glass that leans outward so that its
 * panes do not mirror the room, and a roof with an eave; the thickness goes
 * with the height. `seed` (0 to 1) turns it and gives it its shade of concrete.
 *
 * @returns {{position: number[], normal: number[], look: number[], index: number[]}}
 *   `look`: part, shade, and how far across its face a corner is; a lamp's
 *   corners are all at its middle, with `normal` the way it swells
 */
export function towerMesh(floor, seed = 0.5) {
  const mesh = { position: [], normal: [], look: [], index: [] };
  const shaft = Math.min(4.6, 2.4 + floor * 0.03);
  const cab = Math.min(7, 3.9 + floor * 0.045);
  const shade = 0.74 + 0.12 * seed;
  const corner = (k, r) => {
    const a = ((k + 0.5) * 2 * Math.PI) / SIDES + seed * Math.PI;
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  const face = (points, look) => {
    const [a, b, , d] = points;
    const [u, v] = [b.map((x, i) => x - a[i]), (d ?? points[2]).map((x, i) => x - a[i])];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const size = Math.hypot(...n);
    const first = mesh.position.length / 3;
    points.forEach((p, i) => {
      mesh.position.push(...p);
      mesh.normal.push(...n.map((x) => x / size));
      mesh.look.push(...look, i === 1 || i === 2 ? 1 : 0);
    });
    for (let i = 2; i < points.length; i += 1) mesh.index.push(first, first + i - 1, first + i);
  };
  const band = (r0, z0, r1, z1, part, tone) => {
    for (let k = 0; k < SIDES; k += 1) {
      face([[...corner(k, r0), z0], [...corner(k + 1, r0), z0], [...corner(k + 1, r1), z1], [...corner(k, r1), z1]], [part, tone]);
    }
  };
  const top = floor + CAB_M;
  const roof = top - 0.7;
  band(shaft, -SINK_M, shaft, floor - 2, PART.wall, shade);
  band(shaft, floor - 2, cab + 0.9, floor, PART.wall, shade * 0.9);
  band(cab + 0.9, floor, cab + 0.9, floor + 0.35, PART.wall, shade);
  band(cab + 0.9, floor + 0.35, cab, floor + 0.35, PART.wall, 0.5); // the gallery you walk on
  band(cab, floor + 0.35, cab, floor + 1.1, PART.wall, shade);
  band(cab, floor + 1.1, cab + 0.8, roof, PART.glass, 1);
  band(cab + 0.8, roof, cab + 1.3, roof, PART.wall, shade * 0.7);
  band(cab + 1.3, roof, cab + 1.3, top, PART.wall, shade);
  face(Array.from({ length: SIDES }, (_, k) => [...corner(k, cab + 1.3), top]), [PART.wall, 0.55]);
  if (top >= LAMP_FROM_M) {
    const first = mesh.position.length / 3;
    for (const way of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      mesh.position.push(0, 0, top + 0.8);
      mesh.normal.push(...way);
      mesh.look.push(PART.lamp, 1, 0);
    }
    for (const x of [0, 1]) for (const y of [2, 3]) for (const z of [4, 5]) mesh.index.push(first + x, first + y, first + z);
  }
  return mesh;
}

/** A number from 0 to 1 that is always the same for a field's nth tower. */
export function seedOf(ident, nth = 0) {
  let h = 2166136261 + nth * 977;
  for (const c of ident) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 8) % 1000) / 1000;
}
