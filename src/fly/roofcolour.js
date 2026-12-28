// The colour of a roof, read off the photograph it stands on.
//
// A streamed building had one of ten greys picked for an Alpine town
// (facade.js), so Kumasi, Chiang Mai, Córdoba and Belgrade were the same
// town in the same concrete, standing on photographs that are rust-orange,
// red and blue, white, and brown. The photograph already knows what colour
// each roof is: Sentinel-2 at ten metres a pixel is about one pixel a house.
// So the tile of the base photograph that lies under a tile of buildings is
// fetched with it (the same URL the globe draws, so it is usually in the
// browser's cache already), and each building takes the colour found under
// its own middle.
//
// What a pixel is not, is a roof. It is a roof and the yard and the tree
// beside it, so three things are done to it before it is a colour:
//
// - A big roof is averaged over its own size, a small one over the pixels
//   it touches.
// - Green is not believed. A house under trees reads as trees, and painted
//   that colour it would vanish into the ground; it is pulled toward what
//   the roofs of its own tile are that are not green, and what green is
//   left after that is taken out.
// - It is lifted and given back some of the colour the mixing took, since a
//   roof is brighter than the ten metres of town around it.
//
// No Cesium and no DOM in the sums, so they run in the tile worker, in the
// main thread and in a Node test; only `photoReader` needs a browser.

/**
 * The base photograph, one 256 px tile. The same layer as `EOX` in
 * providers.js (`npm run test:buildings` checks that the two agree), kept
 * here as well because providers.js brings Cesium with it and this runs in
 * a worker.
 */
export const photoUrl = (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/${z}/${y}/${x}.jpg`;

/** The photograph has nothing finer; a building tile is never deeper than this either. */
export const PHOTO_MAX_ZOOM = 14;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Where a place falls in a tile's picture, in pixels (Web Mercator). */
export function pixelOf(lat, lon, z, x, y, size) {
  const n = 2 ** z;
  const s = Math.sin((clamp(lat, -85.05, 85.05) * Math.PI) / 180);
  return [
    (((lon + 180) / 360) * n - x) * size,
    ((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - y) * size,
  ];
}

/** How much a colour is vegetation rather than a roof, 0 to 1. */
export function greenness(r, g, b) {
  // Against red mostly, so that the olive of dry grass counts as well; and
  // against blue outright, so that a blue sheet roof does not.
  return clamp((g - Math.max(0.8 * r + 0.2 * b, b)) / 10, 0, 1);
}

// The same colour with its green taken down: past where `greenness` is 0,
// because a roof held exactly at that line is khaki, and a town of them is
// an army camp (Chiang Mai, first photograph).
const notGreen = ([r, g, b]) => [r, Math.min(g, Math.max(0.7 * r + 0.3 * b, b)), b];

/**
 * The mean colour of a disc of the picture, the middle counting most.
 * @param {Uint8ClampedArray|Uint8Array} pixels RGBA rows
 */
function discMean(pixels, size, px, py, radius) {
  const reach = Math.ceil(radius);
  const cx = clamp(Math.floor(px), 0, size - 1);
  const cy = clamp(Math.floor(py), 0, size - 1);
  let r = 0;
  let g = 0;
  let b = 0;
  let sum = 0;
  for (let dy = -reach; dy <= reach; dy += 1) {
    const yy = cy + dy;
    if (yy < 0 || yy >= size) continue;
    for (let dx = -reach; dx <= reach; dx += 1) {
      const xx = cx + dx;
      if (xx < 0 || xx >= size) continue;
      const weight = Math.max(0, 1 - Math.hypot(dx, dy) / (radius + 1));
      if (!weight) continue;
      const i = (yy * size + xx) * 4;
      r += pixels[i] * weight;
      g += pixels[i + 1] * weight;
      b += pixels[i + 2] * weight;
      sum += weight;
    }
  }
  return [r / sum, g / sum, b / sum];
}

// How a pixel becomes a roof. Looked at rather than derived (see
// docs/buildings.md, "Roofs in the colour of the place"): at 1.0 and 1.0 the
// boxes are the colour of the ground under them and the town disappears.
const LIFT = 1.12;
const SATURATION = 1.15;
// The darkest and the lightest a roof is allowed to be, as a mean of its
// three channels: a pixel in a tower's shadow is not a black roof, and a
// blown-out pixel has no colour left for the wall shader to shade.
const DARKEST = 62;
const LIGHTEST = 226;
// What a tile's roofs are taken to be when not one of them can be read:
// the middle of facade.js' palette.
const NEUTRAL = [152, 146, 136];

/** A stable number in 0..1 for a building, so the same roof is the same roof. */
const jitter = (lat, lon) => {
  const h = Math.sin(lat * 12989.8 + lon * 78233.1) * 43758.5453;
  return h - Math.floor(h);
};

/**
 * Give each building of a tile the colour of the photograph under it, as
 * `roof`: 0xRRGGBB.
 *
 * @param {{lat: number, lon: number, area: number, roof?: number}[]} buildings  of tile z/x/y
 * @param {Uint8ClampedArray|Uint8Array} pixels  the photograph of the same tile, RGBA, `size` square
 * @returns {{read: number, green: number, mean: number[]}} how many roofs were read, how many of
 *   those were mostly vegetation, and the tile's roof colour
 */
export function roofColours(buildings, pixels, size, z, x, y) {
  if (!buildings.length || !pixels || pixels.length < size * size * 4) return { read: 0, green: 0, mean: NEUTRAL };
  const metresPerPixel = (40075016.686 * Math.cos((buildings[0].lat * Math.PI) / 180)) / 2 ** z / size;
  const samples = buildings.map((b) => {
    const [px, py] = pixelOf(b.lat, b.lon, z, x, y, size);
    // Half the side of a square of the same area, less the pixel the edge
    // shares with the street; never less than the one pixel it is in.
    const radius = clamp(Math.sqrt(b.area) / 2 / metresPerPixel - 0.5, 0.6, 5);
    return discMean(pixels, size, px, py, radius);
  });
  // The tile's own roofs: the ones that are not trees, the big ones counting
  // most because their pixels are all roof.
  const mean = [0, 0, 0];
  let weightSum = 0;
  let green = 0;
  samples.forEach(([r, g, b], i) => {
    const veg = greenness(r, g, b);
    if (veg > 0.5) green += 1;
    const weight = (1 - veg) * Math.min(buildings[i].area, 2000);
    mean[0] += r * weight;
    mean[1] += g * weight;
    mean[2] += b * weight;
    weightSum += weight;
  });
  const typical = notGreen(weightSum > 0 ? mean.map((v) => v / weightSum) : NEUTRAL);
  samples.forEach((sample, i) => {
    const veg = greenness(...sample);
    let c = notGreen(sample.map((v, k) => v + (typical[k] - v) * veg));
    const grey = (c[0] + c[1] + c[2]) / 3;
    const b = buildings[i];
    // A few per cent either way, so a terrace that shares one pixel is not
    // one slab — and so facade.js, which seeds a wall's bays from its
    // colour, does not give every house on the street the same windows.
    const own = 0.93 + 0.14 * jitter(b.lat, b.lon);
    const target = clamp(grey * LIFT * own, DARKEST, LIGHTEST);
    c = c.map((v) => clamp(Math.round(target + (v - grey) * SATURATION * (target / Math.max(grey, 1))), 0, 255));
    b.roof = (c[0] << 16) | (c[1] << 8) | c[2];
  });
  return { read: samples.length, green, mean: typical.map(Math.round) };
}

/**
 * The photograph of a tile as pixels, in a browser (window or worker).
 *
 * `null` where there is no way to read a picture (Node, a browser without
 * OffscreenCanvas): the buildings then keep the palette, as before. Every
 * failure — a 404 over the pole, a timeout, a picture that will not decode
 * — is `null` too, never an error: a town in grey is better than no town.
 *
 * `url` is for another picture read the same way (canopy.js).
 *
 * @returns {((z: number, x: number, y: number, signal?: AbortSignal) => Promise<{pixels: Uint8ClampedArray, size: number}|null>)|null}
 */
export function photoReader({ fetchImpl = (...a) => fetch(...a), timeoutMs = 5000, now = () => Date.now(), url = photoUrl } = {}) {
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return null;
  // The buildings of a tile wait for its photograph. While the photograph's
  // server is not answering, every tile of a town would wait the full
  // timeout for nothing; after three misses in a row it is not asked for a
  // minute, and the buildings come straight away in the palette.
  let misses = 0;
  let restUntil = 0;
  return async (z, x, y, signal) => {
    if (now() < restUntil) return null;
    let answered = false;
    const patience = new AbortController();
    const timer = setTimeout(() => patience.abort(), timeoutMs);
    const giveUp = () => patience.abort();
    signal?.addEventListener('abort', giveUp);
    try {
      const res = await fetchImpl(url(z, x, y), { signal: patience.signal });
      answered = true;
      if (!res.ok) return null;
      const bitmap = await createImageBitmap(await res.blob());
      const size = bitmap.width;
      if (!size || bitmap.height !== size) return null;
      const context = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true });
      if (!context) return null;
      context.drawImage(bitmap, 0, 0);
      bitmap.close?.();
      return { pixels: context.getImageData(0, 0, size, size).data, size };
    } catch {
      return null;
    } finally {
      if (answered) misses = 0;
      else if (!signal?.aborted && (misses += 1) >= 3) {
        misses = 0;
        restUntil = now() + 60000;
      }
      clearTimeout(timer);
      signal?.removeEventListener('abort', giveUp);
    }
  };
}
