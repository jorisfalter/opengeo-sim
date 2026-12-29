// The roads of roadtiles.js, laid on the globe as an imagery layer.
//
// One layer, directly above the Sentinel-2 base and below every national
// orthophoto. That order is the whole of "only where the photograph is too
// coarse to show a road": where an orthophoto has pixels it covers the
// drawn roads with the real ones, and where it has none — beyond a border,
// or its no-data colour keyed out — Sentinel shows through with the roads
// on it. Nothing has to know where a coverage ends.
//
// What does have to be known is where not to bother. Under a photograph
// that hides them the roads would still be fetched and painted, so tiles
// inside the box of an orthophoto layer are refused, except in the
// foreign corners of such a box (UNCOVERED in roadtiles.js).
import { ImageryLayer, Math as CesiumMath, UrlTemplateImageryProvider } from 'cesium';
import {
  createRoadSource, drawRoads, MAX_LEVEL, MIN_LEVEL, ROADS_CREDIT, roadsWanted, sourceTile,
} from './roadtiles.js';
import { offThread } from './roadloader.js';
import { tileBounds } from './vectortile.js';

// What a tile with no road is answered with; one object for all of them.
const NO_ROADS_HERE = new Error('no roads on this tile');

const SIZE = 512;
// Vector tiles on the wire at once. Above it the globe is told to ask again
// later, which it does nearest first, so a turn does not leave the tiles of
// the old heading queued ahead of the ones now in view.
const MAX_PENDING = 6;
// A layer wider than this is not a country's orthophotos.
const WIDEST_SHARP_DEG = 70;

/**
 * @param {import('cesium').Viewer} viewer its other layers say where the sharp photographs are
 * @param {{coarse?: boolean}} [options] `coarse` stops one level sooner, for a tablet
 */
export function createRoadDrape(viewer, { coarse = false } = {}) {
  // Tiles are fetched and decoded in a worker (roadread.js); what is left
  // for this thread is the painting.
  const source = createRoadSource({ read: offThread('drape'), onBack: () => provider._reload?.() });
  // A tile with no road on it is refused rather than answered with a
  // transparent picture. Most of the world is that tile, and a picture —
  // even of one pixel — is a texture on every ground tile it touches: a
  // sampler in the shader and an entry in every per-tile array, each frame.
  // A refused tile whose parents are refused as well is drawn without this
  // layer at all. See "Empty road tiles" in docs/streets.md.
  const nothing = () => Promise.reject(NO_ROADS_HERE);
  const state = { drawn: 0, blank: 0, skipped: 0, paintMs: 0 };

  const provider = new UrlTemplateImageryProvider({
    // Never fetched: requestImage below paints every tile.
    url: 'roads/{z}/{x}/{y}',
    tileWidth: SIZE,
    tileHeight: SIZE,
    maximumLevel: coarse ? MAX_LEVEL - 1 : MAX_LEVEL,
    credit: ROADS_CREDIT,
  });
  // With nobody listening Cesium writes every refusal to the console.
  provider.errorEvent.addEventListener(() => {});
  const layer = new ImageryLayer(provider);
  // Painted, not photographed: under snow (sky.js) a road stays a road.
  layer.drawn = true;

  // The boxes of the orthophoto layers, read when first needed and again
  // when a layer has been added since: this one is created before the sky
  // and its night layer, and a layer may get its provider later still.
  let sharp = [];
  let sharpFor = '';
  const sharpBoxes = () => {
    const layers = viewer.imageryLayers;
    let ready = 0;
    for (let i = 0; i < layers.length; i += 1) if (layers.get(i).imageryProvider) ready += 1;
    if (`${layers.length}/${ready}` === sharpFor) return sharp;
    sharpFor = `${layers.length}/${ready}`;
    sharp = [];
    for (let i = 0; i < layers.length; i += 1) {
      const other = layers.get(i);
      const r = other.imageryProvider?.rectangle;
      if (other === layer || other.isBaseLayer() || other.unlit || !r) continue;
      const box = [r.south, r.west, r.north, r.east].map(CesiumMath.toDegrees);
      if (box[3] - box[1] < WIDEST_SHARP_DEG) sharp.push(box);
    }
    return sharp;
  };

  provider.requestImage = (x, y, level) => {
    if (level < MIN_LEVEL) return nothing();
    const [south, west, north, east] = tileBounds(level, x, y);
    if (!roadsWanted((south + north) / 2, (west + east) / 2, sharpBoxes())) {
      state.skipped += 1;
      return nothing();
    }
    const from = sourceTile(level, x, y);
    if (source.pending >= MAX_PENDING && !source.has(from.z, from.x, from.y)) return undefined;
    return source.tile(from.z, from.x, from.y).then((roads) => {
      if (!roads.lines) {
        state.blank += 1;
        return nothing();
      }
      const canvas = document.createElement('canvas');
      canvas.width = SIZE;
      canvas.height = SIZE;
      const began = performance.now();
      const lines = drawRoads(canvas.getContext('2d'), roads, { level, x, y, size: SIZE });
      state.paintMs += performance.now() - began;
      if (!lines) {
        state.blank += 1;
        return nothing();
      }
      state.drawn += 1;
      return canvas;
    });
  };

  return {
    layer,
    /** Whether a national photograph shows this ground, roads and parked cars and all. */
    photographed: (lat, lon) => !roadsWanted(lat, lon, sharpBoxes()),
    /** What has been asked and painted, for a test or a photograph's caption. */
    get state() {
      return { ...state, ...source.stats, shown: viewer.imageryLayers.contains(layer) && layer.show };
    },
  };
}
