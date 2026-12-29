#!/usr/bin/env node
// A road tile with nothing on it costs the ground nothing.
//
//   npm run test:emptytiles     # seconds, no network, no browser
//
// The two layers that paint OpenStreetMap's roads on the ground
// (groundpaintlayer.js, roaddrape.js) lie over the whole globe and have
// something to paint on a small part of it. What they answer for the rest
// decides what every ground tile costs: a transparent picture, even of one
// pixel, is a texture on the tile — a sampler in its shader and an entry in
// each per-tile array Cesium fills every frame — while a refusal is nothing,
// provided the parents are refused too. That last part is Cesium's doing and
// not ours, so it is checked here against the Cesium that is installed, with
// its own ImageryLayer and TileImagery and no drawing:
//   - under a national photograph, in open country and at the levels too
//     coarse to paint, a tile ends with no picture at all, for both layers;
//   - each parent on the way up is asked once, and never over the network;
//   - a tile with roads still gets its picture;
//   - an empty tile under a painted one is drawn from the painted one, so a
//     refusal never rubs out paint that is there.
import assert from 'node:assert/strict';
import { ImageryLayer, ImageryLayerCollection, Rectangle, UrlTemplateImageryProvider } from 'cesium';
import TileImagery from '@cesium/engine/Source/Scene/TileImagery.js';
import ImageryState from '@cesium/engine/Source/Scene/ImageryState.js';
import { tileAt } from '../src/fly/vectortile.js';
import { MIN_LEVEL as PAINT_MIN, VECTOR_ZOOM } from '../src/fly/groundpaint.js';
import { MIN_LEVEL as ROADS_MIN, SOURCE_MAX_ZOOM } from '../src/fly/roadtiles.js';

let failures = 0;
const check = async (name, fn) => {
  try {
    await fn();
    console.log(`ok    ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL  ${name}\n      ${error.message}`);
  }
};

// ---- A vector tile written by hand: one main road across the middle.
const varint = (n, out) => { while (n >= 128) { out.push((n % 128) | 128); n = Math.floor(n / 128); } out.push(n); };
const zig = (n) => (n < 0 ? -2 * n - 1 : 2 * n);
const field = (num, wire, out) => varint(num * 8 + wire, out);
const bytesOf = (num, payload, out) => { field(num, 2, out); varint(payload.length, out); out.push(...payload); };
const str = (s) => [...new TextEncoder().encode(s)];
function roadTile() {
  const geometry = [];
  varint(1 | (1 << 3), geometry); varint(zig(0), geometry); varint(zig(2048), geometry);
  varint(2 | (1 << 3), geometry); varint(zig(4096), geometry); varint(zig(0), geometry);
  const feature = [];
  bytesOf(2, [0, 0], feature);
  field(3, 0, feature); varint(2, feature);
  bytesOf(4, geometry, feature);
  const layer = [];
  bytesOf(1, str('transportation'), layer);
  bytesOf(2, feature, layer);
  bytesOf(3, str('class'), layer);
  const value = [];
  bytesOf(1, str('primary'), value);
  bytesOf(4, value, layer);
  field(5, 0, layer); varint(4096, layer);
  const out = [];
  bytesOf(3, layer, out);
  return new Uint8Array(out);
}

// ---- The browser, as far as the two layers use it.
// A canvas whose context takes every call and draws nothing.
const context = new Proxy({}, { get: () => () => {}, set: () => true });
globalThis.document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => context }),
};
// OpenFreeMap: a TileJSON, and a planet that is empty except for the vector
// tiles named in `withRoads`. Every request is written down.
const withRoads = new Set();
const asked = [];
globalThis.fetch = async (url) => {
  asked.push(String(url));
  if (!/\/\d+\/\d+\/\d+\.pbf/.test(url)) {
    return { ok: true, status: 200, json: async () => ({ tiles: ['https://tiles.test/{z}/{x}/{y}.pbf'] }) };
  }
  const key = /(\d+\/\d+\/\d+)\.pbf/.exec(url)[1];
  if (!withRoads.has(key)) return { ok: false, status: 204, arrayBuffer: async () => new ArrayBuffer(0) };
  const bytes = roadTile();
  return { ok: true, status: 200, arrayBuffer: async () => bytes.buffer };
};

const { createGroundPaint } = await import('../src/fly/groundpaintlayer.js');
const { createRoadDrape } = await import('../src/fly/roaddrape.js');

// ---- A globe's layers in the order main.js gives them: Sentinel-2, the two
// road layers, then a national photograph over France.
const rad = (deg) => (deg * Math.PI) / 180;
const layers = new ImageryLayerCollection();
layers.add(new ImageryLayer(new UrlTemplateImageryProvider({ url: 'https://base.test/{z}/{x}/{y}' })));
const drape = createRoadDrape({ imageryLayers: layers });
layers.add(drape.layer, 1);
layers.add(new ImageryLayer(new UrlTemplateImageryProvider({
  url: 'https://ortho.test/{z}/{x}/{y}',
  rectangle: new Rectangle(rad(-5.2), rad(41.3), rad(9.6), rad(51.1)),
})));
const paint = createGroundPaint({ imageryLayers: layers });

// Cesium keeps the reason of the last refusal and offers a retry; nothing
// here retries, and nothing may be written to the console per tile.
const logged = [];
const log = console.log;

/**
 * What Cesium ends up drawing for one imagery tile of a layer: the same
 * calls GlobeSurfaceTile makes each frame, minus the texture upload — a
 * received picture is called ready as it is.
 */
async function settle(layer, level, x, y) {
  layer._createTexture = (_context, imagery) => {
    imagery.textureWebMercator = {};
    imagery.state = ImageryState.READY;
  };
  const imagery = layer.getImageryFromCache(x, y, level);
  const tileImagery = new TileImagery(imagery, undefined, true);
  const tile = { rectangle: layer.imageryProvider.tilingScheme.tileXYToRectangle(x, y, level) };
  let done = false;
  for (let frame = 0; frame < 200 && !done; frame += 1) {
    done = tileImagery.processStateMachine(tile, { context: {} }, false);
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.ok(done, `tile ${level}/${x}/${y} never finished loading`);
  return tileImagery;
}
const at = (lat, lon, level) => tileAt(lat, lon, level);

// Chambéry is under IGN's photograph; Coimbatore has only Sentinel-2.
const CHAMBERY = [45.64, 5.88];
const COIMBATORE = [11.03, 77.04];
// Open country near Coimbatore: the planet stubbed above has no tile there.
const NOWHERE = [11.6, 77.9];
{
  const road = at(...COIMBATORE, VECTOR_ZOOM);
  withRoads.add(`${road.z}/${road.x}/${road.y}`);
  for (let z = ROADS_MIN; z <= SOURCE_MAX_ZOOM; z += 1) {
    const t = at(...COIMBATORE, z);
    withRoads.add(`${t.z}/${t.x}/${t.y}`);
  }
}

for (const [name, made, finest] of [
  ['street paint', paint, 16],
  ['road drape', drape, 15],
]) {
  const { layer } = made;
  const minimum = made === paint ? PAINT_MIN : ROADS_MIN;

  await check(`${name}: under a national photograph a tile holds no picture`, async () => {
    const before = asked.length;
    const t = at(...CHAMBERY, finest);
    const result = await settle(layer, t.z, t.x, t.y);
    assert.ok(!result.readyImagery, 'a picture is attached to the tile');
    assert.equal(asked.length, before, 'the network was asked under a photograph');
  });

  await check(`${name}: the same below the coarsest level painted`, async () => {
    const before = asked.length;
    const t = at(...COIMBATORE, minimum - 1);
    const result = await settle(layer, t.z, t.x, t.y);
    assert.ok(!result.readyImagery, 'a picture is attached to the tile');
    assert.equal(asked.length, before, 'the network was asked for a level that is never painted');
  });

  await check(`${name}: open country holds no picture either`, async () => {
    const t = at(...NOWHERE, finest);
    const result = await settle(layer, t.z, t.x, t.y);
    assert.ok(!result.readyImagery, 'a picture is attached to the tile');
  });

  await check(`${name}: every parent is asked once, the neighbour asks only itself`, async () => {
    const { provider, calls } = counted(layer);
    const t = at(48.0, 2.0, finest); // the Beauce, under the photograph
    await settle(layer, t.z, t.x, t.y);
    const first = calls.length;
    assert.ok(first <= finest + 1, `${first} requests for one tile of level ${finest}`);
    assert.equal(new Set(calls).size, first, 'a tile was asked twice');
    await settle(layer, t.z, t.x + (t.x % 2 ? -1 : 1), t.y);
    assert.equal(calls.length, first + 1, 'the neighbour asked its parents again');
    provider.requestImage = provider.original;
  });

  await check(`${name}: a tile with a road on it gets its picture`, async () => {
    const t = at(...COIMBATORE, minimum);
    const result = await settle(layer, t.z, t.x, t.y);
    assert.ok(result.readyImagery, 'no picture');
    assert.equal(result.readyImagery.level, minimum);
    assert.ok(result.readyImagery.image?.getContext, 'the picture is not a canvas');
  });
}

await check('street paint: an empty tile under a painted one is drawn from the painted one', async () => {
  // The road of the stub runs across the middle of its vector tile, so the
  // level-16 picture in the tile's north-west corner has nothing on it.
  const parent = at(...COIMBATORE, VECTOR_ZOOM);
  const result = await settle(paint.layer, 16, parent.x * 4, parent.y * 4);
  assert.ok(result.readyImagery, 'nothing is drawn where the parent has paint');
  assert.ok(result.readyImagery.level < 16, 'the empty tile got a picture of its own');
  assert.ok(result.textureTranslationAndScale, 'the parent picture has no place on the tile');
});

await check('street paint: made anew once when snow comes to lie, and once when it has gone', () => {
  const provider = paint.layer.imageryProvider;
  let times = 0;
  const before = provider._reload;
  provider._reload = () => { times += 1; };
  const after = (...covers) => { covers.forEach((c) => paint.snow(c)); return times; };
  assert.equal(after(0, 0.1, 0.4), 0);
  assert.equal(after(0.5, 0.8, 1, 0.45, 0.3, 0.6), 1);
  assert.equal(after(0.2, 0.3, 0.45, 0), 2);
  provider._reload = before;
});

await check('a refusal is not written to the console', async () => {
  console.log = (...args) => logged.push(args.join(' '));
  try {
    const t = at(44.5, 3.5, 15); // the Lozère, asked for the first time
    await settle(paint.layer, t.z, t.x, t.y);
    await settle(drape.layer, t.z, t.x, t.y);
  } finally {
    console.log = log;
  }
  assert.deepEqual(logged, []);
});

/** Writes down which tiles a layer's provider is asked for. */
function counted(layer) {
  const provider = layer.imageryProvider;
  const calls = [];
  const original = provider.requestImage;
  provider.original = original;
  provider.requestImage = (x, y, level, request) => {
    calls.push(`${level}/${x}/${y}`);
    return original.call(provider, x, y, level, request);
  };
  return { provider, calls };
}

console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
