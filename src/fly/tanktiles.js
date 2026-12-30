// Water towers, storage tanks and silos, anywhere on earth: where they stand
// and what they look like. tanks.js puts them in the world.
//
// Measured 2026-12-29 at 48 paved fields drawn at random, eight in each of
// six regions: 248 of these are mapped within about 7 km of them. Those a
// mapper also called a building, or that a machine traced from a photograph,
// stand already as a block of the building stream (140). The other 108, at
// 18 of the fields, stood nowhere: 34 of the 42 water towers, the tallest
// thing in many a small town, and 74 tanks and silos.
// They come from OpenStreetMap through the Overture tile that pylontiles.js
// reads for the pylons and the car parks, so they cost no download.
//
// No Cesium and no DOM, so a worker, the page and a Node test all run it.
import { hashed } from './parktiles.js';
import { decodePoints, decodeTile, ringArea, tileBounds, tileToLonLat } from './vectortile.js';

const EARTH = 40075016.686;
export const KIND = { tank: 0, silo: 1, tower: 2 };
const KINDS = { storage_tank: KIND.tank, silo: KIND.silo, water_tower: KIND.tower };

const ROUND = 0.62; // of the circle round it: less is a basin, a bullet tank or a whole depot
const WIDEST_M = 60; // the largest oil tanks there are, as a radius
// Into the ground: the ground drawn far off is coarser, and on a slope the
// low side of a wide one lies well below its middle.
const sinkOf = (r) => 2.5 + r * 0.25;
/**
 * A water tower nobody measured, shortest and tallest. The three in the
 * sample that were (France, by IGN) are 16, 17 and 22 m.
 */
export const TOWER_M = [17, 30];
const SAME_TOWER_M = 14; // two points nearer than their own bowls are one tower
const M = 111320;
const LOW_M = 8; // a "water tower" lower than this is a tank on the ground

const tagsOf = (props) => {
  try {
    return JSON.parse(props.source_tags ?? '{}') ?? {};
  } catch {
    return {};
  }
};
const numberIn = (value) => {
  const n = parseFloat(String(value ?? '').replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  return /\d\s*(ft|feet|')/i.test(value) ? n * 0.3048 : n;
};
const between = (value, low, high) => (value !== null && value >= low && value <= high ? value : null);

/**
 * How tall a tank is that nobody measured. An oil tank is wider than it is
 * high and hardly ever over 20 m; what holds sewage or slurry is a low wall.
 */
export function tankHeight(radius, content = '') {
  if (/sewage|waste|slurry|manure|silage/.test(content)) return Math.min(4, 1.5 + radius * 0.1);
  return Math.min(19, Math.max(3, radius * 1.1));
}

/**
 * A silo is a tall thing: three times as high as wide, up to a grain
 * elevator's 40 m. A very wide one is a store with a roof, and lower.
 */
export const siloHeight = (radius) => Math.min(radius > 8 ? 26 : 40, Math.max(9, radius * 6));

/**
 * The water towers, tanks and silos of one tile; what lies in its margin is
 * the neighbour's.
 *
 * @returns {{lat: number, lon: number, kind: number, r: number, h: number, seed: number, open?: boolean}[]}
 *   `r` and `h` in metres; for a water tower `r` is 0 and its shape goes by
 *   its height. `open` is a basin without a roof.
 */
export function readTanks(bytes, z, x, y) {
  const [south, , north] = tileBounds(z, x, y);
  const metres = (EARTH * Math.cos((((south + north) / 2) * Math.PI) / 180)) / 2 ** z;
  const out = [];
  const add = (props, extent, u, v, radius) => {
    if (u < 0 || v < 0 || u >= extent || v >= extent) return;
    const kind = KINDS[props.class];
    const tags = tagsOf(props);
    // A building stands already (buildingstream.js), and one under the
    // ground is not to be seen.
    if (tags.building || tags['building:part'] || /underground|underwater/.test(tags.location ?? '') || Number(tags.layer) < 0) return;
    const [lon, lat] = tileToLonLat(z, x, y, u, v, extent);
    const seed = hashed(lat * 1e5, lon * 1e5);
    const said = numberIn(props.height) ?? numberIn(tags.height);
    if (kind === KIND.tower && !(said > 0 && said < LOW_M)) {
      out.push({ lat, lon, kind, r: 0, h: between(said, LOW_M, 120) ?? TOWER_M[0] + (TOWER_M[1] - TOWER_M[0]) * ((seed * 3.7) % 1), seed });
      return;
    }
    if (kind === KIND.tower) {
      out.push({ lat, lon, kind: KIND.tank, r: 4, h: Math.max(1.5, said), seed });
      return;
    }
    // A point says nothing of its size: the tank beside a farm or a pump.
    const r = radius ?? (kind === KIND.silo ? 3 : 3.5);
    const content = `${tags.content ?? ''} ${tags.substance ?? ''}`;
    const open = kind === KIND.tank && /sewage|waste|slurry|manure/.test(content);
    const h = between(said, 1.5, 90) ?? (kind === KIND.silo ? siloHeight(r) : radius ? tankHeight(r, content) : 4);
    out.push({ lat, lon, kind, r, h, seed, ...(open ? { open } : {}) });
  };
  for (const { props, extent, polygons } of decodeTile(bytes, ['infrastructure'])) {
    if (!(props.class in KINDS)) continue;
    const unit = metres / extent;
    for (const [ring] of polygons) {
      // The middle of the area, not of the corners: one side may have more of them.
      let [twice, cu, cv] = [0, 0, 0];
      ring.forEach(([ax, ay], i) => {
        const [bx, by] = ring[(i + 1) % ring.length];
        const cross = ax * by - bx * ay;
        twice += cross; cu += (ax + bx) * cross; cv += (ay + by) * cross;
      });
      if (!twice) continue;
      const [u, v] = [cu / (3 * twice), cv / (3 * twice)];
      const area = Math.abs(ringArea(ring));
      const reach = Math.max(...ring.map(([a, b]) => Math.hypot(a - u, b - v)));
      const radius = Math.sqrt(area / Math.PI) * unit;
      if (KINDS[props.class] === KIND.tower) { add(props, extent, u, v, null); continue; }
      if (area < ROUND * Math.PI * reach * reach || radius < 1.5 || radius > WIDEST_M) continue;
      add(props, extent, u, v, radius);
    }
  }
  for (const p of decodePoints(bytes, ['infrastructure'])) {
    if (p.props.class in KINDS) add(p.props, p.extent, p.x, p.y, null);
  }
  // The large ones first: they are what a cap must keep.
  out.sort((a, b) => b.h * Math.max(b.r, 4) - a.h * Math.max(a.r, 4));
  // One thing mapped twice, as a point and as an outline or by two mappers
  // (four water towers within ten metres at N'Djamena), is one thing: the
  // largest of what stands inside another stays.
  const room = (t) => (t.kind === KIND.tower ? SAME_TOWER_M : t.r);
  const scale = M * Math.cos((((south + north) / 2) * Math.PI) / 180);
  return out.filter((t, i) => !out.slice(0, i).some((kept) =>
    Math.hypot((kept.lat - t.lat) * M, (kept.lon - t.lon) * scale) < Math.max(room(kept), room(t))));
}

// --- what they look like ---------------------------------------------------

const WHITE = [0.90, 0.91, 0.90];
const PAINTS = {
  [KIND.tank]: [WHITE, [0.76, 0.77, 0.77], [0.86, 0.84, 0.76], [0.66, 0.72, 0.68]],
  [KIND.silo]: [[0.74, 0.75, 0.75], [0.80, 0.79, 0.75], [0.66, 0.68, 0.70]],
  [KIND.tower]: [WHITE, [0.80, 0.78, 0.73], [0.72, 0.82, 0.88], WHITE],
};

/** The colour of one of them, always the same for the same one. */
export const paintOf = ({ kind, seed }) => PAINTS[kind][Math.floor(((seed * 7.3) % 1) * PAINTS[kind].length)];

/**
 * The outline that is turned round to make one: [radius, height, shade] from
 * the ground up, the shade being that of the face that ends there.
 */
export function profileOf({ kind, r, h, seed, open }) {
  if (kind === KIND.tank) {
    if (open) {
      const rim = Math.min(0.5, r * 0.1);
      const level = Math.max(0.3, h - 0.8);
      // A wall with a walkway, and what it holds a little below the rim.
      return [[r, -sinkOf(r), 1], [r, h, 0.85], [r - rim, h, 0.8], [r - rim, level, 0.6], [0, level, 0.42]];
    }
    // A roof that is hardly a cone.
    return [[r, -sinkOf(r), 1], [r, h, 1], [0, h + Math.min(2.5, r * 0.09), 0.9]];
  }
  if (kind === KIND.silo) {
    const cone = Math.min(h * 0.2, r * 0.7);
    return [[r, -sinkOf(r), 1], [r, h - cone, 1], [r * 0.2, h, 0.82], [0, h, 0.82]];
  }
  if (seed < 0.5) {
    // A ball on a stalk, as they are welded in America and Australia.
    const s = Math.max(1.1, h * 0.04);
    const b = Math.min(9.5, Math.max(4, h * 0.21));
    const [low, top] = [h - 1.7 * b, h];
    const at = (t) => [b * Math.sin(Math.PI * t), low + (top - low) * (1 - Math.cos(Math.PI * t)) / 2];
    return [
      [s * 2.4, -sinkOf(s * 2.4), 1], [s * 2.4, 0, 1], [s, h * 0.1, 0.95], [s, low + (top - low) * 0.1, 1],
      [...at(0.22), 0.86], [...at(0.36), 0.92], [...at(0.5), 1], [...at(0.64), 1], [...at(0.8), 0.97], [0, top, 0.94],
    ];
  }
  // A shaft with a drum on it that is wider at the top, as they are poured
  // in concrete in Europe, Africa and Asia.
  const s = Math.max(1.8, h * 0.075);
  const b = Math.min(10, Math.max(3.8, h * 0.2));
  return [[s, -sinkOf(s), 1], [s, h * 0.6, 0.97], [b * 0.8, h * 0.72, 0.84], [b, h * 0.93, 1], [b * 0.45, h, 0.9], [0, h, 0.9]];
}

/**
 * An outline turned round into a mesh.
 * @param {number[][]} profile  profileOf's
 * @param {(i: number, shade: number) => number[]} toneOf  the colour of the face that ends at corner i
 * @param {number} [turn]  where round it the first corner is
 */
export function turned(profile, toneOf, turn = 0) {
  const widest = Math.max(...profile.map(([r]) => r));
  const sides = widest > 14 ? 24 : widest > 5 ? 16 : 10;
  const mesh = { position: [], normal: [], colour: [], index: [] };
  for (let i = 1; i < profile.length; i += 1) {
    const [r0, z0] = profile[i - 1];
    const [r1, z1, shade] = profile[i];
    const long = Math.hypot(r1 - r0, z1 - z0);
    if (!long) continue;
    // Square to the outline, and outward.
    const [out, up] = [(z1 - z0) / long, (r0 - r1) / long];
    const first = mesh.position.length / 3;
    const tone = toneOf(i, shade);
    for (let k = 0; k <= sides; k += 1) {
      const a = (k / sides) * 2 * Math.PI + turn;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      for (const [r, zed] of [[r0, z0], [r1, z1]]) {
        mesh.position.push(c * r, s * r, zed);
        mesh.normal.push(c * out, s * out, up);
        mesh.colour.push(...tone);
      }
    }
    for (let k = 0; k < sides; k += 1) {
      const a = first + k * 2;
      if (r1 > 0) mesh.index.push(a, a + 2, a + 3);
      if (r0 > 0) mesh.index.push(a, a + 3, a + 1);
    }
  }
  return mesh;
}

/**
 * One of them as a mesh, metres east, north and up from its foot. Round, so
 * the faces share their corners along the way round and the light runs
 * smoothly over them.
 *
 * @returns {{position: number[], normal: number[], colour: number[], index: number[]}}
 */
export function tankMesh(thing) {
  const profile = profileOf(thing);
  const paint = paintOf(thing);
  // Water is not painted the tank's colour.
  return turned(profile, (i, shade) => (thing.open && i === profile.length - 1 ? [0.36, 0.40, 0.36] : paint.map((c) => c * shade)), thing.seed);
}
