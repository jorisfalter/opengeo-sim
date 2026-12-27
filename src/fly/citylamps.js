// Where the lights of a distant town go: the arithmetic, with no Cesium in it.
//
// NASA's Black Marble (see nightglow.js) is a photograph of the earth at
// night with one pixel every six hundred metres. Laid on the ground as a
// picture it is a smear. Read as a *measurement* — this much light came up
// from this patch of ground — it says where to stand lamps, and lamps are
// what a town is from the air: points, thousands of them, to the horizon.
//
// So each lit pixel is given a number of lamps in proportion to its light,
// and they are scattered inside it. Two things keep that honest and cheap:
//
// - the density falls with the square of the distance from the eye. A patch
//   of ground at range d covers about 1/d³ of the screen, so even then the
//   lamps crowd together towards the horizon, as they do from a real cockpit,
//   while the count stays bounded;
// - every lamp's place comes from a hash of its pixel and its number, never
//   from a random generator. Lamp 3 of a pixel is in the same spot whenever
//   it exists, so re-laying a block as the aeroplane moves adds and removes
//   lamps at the thin end and leaves the rest exactly where they were.
//
// citylights.js is the Cesium side. scripts/test-citylights.mjs checks this.
import { inClearway } from './treetiles.js';

export const GLOW_ZOOM = 8;
export const TILE_PX = 256;
/** A block is this many pixels on a side: one point collection, about 8 km. */
export const BLOCK_PX = 16;
export const BLOCKS = TILE_PX / BLOCK_PX;
// The ground under a tile is kept on a lattice, a node every GROUND_STEP
// pixels (2.4 km) from edge to edge. Not under every lit pixel: Cesium finds
// a height by walking every triangle of a terrain tile, so the cost is the
// number of points asked, and a city is twenty thousand lit pixels.
export const GROUND_STEP = 4;
export const GROUND_SIDE = TILE_PX / GROUND_STEP + 1;
// Between nodes that differ by more than this, the lattice is not the ground.
// Measured against a 30 m elevation model at Innsbruck, Chambéry and Lugano
// (Black Marble's own lit pixels, nodes at their true height): interpolated,
// 12-30 % of lamps stood more than 75 m above the ground and 2-7 % more than
// 150 m; at the lowest node over cells rougher than this, 0.4-1.9 % and
// 0-0.4 %. docs/citylights.md.
export const RUGGED_M = 60;

const DEG = Math.PI / 180;
const EARTH_M = 6378137;
const WORLD_PX = TILE_PX * 2 ** GLOW_ZOOM;
/** Metres per pixel at the equator, 611.5 at level 8. */
export const PIXEL_M = (2 * Math.PI * EARTH_M) / WORLD_PX;

// Lamps per square kilometre of fully lit ground close to the eye, and the
// slant range inside which that holds. A real street has a lamp every forty
// metres, which is some hundreds a square kilometre; this is the fraction of
// them that still reads as separate points from five kilometres away.
export const NEAR_DENSITY = 120;
export const NEAR_RANGE_M = 5000;
// An airfield is one of the brightest things in the photograph (Schiphol,
// Heathrow and Ezeiza are saturated white from fence to fence), but its
// light comes from the aprons, and a lamp scattered at random inside those
// pixels lands on a runway as readily as anywhere. No lamp within this much
// of a runway's centreline (the width of an instrument runway's strip), nor
// in the 300 m past its ends; the runway's own lights are lights.js's.
export const RUNWAY_CLEAR_M = 150;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/**
 * How lit a Black Marble pixel is, 0 to 1.
 *
 * The unlit ground of that picture is not black, it is moonlit blue: land
 * near rgb(16, 18, 32), snow and desert brighter than that, all of it with
 * more blue than red. Light from the ground is sodium orange until the
 * sensor saturates and then pure white. So: warm or white, and above the
 * faint halo the sensor's blur spreads a kilometre round every town — which
 * is what would otherwise stand lamps in the sea off every harbour.
 */
export function glowOf(r, g, b) {
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (!(r - b > 10 || lum > 190)) return 0;
  const glow = clamp((lum - 30) / 160, 0, 1);
  return glow < 0.08 ? 0 : glow;
}

/**
 * One tile's pixels as lit-ness, 0-255, and the light in each block.
 *
 * @param {Uint8ClampedArray|Uint8Array} rgba  256 × 256 × 4
 */
export function glowMap(rgba) {
  const glow = new Uint8Array(TILE_PX * TILE_PX);
  const blocks = new Float32Array(BLOCKS * BLOCKS);
  for (let k = 0; k < glow.length; k += 1) {
    const value = Math.round(glowOf(rgba[k * 4], rgba[k * 4 + 1], rgba[k * 4 + 2]) * 255);
    if (!value) continue;
    glow[k] = value;
    const row = Math.floor(k / TILE_PX);
    const col = k % TILE_PX;
    blocks[Math.floor(row / BLOCK_PX) * BLOCKS + Math.floor(col / BLOCK_PX)] += value / 255;
  }
  return { glow, blocks };
}

/** Longitude of a pixel column and latitude of a pixel row, world pixels. */
export const lonOf = (px) => (px / WORLD_PX) * 360 - 180;
export const latOf = (py) => Math.atan(Math.sinh(Math.PI * (1 - (2 * py) / WORLD_PX))) / DEG;
const pxOf = (lon) => ((lon + 180) / 360) * WORLD_PX;
const pyOf = (lat) => {
  const phi = clamp(lat, -85, 85) * DEG;
  return ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * WORLD_PX;
};

/** The tiles a circle of `reachM` round a point touches, nearest first. */
export function tilesAround(lat, lon, reachM) {
  const span = 2 ** GLOW_ZOOM;
  const dLat = reachM / 111320;
  const dLon = reachM / (111320 * Math.max(0.1, Math.cos(lat * DEG)));
  const x0 = Math.floor(pxOf(lon - dLon) / TILE_PX);
  const x1 = Math.floor(pxOf(lon + dLon) / TILE_PX);
  const y0 = Math.floor(pyOf(lat + dLat) / TILE_PX);
  const y1 = Math.floor(pyOf(lat - dLat) / TILE_PX);
  const cx = pxOf(lon) / TILE_PX - 0.5;
  const cy = pyOf(lat) / TILE_PX - 0.5;
  const out = [];
  for (let y = Math.max(0, y0); y <= Math.min(span - 1, y1); y += 1) {
    for (let tx = x0; tx <= x1; tx += 1) {
      const x = ((tx % span) + span) % span; // across the date line
      out.push({ x, y, key: `${x}/${y}`, distance: Math.hypot(tx - cx, y - cy) });
    }
  }
  return out.sort((a, b) => a.distance - b.distance);
}

/** Lamps per square kilometre of fully lit ground at a slant range. */
export function densityAt(slantM) {
  const ratio = NEAR_RANGE_M / Math.max(slantM, NEAR_RANGE_M);
  return NEAR_DENSITY * ratio * ratio;
}

const metresBetween = (lat0, lon0, lat1, lon1) => {
  let dLon = lon1 - lon0;
  if (dLon > 180) dLon -= 360;
  if (dLon < -180) dLon += 360;
  return Math.hypot((lat1 - lat0) * 111320, dLon * 111320 * Math.cos(((lat0 + lat1) / 2) * DEG));
};

/**
 * What a block would hold from here, before the cap: its distance and the
 * number of lamps its light asks for.
 *
 * @param {{x: number, y: number, blocks: Float32Array}} tile
 * @param {{lat: number, lon: number, agl: number, reach: number}} eye
 */
export function blockWish(tile, bx, by, eye) {
  const light = tile.blocks[by * BLOCKS + bx];
  if (!light) return null;
  const lat = latOf(tile.y * TILE_PX + (by + 0.5) * BLOCK_PX);
  const lon = lonOf(tile.x * TILE_PX + (bx + 0.5) * BLOCK_PX);
  const side = PIXEL_M * Math.cos(lat * DEG);
  const distance = metresBetween(eye.lat, eye.lon, lat, lon);
  // A block is in reach when any of it is.
  if (distance - side * BLOCK_PX * 0.71 > eye.reach) return null;
  const areaKm2 = (side * side) / 1e6;
  const lamps = light * areaKm2 * densityAt(Math.hypot(distance, eye.agl));
  return { distance, lamps };
}

// A hash of two integers to [0, 1): the lamps' only source of chance.
function chance(a, b) {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/**
 * The lamps of one block, seen from `eye`.
 *
 * `tile.ground` holds the terrain at the lattice nodes, NaN where it has not
 * been asked yet; a pixel whose four nodes are not all there gets no lamps
 * this time, and the nodes are listed in `missing` so the caller can ask.
 *
 * @param {{x: number, y: number, glow: Uint8Array, ground: Float32Array}} tile
 * @param {{lat: number, lon: number, agl: number, reach: number, scale?: number,
 *   clear?: {lat1: number, lon1: number, lat2: number, lon2: number, half: number}[]}} eye
 *   `scale` thins every pixel alike, which is how the cap is kept; `clear`
 *   are runway strips (treetiles.js' `clearways`) where no lamp stands.
 * @returns {{count: number, lat: Float64Array, lon: Float64Array, height: Float32Array,
 *   led: Uint8Array, shine: Uint8Array, missing: number[]}}
 */
export function scatterBlock(tile, bx, by, eye) {
  const scale = eye.scale ?? 1;
  const lats = [];
  const lons = [];
  const heights = [];
  const led = [];
  const shine = [];
  const missing = new Set();
  const { glow, ground } = tile;
  // Only the strips that can reach into this block, so that the usual block
  // with no airfield near it pays nothing per lamp.
  const north = latOf(tile.y * TILE_PX + by * BLOCK_PX) + 0.01;
  const south = latOf(tile.y * TILE_PX + (by + 1) * BLOCK_PX) - 0.01;
  const west = lonOf(tile.x * TILE_PX + bx * BLOCK_PX) - 0.015;
  const east = lonOf(tile.x * TILE_PX + (bx + 1) * BLOCK_PX) + 0.015;
  const strips = (eye.clear ?? []).filter((r) => Math.max(r.lat1, r.lat2) > south
    && Math.min(r.lat1, r.lat2) < north && Math.max(r.lon1, r.lon2) > west && Math.min(r.lon1, r.lon2) < east);
  for (let row = by * BLOCK_PX; row < (by + 1) * BLOCK_PX; row += 1) {
    const py = tile.y * TILE_PX + row;
    const lat = latOf(py + 0.5);
    const side = PIXEL_M * Math.cos(lat * DEG);
    const areaKm2 = (side * side) / 1e6;
    for (let col = bx * BLOCK_PX; col < (bx + 1) * BLOCK_PX; col += 1) {
      const index = row * TILE_PX + col;
      if (!glow[index]) continue;
      const px = tile.x * TILE_PX + col;
      const distance = metresBetween(eye.lat, eye.lon, lat, lonOf(px + 0.5));
      if (distance > eye.reach) continue;
      const wish = (glow[index] / 255) * areaKm2 * densityAt(Math.hypot(distance, eye.agl)) * scale;
      const seed = Math.imul(py, 65537) ^ px;
      const count = Math.floor(wish) + (chance(seed, -1) < wish - Math.floor(wish) ? 1 : 0);
      if (!count) continue;
      // The four lattice nodes round this pixel.
      const gi = Math.floor(col / GROUND_STEP);
      const gj = Math.floor(row / GROUND_STEP);
      const n00 = gj * GROUND_SIDE + gi;
      const n01 = n00 + GROUND_SIDE;
      const h00 = ground[n00];
      const h10 = ground[n00 + 1];
      const h01 = ground[n01];
      const h11 = ground[n01 + 1];
      if (Number.isNaN(h00) || Number.isNaN(h10) || Number.isNaN(h01) || Number.isNaN(h11)) {
        if (Number.isNaN(h00)) missing.add(n00);
        if (Number.isNaN(h10)) missing.add(n00 + 1);
        if (Number.isNaN(h01)) missing.add(n01);
        if (Number.isNaN(h11)) missing.add(n01 + 1);
        continue;
      }
      // Where the four nodes disagree by more than RUGGED_M the pixel is in a
      // valley or on a slope, and a lamp between them would hang in the air
      // over the valley floor: it stands at the lowest node instead. Lamps
      // that puts inside a slope are hidden by it, which is where the
      // photograph's blur put light on a hillside with no houses anyway.
      const low = Math.min(h00, h10, h01, h11);
      const rugged = Math.max(h00, h10, h01, h11) - low > RUGGED_M;
      for (let n = 0; n < count; n += 1) {
        const u = chance(seed, n * 4);
        const v = chance(seed, n * 4 + 1);
        const fx = (col + u) / GROUND_STEP - gi;
        const fy = (row + v) / GROUND_STEP - gj;
        const lampLat = latOf(py + v);
        const lampLon = lonOf(px + u);
        if (strips.length && inClearway(lampLat, lampLon, strips)) continue;
        lats.push(lampLat);
        lons.push(lampLon);
        heights.push(rugged ? low
          : h00 * (1 - fx) * (1 - fy) + h10 * fx * (1 - fy) + h01 * (1 - fx) * fy + h11 * fx * fy);
        // One lamp in three is a white one, as on streetlights.js's streets.
        led.push(chance(seed, n * 4 + 2) < 0.33 ? 1 : 0);
        // And they are not all one brightness: a floodlit yard, a back lane.
        shine.push(Math.round(140 + 115 * chance(seed, n * 4 + 3)));
      }
    }
  }
  return {
    count: lats.length,
    lat: Float64Array.from(lats),
    lon: Float64Array.from(lons),
    height: Float32Array.from(heights),
    led: Uint8Array.from(led),
    shine: Uint8Array.from(shine),
    missing: [...missing],
  };
}

/** Where a lattice node is, for asking the terrain about it. */
export const nodePlace = (tile, node) => ({
  lat: latOf(tile.y * TILE_PX + Math.floor(node / GROUND_SIDE) * GROUND_STEP),
  lon: lonOf(tile.x * TILE_PX + (node % GROUND_SIDE) * GROUND_STEP),
});

/**
 * How far the lights of a town can be seen from a height, in metres: the
 * horizon, plus what stands above it on the far side.
 */
export function horizonM(aglM) {
  return 3570 * Math.sqrt(Math.max(aglM, 2) + 40) + 8000;
}
