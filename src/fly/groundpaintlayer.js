// The streets of groundpaint.js as a Cesium imagery layer.
import { Credit, Event, ImageryLayer, WebMercatorTilingScheme } from 'cesium';
import {
  COVERED_LEVEL, MAX_LEVEL, MIN_LEVEL, PAINT_CREDIT, TILE_PX, createStrokeSource, paintTile, photographed,
  sourceOf, tileMidLat, tileMidLon,
} from './groundpaint.js';
import { offThread } from './roadloader.js';

// What a tile with no paint is answered with. One object for all of them:
// Cesium keeps the reason with the tile, and there are thousands.
const NOTHING_HERE = new Error('no streets on this tile');

/**
 * The paint as an imagery layer, added directly above the base layer.
 *
 * @param {import('cesium').Viewer} viewer
 * @param {object} [options]
 * @param {boolean} [options.enabled]
 * @param {(message: string) => void} [options.onStatus] told once when the streets cannot be had
 * @param {number} [options.finest] the finest level painted; a phone stops one
 *   level earlier, a quarter of the 30 to 50 MB of texture a desktop holds
 */
export function createGroundPaint(viewer, {
  enabled = true, onStatus = () => {}, finest = MAX_LEVEL,
} = {}) {
  // Tiles are fetched and decoded in a worker (roadread.js); what is left
  // for this thread is the painting.
  const source = createStrokeSource({ read: offThread('paint'), onBack: () => provider._reload?.() });
  const state = { painted: 0, blank: 0, failed: 0, capped: 0, skipped: 0 };
  let said = false;
  // Lying snow whitens the photographs and not this layer: right for a
  // street, which is ploughed, and wrong for a football field.
  let underSnow = false;

  // A tile with nothing on it is refused, not answered with a transparent
  // picture: open country, the sea, every level below the coarsest that is
  // painted, and everything under a national photograph. A picture, even of
  // one pixel, is a texture on every ground tile it touches — one more
  // sampler in that tile's shader, and one more entry in each of the dozen
  // arrays Cesium fills per tile per frame. A refusal is none: Cesium looks
  // for a parent picture to stretch, finds the parents refused as well, and
  // draws the tile without this layer (TileImagery.processStateMachine).
  // Measured at Chambéry, where the whole layer is under IGN's photograph:
  // see "Empty road tiles" in docs/streets.md.
  const nothing = () => {
    throw NOTHING_HERE;
  };

  const tilingScheme = new WebMercatorTilingScheme();

  // Where a national photograph may lie over the paint: inside the rectangle
  // of any layer above this one. Read from the layers that are there rather
  // than from a list of countries kept here, which would be a second copy of
  // providers.js to forget. A rectangle is a loose thing — IGN's holds Kent
  // and Wallonia, the American one Toronto and Tijuana — so inside one the
  // paint is not left out, only kept one level coarser: where the photograph
  // is, that is a quarter of the texture nobody sees, and where it is not,
  // the streets are still there, a little softer.
  let above = null;
  let aboveCount = -1;
  const mayBeCovered = (x, y, level) => {
    const layers = viewer.imageryLayers;
    if (layers.length !== aboveCount) {
      aboveCount = layers.length;
      above = [];
      for (let i = layers.indexOf(layer) + 1; i < layers.length; i += 1) {
        const rectangle = layers.get(i).imageryProvider?.rectangle;
        // A layer of the whole world (the night lights) covers nothing in
        // the sense meant here.
        if (rectangle && rectangle.width < Math.PI / 2) above.push(rectangle);
      }
    }
    const lon = (tileMidLon(level, x) * Math.PI) / 180;
    const lat = (tileMidLat(level, y) * Math.PI) / 180;
    return above.some((r) => lon >= r.west && lon <= r.east && lat >= r.south && lat <= r.north);
  };

  const credit = new Credit(PAINT_CREDIT);
  const provider = {
    tilingScheme,
    rectangle: tilingScheme.rectangle,
    tileWidth: TILE_PX,
    tileHeight: TILE_PX,
    minimumLevel: 0,
    maximumLevel: Math.min(finest, MAX_LEVEL),
    hasAlphaChannel: true,
    tileDiscardPolicy: undefined,
    errorEvent: new Event(),
    credit,
    proxy: undefined,
    // Before Cesium 1.104 a provider said when it was ready; harmless after.
    ready: true,
    readyPromise: Promise.resolve(true),
    getTileCredits: () => [],
    pickFeatures: () => undefined,
    async requestImage(x, y, level) {
      if (level < MIN_LEVEL) return nothing();
      // Certainly under a photograph: nothing is fetched and nothing kept.
      if (photographed(tileMidLat(level, y), tileMidLon(level, x))) {
        state.skipped += 1;
        return nothing();
      }
      // The same refusal, for a different reason: here the parent has paint,
      // so this is a lower finest level for one region.
      if (level > COVERED_LEVEL && mayBeCovered(x, y, level)) {
        state.capped += 1;
        throw new Error('coarser here');
      }
      const from = sourceOf(level, x, y);
      let strokes;
      try {
        strokes = await source.strokes(from.z, from.x, from.y);
      } catch {
        state.failed += 1;
        if (!said && source.stats.fetched === 0) {
          said = true;
          onStatus('Streets on the ground are not available right now');
        }
        return nothing();
      }
      if (!strokes.length) {
        state.blank += 1;
        return nothing();
      }
      const canvas = document.createElement('canvas');
      canvas.width = TILE_PX;
      canvas.height = TILE_PX;
      const drawn = paintTile(canvas.getContext('2d'), strokes, level, x, y, TILE_PX, !underSnow);
      if (!drawn) {
        state.blank += 1;
        return nothing();
      }
      state.painted += 1;
      return canvas;
    },
  };

  // With nobody listening Cesium writes every refusal to the console.
  provider.errorEvent.addEventListener(() => {});

  const layer = new ImageryLayer(provider, {
    // Nothing is painted below imagery level 14, which is what terrain
    // tiles of level 13 are given; the layer is not attached to the coarse
    // tiles that make up everything further than a few kilometres away.
    minimumTerrainLevel: MIN_LEVEL - 2,
    // Not quite opaque: the tone of the ground underneath comes through, so
    // a road in red earth is not the grey of a road in snow.
    alpha: 0.85,
    show: enabled,
  });
  // Painted, not photographed: when snow lies, sky.js whitens the
  // photographs and leaves this the colour of a ploughed street.
  layer.drawn = true;
  // Index 1: over the base, under every national photograph.
  viewer.imageryLayers.add(layer, Math.min(1, viewer.imageryLayers.length));

  return {
    layer,
    /**
     * Counts for the checks in scripts/. Pictures: painted, left blank, failed,
     * refused as too fine, skipped under a photograph. Vector tiles: fetched,
     * bytes, errors.
     */
    get state() {
      return { enabled: layer.show, finest: provider.maximumLevel, ...state, ...source.stats };
    },
    /**
     * How white the ground is, 0 to 1 (snow.js), every frame. From half way
     * the pitches are gone and the pictures made anew without them; they
     * come back well below that, so a thaw does not flicker.
     */
    snow(cover) {
      const next = underSnow ? cover > 0.25 : cover >= 0.5;
      if (next === underSnow) return;
      underSnow = next;
      if (state.painted + state.blank > 0) provider._reload?.();
    },
    toggle(on) {
      layer.show = on ?? !layer.show;
      return layer.show;
    },
  };
}
