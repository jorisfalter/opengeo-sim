// Where trees actually stand, anywhere on earth: canopy height at 30 m.
//
// The tree stream (treetiles.js) plants the woods OpenStreetMap has mapped,
// and outside Europe and North America most woods have never been mapped:
// at 40 ordinary airfields drawn at random (scripts/tree-survey.mjs,
// docs/trees.md) the map gave Africa, Asia and South America a fraction of
// the trees that stand there, and a third of the fields none at all — the
// forest on the photograph stayed a flat green smear.
//
// The trees themselves have been measured: Potapov et al. 2021, "Mapping
// global forest canopy height through integration of GEDI and Landsat
// data", the height of the canopy in 2020 for every 30 m of land, CC BY 4.0.
// Global Forest Watch serves it as ordinary map tiles with open CORS and no
// key: one PNG per zoom-12 tile, a pixel painted where the canopy is at
// least so many metres and left clear where it is not, its shade the
// height. So a lattice point is a tree when the map says wood *or* the
// satellite says canopy, and a town with no mapped wood gets the trees it
// has.
//
// Seven metres, not the five the tiles also come in. Checked against a
// third opinion (ESA WorldCover 2021, in the survey): of the trees a 5 m
// canopy adds, WorldCover sees trees under 59 % of those measured at 5 m
// and 71 % at 6 m, against 85 % at 8 m and 96 % and more from 14 m. The low
// readings are where a lidar on a steep slope takes scrub for canopy — El
// Hierro's lava slopes came out a forest. The tiles' few opaque pixels
// without a shade were no better (78 %, 11 % on El Hierro) and are not
// believed either.
//
// No Cesium and no DOM in the sums, so they run in the tree worker and in a
// Node test; only `canopyReader` needs a browser.
import { photoReader, pixelOf } from './roofcolour.js';

/** The deepest the tiles go: 38 m a pixel at the equator, 27 m at 45°. */
export const CANOPY_ZOOM = 12;

/** The least canopy that is taken for a tree, in metres. */
export const CANOPY_MIN_M = 7;

/** Canopy of seven metres and more: a tree, not a shrub, a crop or a slope. */
export const canopyUrl = (z, x, y) => `https://tiles.globalforestwatch.org/umd_tree_cover_height_2020/v2022/tch_${CANOPY_MIN_M}/${z}/${x}/${y}.png`;

export const CANOPY_CREDIT = 'Tree cover: Potapov et al. 2021 (UMD GLAD) via Global Forest Watch, CC BY 4.0';

/**
 * The height a pixel stands for, in metres; 0 where there is no tree.
 *
 * The tiles' ramp, read off the tiles themselves by laying the 5, 7, 10,
 * 15 and 20 m layers over each other: white-green for a low canopy down to
 * (0, 102, 0) at thirty metres and above, 8.33 of red a metre, the same in
 * every layer. An opaque pixel off the ramp (black) has no height and is
 * no tree.
 */
export function canopyHeight(r, g, b, a) {
  if (a < 128 || g < 90) return 0;
  const metres = (255 - r) * 0.12;
  // Half a metre of slack: the ramp is in steps, and seven is drawn 6.96.
  return metres >= CANOPY_MIN_M - 0.5 ? Math.min(30, metres) : 0;
}

/**
 * The canopy over a place, in metres; 0 where there is none or the place
 * is off the picture.
 *
 * @param {{pixels: Uint8ClampedArray|Uint8Array, size: number, z: number, x: number, y: number}} canopy
 */
export function heightAt(canopy, lat, lon) {
  const { pixels, size, z, x, y } = canopy;
  const [px, py] = pixelOf(lat, lon, z, x, y, size);
  const cx = Math.floor(px);
  const cy = Math.floor(py);
  if (cx < 0 || cy < 0 || cx >= size || cy >= size) return 0;
  const i = (cy * size + cx) * 4;
  return canopyHeight(pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]);
}

/**
 * The canopy tile over a tile of trees, as pixels, in a browser.
 *
 * A zoom-13 cell is a quarter of a zoom-12 picture, so the picture is kept
 * for its other three quarters: the last `keep` are remembered, and the
 * browser's own cache has the rest (the tiles are served to be kept a
 * year). `null` in Node and for every failure, as roofcolour.js' reader:
 * the mapped woods are planted then, as before.
 *
 * @returns {((z: number, x: number, y: number) =>
 *   Promise<{pixels: Uint8ClampedArray, size: number, z: number, x: number, y: number}|null>)|null}
 *   for the tile z/x/y of trees
 */
export function canopyReader({ fetchImpl = (...a) => fetch(...a), timeoutMs = 8000, keep = 6, read = photoReader({ fetchImpl, timeoutMs, url: canopyUrl }) } = {}) {
  if (!read) return null;
  const kept = new Map(); // 'x/y' -> Promise<picture|null>
  return (z, x, y) => {
    const shift = Math.max(0, z - CANOPY_ZOOM);
    const cz = z - shift;
    const cx = Math.floor(x / 2 ** shift);
    const cy = Math.floor(y / 2 ** shift);
    const key = `${cz}/${cx}/${cy}`;
    let picture = kept.get(key);
    if (picture) {
      // Most lately used last, so the oldest is the first to go.
      kept.delete(key);
      kept.set(key, picture);
      return picture;
    }
    // Not this caller's signal: three other cells are waiting for the same
    // picture, and one of them giving up must not take it from the rest.
    picture = read(cz, cx, cy).then((p) => (p ? { ...p, z: cz, x: cx, y: cy } : null), () => null);
    kept.set(key, picture);
    // A miss is not remembered, or one dropped request is a bare cell for
    // as long as the page lives.
    picture.then((p) => { if (!p && kept.get(key) === picture) kept.delete(key); });
    while (kept.size > keep) kept.delete(kept.keys().next().value);
    return picture;
  };
}
