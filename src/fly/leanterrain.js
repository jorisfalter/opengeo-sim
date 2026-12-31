// The finest ground, without its picture of the water.
//
// The terrain server sends two things in a tile: the shape of the ground,
// and — because the sea is drawn from it (water.js) — a picture of where the
// water is, 256 by 256, one byte a point. It sends that picture as it is:
// 65,536 bytes, whether the tile is the coast of Norway or a meadow with one
// ditch in it. Only a tile that is all land or all sea gets a single byte.
//
// The shape is the small part. Measured on 30 December 2026, level 14, the
// level the ground under a low aeroplane is drawn at:
//
//   Schiphol     69 kB a tile, of which  3.5 kB is ground
//   Amsterdam    75 kB                   9.7 kB
//   Munich, east 73 kB                   7.3 kB
//   Nice         81 kB                  15 kB
//
// and nothing on the way compresses it. So nine tenths of what a start at
// Schiphol asked the terrain server for was a bitmap of ditches.
//
// The picture one level up covers four of these tiles, and is the same water
// drawn at half the sharpness: ten metres a point instead of five. Enlarged
// again it differs from the fine one in 0 to 3.5 % of the points, all of them
// on a shoreline (scripts/test-leanterrain.mjs --live prints it). So the
// finest level is asked for without its picture, and each tile is handed its
// quarter of its parent's: one picture for four tiles, and usually none at
// all, because Cesium has fetched the parent on its way down.
//
// Which request carries the picture is decided by the level and by nothing
// else. The server does not say `Vary: Accept`, so a browser's cache, and the
// tile cupboard of public/sw.js, answer by address alone: one address asked
// for both ways would get whichever answer came first.
//
// No Cesium in here, so the test can run it in node.

/** The level that goes without: the finest the server has. */
export const LEAN_LEVEL = 14;
// How many parents' pictures are kept, most recently used last. One is at
// most 64 kB, and a view from the cockpit at this level is a few dozen.
const KEEP = 64;
// How long a tile waits for its parent's picture. After that it is handed
// over without, and Cesium draws the water of the nearest tile above it: the
// shape of the ground is not held up by a picture that does not come.
const PATIENCE_MS = 10000;

const DRY = new Uint8Array([0]);
const WET = new Uint8Array([255]);

/**
 * A quarter of a picture of the water: `east` and `south` are 0 or 1, the
 * way Cesium numbers a tile's children (x & 1, y & 1; rows run from the
 * north). One byte when the quarter is all land or all water, which is what
 * the server itself sends for such a tile; null when there is nothing to cut.
 */
export function quarter(mask, east, south) {
  if (!mask?.length) return null;
  if (mask.length === 1) return mask[0] ? WET : DRY;
  const side = Math.sqrt(mask.length);
  const half = side / 2;
  if (!Number.isInteger(half)) return null;
  const out = new Uint8Array(half * half);
  let dry = 0;
  let wet = 0;
  for (let row = 0; row < half; row += 1) {
    const from = (south * half + row) * side + east * half;
    for (let col = 0; col < half; col += 1) {
      const value = mask[from + col];
      out[row * half + col] = value;
      if (value === 0) dry += 1;
      else if (value === 255) wet += 1;
    }
  }
  if (dry === out.length) return DRY;
  if (wet === out.length) return WET;
  return out;
}

/** `promise`, or null once `ms` have gone by. */
function within(promise, ms) {
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(resolve, ms, null); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/**
 * Makes a Cesium terrain provider ask for `level` without the water mask and
 * give each such tile its quarter of its parent's. Returns the same provider.
 *
 * Somebody who is only after a height (sampleTerrain brings no Request) gets
 * the tile as it comes: nothing is drawn from it.
 *
 * It needs two things of Cesium that are not in its documentation: the switch
 * `_requestWaterMask`, read while the request is being written, and
 * `_waterMask` on what comes back. Where the first is missing the provider is
 * left alone and everything is as it was.
 */
export function leanTerrain(provider, { level = LEAN_LEVEL, keep = KEEP, patienceMs = PATIENCE_MS } = {}) {
  if (provider?._requestWaterMask !== true) return provider;
  const ask = provider.requestTileGeometry.bind(provider);
  const quarters = new Map(); // "x/y" of a parent -> its four quarters
  const coming = new Map(); // "x/y" of a parent -> a promise of them, or of null

  const without = (x, y, request) => {
    provider._requestWaterMask = false;
    try {
      return ask(x, y, level, request);
    } finally {
      provider._requestWaterMask = true;
    }
  };

  /** Keeps what a parent says about the water. Null when it says nothing. */
  const remember = (key, data) => {
    const mask = data?.waterMask ?? data?._waterMask;
    const four = [quarter(mask, 0, 0), quarter(mask, 1, 0), quarter(mask, 0, 1), quarter(mask, 1, 1)];
    if (four.includes(null)) return null;
    quarters.delete(key);
    quarters.set(key, four);
    if (quarters.size > keep) quarters.delete(quarters.keys().next().value);
    return four;
  };

  /** A parent on its way, whoever asked for it. Null when it fails or is too long about it. */
  const expect = (key, asked) => {
    // One that does come after all is still kept, for the tiles after this.
    const arriving = within(asked.then((data) => remember(key, data), () => null), patienceMs);
    coming.set(key, arriving);
    arriving.then(() => { if (coming.get(key) === arriving) coming.delete(key); });
    return arriving;
  };

  async function quartersOf(px, py) {
    const key = `${px}/${py}`;
    const kept = quarters.get(key);
    if (kept) {
      quarters.delete(key);
      quarters.set(key, kept);
      return kept;
    }
    // The globe may be fetching it this moment; that one can be dropped
    // halfway, when the view turns, and then it is asked for here.
    const under = await coming.get(key);
    if (under) return under;
    if (coming.has(key)) return coming.get(key);
    const asked = ask(px, py, level - 1);
    return asked ? expect(key, asked) : null;
  }

  provider.requestTileGeometry = (x, y, tileLevel, request) => {
    if (tileLevel === level - 1) {
      const asked = ask(x, y, tileLevel, request);
      const key = `${x}/${y}`;
      if (asked && !quarters.has(key) && !coming.has(key)) expect(key, asked);
      return asked;
    }
    if (tileLevel !== level) return ask(x, y, tileLevel, request);
    const asked = without(x, y, request);
    // Nothing back is Cesium's scheduler being full; it comes round again.
    if (!asked || !request) return asked;
    // The parent is asked for now, beside the tile and not after it.
    const parent = within(quartersOf(x >> 1, y >> 1).catch(() => null), patienceMs);
    return asked.then(async (data) => {
      // A tile from before this, out of a cache, still has its own picture.
      if (!data || data.waterMask !== undefined) return data;
      const four = await parent;
      // Without one Cesium draws the water of the nearest tile above it.
      if (four) data._waterMask = four[(y & 1) * 2 + (x & 1)];
      return data;
    });
  };
  return provider;
}
