#!/usr/bin/env node
// The skyline: which buildings stand out, without a browser.
//
//   node scripts/test-skyline.mjs           # seconds, no network
//   node scripts/test-skyline.mjs --live    # and read the real tiles round five cities
//
// What is checked offline, each against something it could get wrong:
//   - what is kept from a tile: only what is tall, the outline of a building
//     mapped in parts dropped and its parts kept with the height they start
//     at, the most volume above the carpet first, cut to the cap;
//   - the plan: nearest first, nothing beyond the reach, never more than
//     the bound, and each tile filed under the right cell of the building
//     stream (a wrong cell and a tower stands twice, or not at all);
//   - the loader: a tile inside a baked box is not fetched, the sea is
//     empty, a tile set that cannot be found is fatal and a tile that
//     cannot is not;
//   - skyline.js' bookkeeping, with a viewer that draws nothing: a tile's
//     towers are hidden in the same update as the building stream shows its
//     cell at full detail (or they stand twice), windows only after dark
//     and only above the carpet, and nothing left in the scene afterwards.
//
// `--live` is the measurement in docs/buildings.md: every tile of a desktop
// plan round five city centres, read once each, with bytes and counts.
import assert from 'node:assert/strict';
import { tileAt, tileBounds } from '../src/fly/vectortile.js';
import { distanceToBox, plan } from '../src/fly/buildingtiles.js';
import { findStreetTiles, tileUrl } from '../src/fly/streettiles.js';
import {
  CARPET_M, SKYLINE_ZOOM, TALL_M, cellOf, createSkylineLoader, skylinePlan, towers,
} from '../src/fly/skylinetiles.js';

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

// ---- A vector tile written by hand, in OpenMapTiles' building schema.
const varint = (n, out) => { while (n >= 128) { out.push((n % 128) | 128); n = Math.floor(n / 128); } out.push(n); };
const zig = (n) => (n < 0 ? -2 * n - 1 : 2 * n);
const field = (num, wire, out) => varint(num * 8 + wire, out);
const bytesOf = (num, payload, out) => { field(num, 2, out); varint(payload.length, out); out.push(...payload); };
const str = (s) => [...new TextEncoder().encode(s)];
function geometry(rings) {
  const out = [];
  let x = 0;
  let y = 0;
  for (const ring of rings) {
    varint((1 & 7) | (1 << 3), out);
    varint(zig(ring[0][0] - x), out); varint(zig(ring[0][1] - y), out);
    [x, y] = ring[0];
    varint((2 & 7) | ((ring.length - 1) << 3), out);
    for (const [px, py] of ring.slice(1)) { varint(zig(px - x), out); varint(zig(py - y), out); x = px; y = py; }
    varint(7 | (1 << 3), out);
  }
  return out;
}
/**
 * A tile from rows of `{ rings, ...props }`: numbers are written as integers
 * (which is how OpenMapTiles writes render_height) and `true` as a bool.
 */
function tileOf(rows) {
  const keys = [];
  const values = [];
  const index = (list, v) => { let i = list.indexOf(v); if (i < 0) { list.push(v); i = list.length - 1; } return i; };
  const layer = [];
  bytesOf(1, str('building'), layer);
  for (const { rings, ...props } of rows) {
    const tags = [];
    for (const [k, v] of Object.entries(props)) { varint(index(keys, k), tags); varint(index(values, v), tags); }
    const f = [];
    bytesOf(2, tags, f);
    field(3, 0, f); varint(3, f);
    bytesOf(4, geometry(rings), f);
    bytesOf(2, f, layer);
  }
  for (const k of keys) bytesOf(3, str(k), layer);
  for (const v of values) {
    const value = [];
    if (typeof v === 'boolean') { field(7, 0, value); varint(v ? 1 : 0, value); } else { field(4, 0, value); varint(v, value); }
    bytesOf(4, value, layer);
  }
  field(5, 0, layer); varint(4096, layer);
  field(15, 0, layer); varint(2, layer);
  const out = [];
  bytesOf(3, layer, out);
  return new Uint8Array(out);
}
// Outer rings clockwise on the screen. At zoom 14 on the equator a tile unit
// is 0.6 m, so a 100-unit square is 60 m a side.
const box = (u, v, side = 100) => [[u, v], [u + side, v], [u + side, v + side], [u, v + side]];
const { x: TX, y: TY } = tileAt(0.01, 0.01, SKYLINE_ZOOM);
const city = () => tileOf([
  { rings: [box(100, 100)], render_height: 9 }, // a house: the far ring has it
  { rings: [box(400, 100)], render_height: 19 }, // just under
  { rings: [box(700, 100)], render_height: 20 }, // just tall
  { rings: [box(1000, 100)], render_height: 150 }, // a tower
  { rings: [box(1300, 100, 300)], render_height: 24 }, // a big low block
  // A building mapped in parts: outline hidden, podium and a tower that starts on it.
  { rings: [box(2000, 100, 200)], render_height: 200, hide_3d: true },
  { rings: [box(2000, 100, 200)], render_height: 30 },
  { rings: [box(2050, 150, 100)], render_height: 200, render_min_height: 30 },
  { rings: [box(2600, 100, 10)], render_height: 90 }, // six metres square: a mast
  { rings: [box(4050, 2000)], render_height: 60 }, // 46 units inside the east edge
  { rings: [box(3000, 100), box(3000, 400)], render_height: 45 }, // two towers, one feature
  { rings: [box(3300, 100)] }, // no height at all
  { rings: [box(3300, 400)], render_height: 5000 }, // a typing error
]);

await check('towers: only what is tall, parts instead of outlines, the mast and the typing error left out', () => {
  const all = towers(city(), SKYLINE_ZOOM, TX, TY, { cap: 100 });
  const heights = all.map((b) => `${b.from}-${b.h}`).sort();
  assert.deepEqual(heights, ['0-150', '0-20', '0-24', '0-30', '0-45', '0-45', '0-60', '30-200'].sort());
  assert.ok(all.every((b) => b.h >= TALL_M));
  const part = all.find((b) => b.from === 30);
  assert.ok(Math.abs(part.area - 60 * 60) < 60, `the part is the 100-unit square: ${part.area}`);
});

await check('towers: sorted by the volume above the carpet, and cut to the cap', () => {
  const all = towers(city(), SKYLINE_ZOOM, TX, TY, { cap: 100 });
  const above = all.map((b) => (b.h - Math.max(b.from, CARPET_M)) * b.area);
  for (let i = 1; i < above.length; i += 1) assert.ok(above[i - 1] >= above[i], `${above}`);
  // The big 24 m block has nine times the footprint of the 150 m tower and
  // still comes after it; by plain volume it would come first.
  assert.ok(all.findIndex((b) => b.h === 150) < all.findIndex((b) => b.h === 24));
  assert.equal(all[all.length - 1].h, 20, 'the least of them last');
  const three = towers(city(), SKYLINE_ZOOM, TX, TY, { cap: 3 });
  assert.deepEqual(three.map((b) => b.h), all.slice(0, 3).map((b) => b.h));
});

await check('towers: in degrees inside the tile, cut on its edge, and a baked box keeps its own', () => {
  const [s, w, n, e] = tileBounds(SKYLINE_ZOOM, TX, TY);
  const all = towers(city(), SKYLINE_ZOOM, TX, TY, { cap: 100 });
  for (const b of all) {
    assert.ok(b.lat > s && b.lat < n && b.lon > w && b.lon < e, 'centroid inside its tile');
    for (const ring of b.rings) for (let i = 0; i < ring.length; i += 2) assert.ok(ring[i] <= e + 1e-12 && ring[i] >= w - 1e-12);
  }
  const edge = all.find((b) => b.h === 60);
  assert.ok(Math.abs(edge.area - 46 * 100 * 0.6 * 0.6) < 40, `only the 46 units inside: ${edge.area}`);
  assert.equal(towers(city(), SKYLINE_ZOOM, TX, TY, { skip: () => true }).length, 0);
  assert.equal(towers(new Uint8Array(0), SKYLINE_ZOOM, TX, TY).length, 0);
});

await check('plan: nearest first, nothing beyond the reach, never more than the bound', () => {
  for (const [lat, lon] of [[-23.561, -46.656], [0, 0], [64.13, -21.9], [35.69, 139.7], [-33.9, 179.99]]) {
    const tiles = skylinePlan(lat, lon, { reach: 8000, maxTiles: 36 });
    assert.ok(tiles.length > 8 && tiles.length <= 36, `${tiles.length} tiles at ${lat}`);
    assert.equal(tiles[0].distance, 0, 'the tile underneath first');
    assert.equal(new Set(tiles.map((t) => t.key)).size, tiles.length);
    for (let i = 1; i < tiles.length; i += 1) assert.ok(tiles[i - 1].distance <= tiles[i].distance);
    for (const t of tiles) {
      assert.ok(t.distance <= 8000);
      assert.ok(Math.abs(t.distance - distanceToBox(tileBounds(t.z, t.x, t.y), lat, lon)) < 1e-6);
    }
  }
  // Unbounded, every tile within reach is there: a ring of them all round.
  const all = skylinePlan(0, 0, { reach: 8000, maxTiles: 1e6 });
  const side = 40075016.686 / 2 ** SKYLINE_ZOOM;
  assert.ok(all.length >= Math.PI * 8000 ** 2 / side ** 2, `${all.length}`);
  assert.equal(skylinePlan(0, 0, { reach: 5000, maxTiles: 16 }).length, 16);
});

await check('plan: every tile is filed under the building stream\'s own cell', () => {
  const lat = -23.561;
  const lon = -46.656;
  const cells = new Map(plan(lat, lon, { near: 1500, far: 6500, maxCells: 1e6 }).map((c) => [c.key, c]));
  let inside = 0;
  for (const t of skylinePlan(lat, lon, { reach: 6000, maxTiles: 1e6 })) {
    const cell = cells.get(cellOf(t));
    assert.ok(cell, `${t.key} lies in a cell the stream plans: ${cellOf(t)}`);
    const [s, w, n, e] = tileBounds(t.z, t.x, t.y);
    const [cs, cw, cn, ce] = cell.bbox;
    assert.ok(s >= cs - 1e-9 && n <= cn + 1e-9 && w >= cw - 1e-9 && e <= ce + 1e-9, `${t.key} inside ${cell.key}`);
    inside += 1;
  }
  assert.ok(inside > 20);
  assert.equal(cellOf({ z: 14, x: 5, y: 7 }), '13/2/3');
});

await check('loader: a baked box is not fetched, the sea is empty, a lost tile set is fatal', async () => {
  const asked = [];
  const bytes = city();
  const answer = (status, body) => ({ ok: status >= 200 && status < 300, status, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) });
  const fetchImpl = async (url) => {
    asked.push(url);
    if (url.endsWith('/9/9/9.pbf')) return answer(404, new Uint8Array(0));
    if (url.endsWith('/8/8/8.pbf')) return answer(503, new Uint8Array(0));
    return answer(200, bytes);
  };
  const loader = createSkylineLoader({ fetchImpl, template: 'https://tiles.test/{z}/{x}/{y}.pbf' });
  const found = await loader.load({ z: SKYLINE_ZOOM, x: TX, y: TY, cap: 4 });
  assert.equal(found.towers.length, 4);
  assert.deepEqual(found.steeples, [], 'and no church in it');
  assert.deepEqual(asked, [`https://tiles.test/${SKYLINE_ZOOM}/${TX}/${TY}.pbf`]);
  // The whole tile inside a box: nothing is asked, unless for its church towers.
  const [s, w, n, e] = tileBounds(SKYLINE_ZOOM, TX, TY);
  assert.deepEqual(await loader.load({ z: SKYLINE_ZOOM, x: TX, y: TY, cap: 4, boxes: [[s - 1, w - 1, n + 1, e + 1]], spires: false }), { towers: [], steeples: [] });
  assert.equal(asked.length, 1);
  assert.deepEqual(await loader.load({ z: SKYLINE_ZOOM, x: TX, y: TY, cap: 4, boxes: [[s - 1, w - 1, n + 1, e + 1]] }), { towers: [], steeples: [] });
  assert.equal(asked.length, 2);
  // Half of it inside a box: fetched, and only the buildings outside kept.
  const { towers: half } = await loader.load({ z: SKYLINE_ZOOM, x: TX, y: TY, cap: 100, boxes: [[s - 1, w - 1, n + 1, (w + e) / 2]] });
  assert.ok(half.length > 0 && half.every((b) => b.lon >= (w + e) / 2), `${half.length}`);
  assert.deepEqual(await loader.load({ z: 9, x: 9, y: 9 }), { towers: [], steeples: [] });
  await assert.rejects(loader.load({ z: 8, x: 8, y: 8 }), (error) => !error.fatal && /503/.test(error.message));
  const lost = createSkylineLoader({ fetchImpl: async () => answer(500, new Uint8Array(0)) });
  await assert.rejects(lost.load({ z: SKYLINE_ZOOM, x: TX, y: TY }), (error) => error.fatal === true);
});

// ---- The drawing side's bookkeeping, with a viewer that draws nothing.
await check('skyline: towers hide where the building stream has full detail, and nothing is left behind', async () => {
  const { Cartographic, EllipsoidTerrainProvider } = await import('cesium');
  const { createSkyline } = await import('../src/fly/skyline.js');
  const standing = new Set();
  const viewer = {
    scene: { primitives: { add: (p) => { standing.add(p); return p; }, remove: (p) => standing.delete(p) } },
    terrainProvider: new EllipsoidTerrainProvider(),
  };
  const [lat, lon] = [-23.561, -46.656];
  let asked = 0;
  const loader = {
    // One 120 m tower in the middle of every tile, and a part on top of it.
    async load({ z, x, y }) {
      asked += 1;
      const [s, w, n, e] = tileBounds(z, x, y);
      const la = (s + n) / 2;
      const lo = (w + e) / 2;
      const d = 0.0003;
      const square = (k) => [lo - d * k, la - d * k, lo + d * k, la - d * k, lo + d * k, la + d * k, lo - d * k, la + d * k];
      return { steeples: [], towers: [
        { lat: la, lon: lo, h: 120, from: 0, area: 4000, rings: [square(1)] },
        { lat: la, lon: lo, h: 150, from: 120, area: 1000, rings: [square(0.5)] },
      ] };
    },
  };
  const near = new Set();
  const skyline = createSkyline(viewer, { loader, near: (cell) => near.has(cell) });
  const fly = async (night, agl, until) => {
    for (let i = 0; i < 100; i += 1) {
      skyline.update(lat, lon, night, agl);
      // Without a GPU a primitive never becomes ready; say that it has.
      for (const p of standing) if (!('pixelSize' in p) && !p.ready) Object.defineProperty(p, 'ready', { value: true });
      if (until(skyline.state())) return skyline.state();
      await new Promise((r) => setTimeout(r, 105));
    }
    throw new Error(`never got there: ${JSON.stringify(skyline.state())}`);
  };
  const up = await fly(0, 300, (s) => s.shownTiles === 36);
  assert.equal(asked, 36, 'each tile asked once');
  assert.equal(up.towers, 72);
  assert.equal(up.tallest, 150);
  assert.equal(up.windows, 0, 'no window points by day');
  assert.equal(standing.size, 36, 'one primitive a tile');

  // The stream brings the cell underneath to full detail: its four tiles
  // of towers are hidden in that same update, and come back with it.
  const under = skylinePlan(lat, lon)[0];
  near.add(cellOf(under));
  skyline.update(lat, lon, 0, 300);
  assert.equal(skyline.state().shownTiles, 32);
  assert.equal(skyline.state().hidden, 8);
  near.clear();
  skyline.update(lat, lon, 0, 300);
  assert.equal(skyline.state().shownTiles, 36);

  // After dark the towers have windows, none of them down in the carpet.
  const lit = await fly(1, 300, (s) => s.windows > 0 && s.windows === [...standing].filter((p) => p.length).reduce((n, p) => n + p.length, 0) && [...standing].filter((p) => p.length).length === 36);
  assert.ok(lit.windows >= 36 * 20, `${lit.windows} windows`);
  for (const points of [...standing].filter((p) => p.length)) {
    for (let k = 0; k < points.length; k += 1) {
      const { height } = Cartographic.fromCartesian(points.get(k).position);
      assert.ok(height >= CARPET_M && height < 150, `a window at ${height.toFixed(1)} m`);
    }
  }
  near.add(cellOf(under));
  skyline.update(lat, lon, 1, 300);
  await new Promise((r) => setTimeout(r, 110));
  skyline.update(lat, lon, 1, 300);
  assert.ok(skyline.state().windows < lit.windows, 'windows go with their towers');

  // Above the ceiling everything is let go; and off is off.
  await fly(1, 6000, (s) => s.tiles === 0);
  assert.equal(standing.size, 0, 'nothing left in the scene');
  await fly(0, 300, (s) => s.shownTiles === 32);
  skyline.toggle(false);
  assert.equal(standing.size, 0);
  assert.equal(skyline.state().tiles, 0);
  skyline.destroy();
});

if (process.argv.includes('--live')) {
  // Every tile of a desktop plan round five centres: what it costs and holds.
  const places = {
    'São Paulo': [-23.561, -46.656], 'Hong Kong': [22.28, 114.158], Dubai: [25.197, 55.274],
    Nairobi: [-1.286, 36.822], 'Gap (Hautes-Alpes)': [44.56, 6.08],
  };
  const template = await findStreetTiles();
  console.log('\nlive: a desktop plan (8 km, 36 tiles, 300 a tile) round each centre');
  for (const [name, [lat, lon]] of Object.entries(places)) {
    let wire = 0;
    let tall = 0;
    let kept = 0;
    let top = 0;
    let slowest = 0;
    const tiles = skylinePlan(lat, lon, { reach: 8000, maxTiles: 36 });
    for (const t of tiles) {
      const res = await fetch(tileUrl(template, t.z, t.x, t.y));
      if (!res.ok) continue;
      wire += Number(res.headers.get('content-length') ?? 0);
      const bytes = new Uint8Array(await res.arrayBuffer());
      const t0 = performance.now();
      const all = towers(bytes, t.z, t.x, t.y, { cap: 1e9 });
      slowest = Math.max(slowest, performance.now() - t0);
      tall += all.length;
      kept += Math.min(all.length, 300);
      for (const b of all) top = Math.max(top, b.h);
    }
    console.log(`  ${name.padEnd(20)} ${tiles.length} tiles, ${(wire / 1e6).toFixed(2)} MB on the wire, ${tall} of ${TALL_M} m and more, ${kept} drawn, tallest ${top} m, slowest decode ${slowest.toFixed(0)} ms`);
  }
}

if (failures) {
  console.log(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall passed');
