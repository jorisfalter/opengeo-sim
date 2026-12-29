// Trees anywhere, checked without a browser.
//
//   node scripts/test-trees.mjs           offline, seconds
//   node scripts/test-trees.mjs --live    and OpenFreeMap's real tiles
//
// What a picture cannot prove about the streamed trees:
//
// - treetiles.js: a tree stands in a wood and not in a field or a clearing,
//   thinly in a park, inside the tile square, never on or off the end of a
//   runway, never in a baked box, and is the same tree on every visit;
// - treestream.js: only the squares round the aeroplane are planted, never
//   more than the budget, nothing high up, what falls behind is let go, a
//   dead service is left alone, and destroy leaves nothing standing;
// - trees.js: the baked woods still plant through the same door;
// - canopy.js: where the canopy was measured a tree stands whatever the map
//   says, as tall as measured, and still not in water, a building, a road,
//   a runway or a baked box; a low or unshaded reading is no tree; without
//   the picture the mapped woods are planted exactly as before.
import assert from 'node:assert/strict';
import {
  CHUNKS, CLEAR_END_M, PARK_SHARE, TREE_SPACING_M, clearways, coldAt, createTreeLoader, inClearway, unpack, woodSpots,
} from '../src/fly/treetiles.js';
import { tileAt, tileBounds } from '../src/fly/vectortile.js';
import { CANOPY_MIN_M, CANOPY_ZOOM, canopyHeight, canopyReader, canopyUrl, heightAt } from '../src/fly/canopy.js';

let bad = 0;
const check = async (what, fn) => {
  try {
    await fn();
    console.log(`ok    ${what}`);
  } catch (error) {
    bad += 1;
    console.log(`FAIL  ${what}\n      ${error.message}`);
  }
};

// ---- A tiny vector-tile writer, enough for a test tile.
const varint = (n, out) => {
  let v = n;
  while (v >= 0x80) { out.push((v % 128) | 0x80); v = Math.floor(v / 128); }
  out.push(v);
};
const zz = (n) => (n < 0 ? -2 * n - 1 : 2 * n);
const field = (num, wire, out) => varint(num * 8 + wire, out);
const bytesOf = (num, payload, out) => { field(num, 2, out); varint(payload.length, out); out.push(...payload); };
const text = (s) => [...new TextEncoder().encode(s)];
/** Geometry commands for lines (type 2) or rings (type 3). */
function geometry(parts, closed) {
  const out = [];
  let x = 0;
  let y = 0;
  for (const part of parts) {
    varint((1 & 7) | (1 << 3), out);
    varint(zz(part[0][0] - x), out); varint(zz(part[0][1] - y), out);
    [x, y] = part[0];
    const rest = part.slice(1);
    varint((2 & 7) | (rest.length << 3), out);
    for (const [px, py] of rest) {
      varint(zz(px - x), out); varint(zz(py - y), out);
      x = px; y = py;
    }
    if (closed) varint(7 | (1 << 3), out);
  }
  return out;
}
/** layers: { name: [{type: 2|3, props: {k: string}, parts: [[[x, y], ...]]}] } */
function tile(layers, extent = 4096) {
  const out = [];
  for (const [name, features] of Object.entries(layers)) {
    const keys = [];
    const values = [];
    const index = (list, v) => { let i = list.indexOf(v); if (i < 0) { i = list.length; list.push(v); } return i; };
    const layer = [];
    bytesOf(1, text(name), layer);
    for (const f of features) {
      const feature = [];
      const tags = [];
      for (const [k, v] of Object.entries(f.props)) { varint(index(keys, k), tags); varint(index(values, v), tags); }
      bytesOf(2, tags, feature);
      field(3, 0, feature); varint(f.type, feature);
      bytesOf(4, geometry(f.parts, f.type === 3), feature);
      bytesOf(2, feature, layer);
    }
    for (const k of keys) bytesOf(3, text(k), layer);
    for (const v of values) { const value = []; bytesOf(1, text(v), value); bytesOf(4, value, layer); }
    field(5, 0, layer); varint(extent, layer);
    field(15, 0, layer); varint(2, layer);
    bytesOf(3, layer, out);
  }
  return new Uint8Array(out);
}

// A zoom-13 tile at 45° N: about 3.46 km across.
const Z = 13;
const { x: TX, y: TY } = tileAt(45, 6, Z);
const [S, W, N, E] = tileBounds(Z, TX, TY);
const tileM = (40075016.686 * Math.cos((((S + N) / 2) * Math.PI) / 180)) / 2 ** Z;
// Rings are written clockwise on screen (MVT's y runs down), which is what
// an outer ring is; the other way round is a hole.
const square = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const hole = (x0, y0, x1, y1) => [[x0, y0], [x0, y1], [x1, y1], [x1, y0]];
// A wood over the western half, running past the tile edge as a buffered
// tile does, with a clearing in it; a park in the north-east; fields in
// the south-east.
const CLEARING = [600, 600, 1400, 1400];
const bytes = tile({
  landcover: [
    { type: 3, props: { class: 'wood', subclass: 'forest' }, parts: [square(-64, -64, 2048, 4160), hole(...CLEARING)] },
    { type: 3, props: { class: 'grass', subclass: 'park' }, parts: [square(2048, 0, 4096, 2048)] },
    { type: 3, props: { class: 'farmland', subclass: 'farmland' }, parts: [square(2048, 2048, 4096, 4096)] },
    { type: 3, props: { class: 'grass', subclass: 'meadow' }, parts: [square(2048, 2048, 4096, 4096)] },
  ],
});
const unitOf = (lat, lon) => {
  const u = ((lon - W) / (E - W)) * 4096;
  const m = (deg) => Math.log(Math.tan(Math.PI / 4 + (deg * Math.PI) / 360));
  const v = ((m(N) - m(lat)) / (m(N) - m(S))) * 4096;
  return [u, v];
};
const all = (r) => r.chunks.flatMap((c) => Array.from(c.looks, (look, k) => ({ lat: c.spots[k * 2], lon: c.spots[k * 2 + 1], look, chunk: c })));

await check('tiles: a wood is planted at the spacing of the baked woods, a field is not', () => {
  const r = woodSpots(bytes, Z, TX, TY);
  const trees = all(r);
  assert.equal(trees.length, r.count);
  const perSide = Math.round(tileM / TREE_SPACING_M);
  const inWood = trees.filter((t) => unitOf(t.lat, t.lon)[0] < 2048);
  // Half the lattice, less the clearing (800 of 4096 units square).
  const expected = (perSide * perSide) / 2 - (perSide * (800 / 4096)) ** 2;
  assert.ok(Math.abs(inWood.length - expected) < expected * 0.03, `${inWood.length} trees for ${expected.toFixed(0)}`);
  for (const t of trees) {
    const [u, v] = unitOf(t.lat, t.lon);
    assert.ok(u >= 0 && u <= 4096 && v >= 0 && v <= 4096, 'a tree outside the tile square');
    assert.ok(!(u > 2048 && v > 2048), 'a tree in a field');
    assert.ok(!(u > CLEARING[0] && u < CLEARING[2] && v > CLEARING[1] && v < CLEARING[3]), 'a tree in the clearing');
  }
});

await check('tiles: a park has trees in it, three in ten of a wood', () => {
  const trees = all(woodSpots(bytes, Z, TX, TY));
  const perSide = Math.round(tileM / TREE_SPACING_M);
  const inPark = trees.filter((t) => { const [u, v] = unitOf(t.lat, t.lon); return u > 2048 && v < 2048; }).length;
  const full = (perSide * perSide) / 4;
  assert.ok(Math.abs(inPark / full - PARK_SHARE) < 0.04, `${(inPark / full).toFixed(3)} of a wood`);
});

await check('tiles: the same trees twice, each in the square it is filed under', () => {
  const a = woodSpots(bytes, Z, TX, TY);
  const b = woodSpots(bytes, Z, TX, TY);
  assert.deepEqual(a.chunks.map((c) => [...c.spots]), b.chunks.map((c) => [...c.spots]));
  assert.deepEqual(a.chunks.map((c) => [...c.looks]), b.chunks.map((c) => [...c.looks]));
  const seen = new Set();
  for (const c of a.chunks) {
    assert.ok(!seen.has(`${c.i}/${c.j}`) && c.i >= 0 && c.i < CHUNKS && c.j >= 0 && c.j < CHUNKS);
    seen.add(`${c.i}/${c.j}`);
    const [cu, cv] = unitOf(c.lat, c.lon);
    assert.ok(Math.abs(cu - (c.i + 0.5) * (4096 / CHUNKS)) < 1 && Math.abs(cv - (c.j + 0.5) * (4096 / CHUNKS)) < 1, 'the middle of the square');
    for (let k = 0; k < c.looks.length; k += 1) {
      const [u, v] = unitOf(c.spots[k * 2], c.spots[k * 2 + 1]);
      assert.equal(Math.min(CHUNKS - 1, Math.floor((u / 4096) * CHUNKS)), c.i);
      assert.equal(Math.min(CHUNKS - 1, Math.floor((v / 4096) * CHUNKS)), c.j);
    }
  }
});

await check('tiles: not an orchard, and never two trees on one spot', () => {
  const trees = all(woodSpots(bytes, Z, TX, TY));
  const k = Math.cos((45 * Math.PI) / 180);
  let nearest = Infinity;
  const sample = trees.slice(0, 400);
  for (let i = 0; i < sample.length; i += 1) {
    for (let j = i + 1; j < sample.length; j += 1) {
      const d = Math.hypot((sample[i].lat - sample[j].lat) * 111320, (sample[i].lon - sample[j].lon) * 111320 * k);
      nearest = Math.min(nearest, d);
    }
  }
  assert.ok(nearest > 1, `two trees ${nearest.toFixed(2)} m apart`);
  // Jittered: the trees of one lattice row are not on one line.
  const lats = new Set(sample.map((t) => t.lat.toFixed(6)));
  assert.ok(lats.size > sample.length * 0.9, 'trees in rows');
});

await check('tiles: what a tree looks like survives the byte', () => {
  const trees = all(woodSpots(bytes, Z, TX, TY));
  const kinds = { spruce: 0, broad: 0 };
  const which = new Set();
  for (const t of trees) {
    const look = unpack(t.look);
    kinds[look.kind] += 1;
    which.add(look.which);
    if (look.kind === 'spruce') assert.ok(look.tall >= 15 && look.tall <= 28);
    else assert.ok(look.tall >= 10 && look.tall <= 19);
  }
  // 45° N, 6° E is the Alps: six in ten spruce there, none on the equator.
  assert.ok(Math.abs(kinds.spruce / trees.length - coldAt(45, 6)) < 0.04, `${kinds.spruce} spruce of ${trees.length}`);
  assert.equal(which.size, 4);
  assert.equal(coldAt(-3, -60), 0);
  assert.equal(coldAt(65, 25), 1);
});

await check('tiles: nothing on a runway, beside it or off its ends; grass strips count', () => {
  // A grass strip north–south through the wood, 800 m long.
  const lon = W + (E - W) * 0.25;
  const lat1 = S + (N - S) * 0.3;
  const lat2 = lat1 + 800 / 111320;
  const airports = [{ runways: [{ leLat: lat1, leLon: lon, heLat: lat2, heLon: lon, widthFt: 60, surface: 'soft' }] }];
  const strips = clearways(airports, [S, W, N, E]);
  assert.equal(strips.length, 1);
  const without = woodSpots(bytes, Z, TX, TY).count;
  const trees = all(woodSpots(bytes, Z, TX, TY, { strips }));
  assert.ok(trees.length < without - 20, `${without} → ${trees.length}`);
  const k = Math.cos((lat1 * Math.PI) / 180);
  for (const t of trees) {
    const across = Math.abs(t.lon - lon) * 111320 * k;
    const along = (t.lat - lat1) * 111320;
    assert.ok(!(across < 59 && along > -(CLEAR_END_M - 1) && along < 800 + CLEAR_END_M - 1), `a tree ${across.toFixed(0)} m from the centreline`);
  }
  assert.ok(inClearway(lat1 - 250 / 111320, lon, strips) && !inClearway(lat1 - 350 / 111320, lon, strips));
  // A runway far away keeps nothing clear here; one without ends is ignored.
  assert.equal(clearways([{ runways: [{ leLat: 10, leLon: 10, heLat: 10.01, heLon: 10 }, { leLat: null }] }], [S, W, N, E]).length, 0);
});

await check('tiles: no tree in the water, in a building or on a road; a forest track is under the canopy', () => {
  const unitM = tileM / 4096;
  const pond = [200, 2000, 900, 2700];
  const hall = [1500, 2000, 1700, 2200];
  const pitch = [2000, 1000, 2400, 1250];
  const withAll = tile({
    landcover: [{ type: 3, props: { class: 'wood', subclass: 'forest' }, parts: [square(0, 0, 4096, 4096)] }],
    water: [{ type: 3, props: { class: 'lake' }, parts: [square(...pond)] }],
    building: [{ type: 3, props: {}, parts: [square(...hall)] }],
    landuse: [
      { type: 3, props: { class: 'pitch' }, parts: [square(...pitch)] },
      { type: 3, props: { class: 'residential' }, parts: [square(0, 0, 4096, 1500)] },
    ],
    transportation: [
      { type: 2, props: { class: 'motorway' }, parts: [[[-100, 3000], [4200, 3000]]] },
      { type: 2, props: { class: 'minor' }, parts: [[[3000, -100], [3000, 4200]]] },
      { type: 2, props: { class: 'minor', brunnel: 'tunnel' }, parts: [[[3500, -100], [3500, 4200]]] },
      { type: 2, props: { class: 'track' }, parts: [[[-100, 500], [4200, 500]]] },
    ],
  });
  const bare = woodSpots(tile({ landcover: [{ type: 3, props: { class: 'wood' }, parts: [square(0, 0, 4096, 4096)] }] }), Z, TX, TY).count;
  const trees = all(woodSpots(withAll, Z, TX, TY));
  assert.ok(trees.length < bare && trees.length > bare * 0.9, `${bare} → ${trees.length}`);
  let onTrack = 0;
  let overTunnel = 0;
  for (const t of trees) {
    const [u, v] = unitOf(t.lat, t.lon);
    assert.ok(!(u > pond[0] && u < pond[2] && v > pond[1] && v < pond[3]), 'a tree in the pond');
    assert.ok(!(u > pitch[0] && u < pitch[2] && v > pitch[1] && v < pitch[3]), 'a tree on the pitch');
    assert.ok(!(u > hall[0] && u < hall[2] && v > hall[1] && v < hall[3]), 'a tree in the hall');
    assert.ok(Math.abs(v - 3000) * unitM > 19.5, `a tree ${(Math.abs(v - 3000) * unitM).toFixed(1)} m from the motorway centreline`);
    assert.ok(Math.abs(u - 3000) * unitM > 9.5, 'a tree on the street');
    if (Math.abs(v - 500) * unitM < 6) onTrack += 1;
    if (Math.abs(u - 3500) * unitM < 6) overTunnel += 1;
  }
  assert.ok(onTrack > 5 && overTunnel > 5, `${onTrack} over the track, ${overTunnel} over the tunnel`);
  // A tile with no wood in it is answered without its buildings.
  assert.equal(woodSpots(tile({ building: [{ type: 3, props: {}, parts: [square(...hall)] }] }), Z, TX, TY).count, 0);
});

await check('tiles: a baked box keeps its own wood', () => {
  const box = [S, W, S + (N - S) / 2, E];
  const trees = all(woodSpots(bytes, Z, TX, TY, { skip: (lat) => lat <= box[2] }));
  assert.ok(trees.length > 100);
  for (const t of trees) assert.ok(t.lat > box[2]);
});

await check('loader: the street lamps\' tile set, read once; the sea is empty; a dead service is fatal', async () => {
  const fetched = [];
  const fetchImpl = async (url) => {
    fetched.push(url);
    if (url.endsWith('/planet')) return { ok: true, status: 200, json: async () => ({ tiles: ['https://t.example/{z}/{x}/{y}.pbf'] }) };
    if (url.endsWith(`/${TX}/${TY}.pbf`)) return { ok: true, status: 200, arrayBuffer: async () => bytes.buffer };
    return { ok: false, status: 404 };
  };
  const good = createTreeLoader({ fetchImpl });
  const land = await good.load({ z: Z, x: TX, y: TY });
  assert.equal(land.count, woodSpots(bytes, Z, TX, TY).count);
  const boxed = await good.load({ z: Z, x: TX, y: TY, boxes: [[S, W, N, E]] });
  assert.equal(boxed.count, 0);
  assert.equal((await good.load({ z: Z, x: TX + 1, y: TY })).count, 0);
  assert.equal(fetched.filter((u) => u.endsWith('/planet')).length, 1);
  const dead = createTreeLoader({ fetchImpl: async () => ({ ok: false, status: 503 }) });
  await assert.rejects(dead.load({ z: Z, x: TX, y: TY }), (error) => error.fatal === true);
});

// ---- The measured canopy.
// The tiles' shades: 8.33 of red a metre, (0, 102, 0) at thirty and above.
const shade = (metres) => [Math.round(255 - metres / 0.12), Math.round(255 - (metres / 30) * 153), Math.round(255 - metres / 0.12), 255];
/** A canopy picture of the zoom-12 tile over the test tile; `paint(u, v)` of that picture gives metres or 0. */
function picture(paint, size = 256) {
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      const metres = paint((px + 0.5) / size, (py + 0.5) / size);
      if (metres === 'black') pixels.set([0, 0, 0, 255], (py * size + px) * 4);
      else if (metres) pixels.set(shade(metres), (py * size + px) * 4);
    }
  }
  return { pixels, size, z: CANOPY_ZOOM, x: TX >> 1, y: TY >> 1 };
}
// Where the test tile lies in its zoom-12 picture, and a place of the test
// tile (one tile = 1) for a place of the picture.
const QX = (TX & 1) / 2;
const QY = (TY & 1) / 2;
const inTile = (paint) => (pu, pv) => {
  const u = (pu - QX) * 2;
  const v = (pv - QY) * 2;
  return u >= 0 && u < 1 && v >= 0 && v < 1 ? paint(u, v) : 0;
};
// Canopy over the fields in the south-east of the test tile, and nowhere else.
const overFields = picture(inTile((u, v) => (u > 0.5 && v > 0.5 ? 20 : 0)));
const inFields = (t) => { const [u, v] = unitOf(t.lat, t.lon); return u > 2048 && v > 2048; };

await check('canopy: the shade is the height; a low, clear or unshaded pixel is no tree', () => {
  assert.equal(canopyHeight(0, 0, 0, 0), 0);
  assert.equal(canopyHeight(0, 0, 0, 255), 0, 'an opaque black pixel has no height');
  assert.equal(canopyHeight(213, 230, 213, 255), 0, 'five metres is scrub on a slope as often as a tree');
  assert.equal(canopyHeight(205, 225, 205, 255), 0);
  assert.ok(Math.abs(canopyHeight(197, 220, 197, 255) - CANOPY_MIN_M) < 0.1);
  assert.ok(Math.abs(canopyHeight(88, 155, 88, 255) - 20) < 0.1);
  assert.equal(canopyHeight(0, 102, 0, 255), 30);
  assert.ok(canopyUrl(12, 3, 4).endsWith(`/tch_${CANOPY_MIN_M}/12/3/4.png`));
  const [s, w, n, e] = tileBounds(Z, TX, TY);
  assert.ok(Math.abs(heightAt(overFields, s + (n - s) * 0.25, w + (e - w) * 0.75) - 20) < 0.1);
  assert.equal(heightAt(overFields, s + (n - s) * 0.75, w + (e - w) * 0.75), 0);
  assert.equal(heightAt(overFields, s - 1, w), 0, 'off the picture');
});

await check('canopy: trees stand in a field where they were measured, and the mapped wood is as it was', () => {
  const mapped = all(woodSpots(bytes, Z, TX, TY));
  const both = all(woodSpots(bytes, Z, TX, TY, { canopy: overFields }));
  const perSide = Math.round(tileM / TREE_SPACING_M);
  const added = both.filter(inFields);
  assert.equal(mapped.filter(inFields).length, 0);
  // The whole quarter, less the pixel's width of doubt along its two inner edges.
  assert.ok(Math.abs(added.length - (perSide * perSide) / 4) < (perSide * perSide) / 4 * 0.04, `${added.length} trees in the fields`);
  assert.equal(both.length - added.length, mapped.length);
  const spots = new Set(both.map((t) => `${t.lat},${t.lon}`));
  for (const t of mapped) assert.ok(spots.has(`${t.lat},${t.lon}`), 'a mapped tree moved or went');
  // The picture is of the tile above: nothing of its other three quarters leaks in.
  const elsewhere = picture((pu, pv) => (pu >= QX && pu < QX + 0.5 && pv >= QY && pv < QY + 0.5 ? 0 : 25));
  assert.equal(woodSpots(bytes, Z, TX, TY, { canopy: elsewhere }).count, mapped.length);
});

await check('canopy: a tile the map has nothing in gets its trees; a clear picture, a deeper one or none gets none', () => {
  const nothing = tile({ building: [{ type: 3, props: {}, parts: [square(100, 100, 200, 200)] }] });
  const perSide = Math.round(tileM / TREE_SPACING_M);
  const forest = woodSpots(nothing, Z, TX, TY, { canopy: picture(() => 30) }).count;
  assert.ok(forest > perSide * perSide * 0.99, `${forest} of ${perSide * perSide}`);
  assert.equal(woodSpots(nothing, Z, TX, TY, { canopy: picture(() => 0) }).count, 0);
  assert.equal(woodSpots(nothing, Z, TX, TY, { canopy: picture(() => 5.5) }).count, 0);
  assert.equal(woodSpots(nothing, Z, TX, TY, { canopy: picture(() => 'black') }).count, 0);
  assert.equal(woodSpots(nothing, Z, TX, TY, { canopy: null }).count, 0);
  assert.equal(woodSpots(nothing, Z, TX, TY, { canopy: { ...picture(() => 30), z: Z + 1 } }).count, 0);
  assert.equal(woodSpots(nothing, Z, TX, TY, { canopy: { pixels: null, size: 0, z: 12, x: 0, y: 0 } }).count, 0);
  // A picture of the tile itself is read as well as one of the tile above.
  const own = { pixels: Uint8Array.of(...shade(30)), size: 1, z: Z, x: TX, y: TY };
  assert.equal(woodSpots(nothing, Z, TX, TY, { canopy: own }).count, forest);
});

await check('canopy: a measured tree is no more allowed in water, a building, a road, a runway or a baked box', () => {
  const unitM = tileM / 4096;
  const pond = [200, 2000, 900, 2700];
  const hall = [1500, 2000, 1700, 2200];
  const pitch = [2000, 1000, 2400, 1250];
  const town = tile({
    water: [{ type: 3, props: { class: 'lake' }, parts: [square(...pond)] }],
    building: [{ type: 3, props: {}, parts: [square(...hall)] }],
    landuse: [
      { type: 3, props: { class: 'pitch' }, parts: [square(...pitch)] },
      { type: 3, props: { class: 'residential' }, parts: [square(0, 0, 4096, 1500)] },
    ],
    transportation: [{ type: 2, props: { class: 'motorway' }, parts: [[[-100, 3000], [4200, 3000]]] }],
  });
  const lon = W + (E - W) * 0.25;
  const lat1 = S + (N - S) * 0.3;
  const strips = clearways([{ runways: [{ leLat: lat1, leLon: lon, heLat: lat1 + 800 / 111320, heLon: lon, widthFt: 60, surface: 'soft' }] }], [S, W, N, E]);
  const everywhere = picture(() => 18);
  const open = woodSpots(tile({}), Z, TX, TY, { canopy: everywhere }).count;
  const trees = all(woodSpots(town, Z, TX, TY, { canopy: everywhere, strips, skip: (lat) => lat > S + (N - S) * 0.9 }));
  assert.ok(trees.length > open * 0.75 && trees.length < open * 0.92, `${open} → ${trees.length}`);
  const k = Math.cos((lat1 * Math.PI) / 180);
  for (const t of trees) {
    const [u, v] = unitOf(t.lat, t.lon);
    assert.ok(!(u > pond[0] && u < pond[2] && v > pond[1] && v < pond[3]), 'a tree in the pond');
    assert.ok(!(u > pitch[0] && u < pitch[2] && v > pitch[1] && v < pitch[3]), 'a tree on the pitch');
    assert.ok(!(u > hall[0] && u < hall[2] && v > hall[1] && v < hall[3]), 'a tree in the hall');
    assert.ok(Math.abs(v - 3000) * unitM > 19.5, 'a tree on the motorway');
    assert.ok(t.lat <= S + (N - S) * 0.9, 'a tree in the baked box');
    const across = Math.abs(t.lon - lon) * 111320 * k;
    const along = (t.lat - lat1) * 111320;
    assert.ok(!(across < 59 && along > -(CLEAR_END_M - 1) && along < 800 + CLEAR_END_M - 1), 'a tree on the runway');
  }
});

await check('canopy: no tree on an apron, a taxiway or a runway the index does not have; the rest of the field keeps its trees', () => {
  const unitM = tileM / 4096;
  const apron = [500, 500, 1100, 900];
  const field = tile({
    aeroway: [
      { type: 3, props: { class: 'aerodrome' }, parts: [square(0, 0, 4096, 4096)] },
      { type: 3, props: { class: 'apron' }, parts: [square(...apron)] },
      { type: 2, props: { class: 'taxiway' }, parts: [[[0, 1500], [4096, 1500]]] },
      { type: 2, props: { class: 'runway' }, parts: [[[0, 2500], [4096, 2500]]] },
    ],
  });
  const open = woodSpots(tile({}), Z, TX, TY, { canopy: picture(() => 18) }).count;
  const trees = all(woodSpots(field, Z, TX, TY, { canopy: picture(() => 18) }));
  assert.ok(trees.length > open * 0.85 && trees.length < open, `${open} → ${trees.length}`);
  for (const t of trees) {
    const [u, v] = unitOf(t.lat, t.lon);
    assert.ok(!(u > apron[0] && u < apron[2] && v > apron[1] && v < apron[3]), 'a tree on the apron');
    assert.ok(Math.abs(v - 1500) * unitM > 24.5, 'a tree on the taxiway');
    assert.ok(Math.abs(v - 2500) * unitM > 59.5, 'a tree on the runway');
  }
});

await check('canopy: a park whose trees were measured is as full as they are; tall canopy is tall trees', () => {
  const park = (t) => { const [u, v] = unitOf(t.lat, t.lon); return u > 2048 && v < 2048; };
  const perSide = Math.round(tileM / TREE_SPACING_M);
  const thin = all(woodSpots(bytes, Z, TX, TY)).filter(park).length;
  const full = all(woodSpots(bytes, Z, TX, TY, { canopy: picture(inTile((u, v) => (u > 0.5 && v < 0.5 ? 15 : 0))) })).filter(park).length;
  assert.ok(thin < full * 0.4 && full > (perSide * perSide) / 4 * 0.96, `${thin} → ${full}`);
  const mean = (metres) => {
    const trees = all(woodSpots(tile({}), Z, TX, TY, { canopy: picture(() => metres) })).map((t) => unpack(t.look)).filter((t) => t.kind === 'broad');
    return trees.reduce((sum, t) => sum + t.tall, 0) / trees.length;
  };
  const low = mean(8);
  const high = mean(30);
  assert.ok(low < 11.5 && high > 17.5, `8 m canopy drawn ${low.toFixed(1)} m, 30 m drawn ${high.toFixed(1)} m`);
});

await check('canopy: the loader reads it beside the map tile, does without it, and can be told not to', async () => {
  const fetchImpl = async (url) => {
    if (url.endsWith('/planet')) return { ok: true, status: 200, json: async () => ({ tiles: ['https://t.example/{z}/{x}/{y}.pbf'] }) };
    return { ok: true, status: 200, arrayBuffer: async () => bytes.buffer };
  };
  const mapped = woodSpots(bytes, Z, TX, TY).count;
  const asked = [];
  const withCanopy = createTreeLoader({ fetchImpl, canopy: async (z, x, y) => { asked.push(`${z}/${x}/${y}`); return overFields; } });
  const both = await withCanopy.load({ z: Z, x: TX, y: TY });
  assert.deepEqual(asked, [`${Z}/${TX}/${TY}`]);
  assert.equal(both.count, woodSpots(bytes, Z, TX, TY, { canopy: overFields }).count);
  assert.ok(both.count > mapped + 500);
  assert.equal((await withCanopy.load({ z: Z, x: TX, y: TY, canopy: false })).count, mapped);
  assert.equal(asked.length, 1, 'asked for the picture after being told not to');
  for (const broken of [async () => null, async () => { throw new Error('no picture'); }, () => { throw new Error('no reader'); }]) {
    const loader = createTreeLoader({ fetchImpl, canopy: (...a) => broken(...a) });
    const result = await loader.load({ z: Z, x: TX, y: TY }).catch((error) => error);
    assert.equal(result.count, mapped, `without the picture: ${result.message ?? result.count}`);
  }
  // In Node there is no canvas to read a picture with: the map alone.
  assert.equal(canopyReader(), null);
  assert.equal((await createTreeLoader({ fetchImpl }).load({ z: Z, x: TX, y: TY })).count, mapped);
});

await check('canopy: one picture serves the four tiles under it; a miss is asked again; only a few are kept', async () => {
  const reads = [];
  let down = false;
  const read = async (z, x, y) => { reads.push(`${z}/${x}/${y}`); return down ? null : { pixels: new Uint8ClampedArray(4), size: 1 }; };
  const reader = canopyReader({ read, keep: 2 });
  const x0 = TX & ~1;
  const y0 = TY & ~1;
  const four = await Promise.all([reader(Z, x0, y0), reader(Z, x0 + 1, y0), reader(Z, x0, y0 + 1), reader(Z, x0 + 1, y0 + 1)]);
  assert.deepEqual(reads, [`${CANOPY_ZOOM}/${x0 >> 1}/${y0 >> 1}`]);
  for (const p of four) assert.deepEqual([p.z, p.x, p.y], [CANOPY_ZOOM, x0 >> 1, y0 >> 1]);
  down = true;
  assert.equal(await reader(Z, x0 + 2, y0), null);
  await new Promise((done) => setTimeout(done, 0));
  down = false;
  assert.ok(await reader(Z, x0 + 2, y0), 'a miss was remembered');
  assert.equal(reads.length, 3);
  // Two kept: the first picture has been pushed out by the next two.
  await reader(Z, x0 + 4, y0);
  await reader(Z, x0, y0);
  assert.equal(reads.length, 5);
  await reader(Z, x0, y0);
  assert.equal(reads.length, 5);
  // A reader that throws is a miss, not an error.
  assert.equal(await canopyReader({ read: async () => { throw new Error('x'); } })(Z, 0, 0), null);
});

// ---- The stream, against a fake loader and a fake planter.
{
  const { createTreeStream } = await import('../src/fly/treestream.js');
  let clock = 0;
  performance.now = () => clock;
  const standing = new Set();
  const viewer = {
    isDestroyed: () => false,
    scene: { primitives: { add(p) { standing.add(p); return p; }, remove(p) { standing.delete(p); return true; } } },
  };
  // What trees.js' plantSpots does, without the drawing: `slow` leaves a
  // square unfinished until the test says so.
  let slow = false;
  const tallies = [];
  let fadeSeen = null;
  let lastColour = null;
  const plant = (v, spots, { fade, color }) => {
    fadeSeen = fade;
    lastColour = color;
    const billboards = { spots };
    v.scene.primitives.add(billboards);
    const tally = { finished: !slow, longest: 1, done: spots.length };
    tallies.push(tally);
    return { billboards, tally, total: spots.length, get planted() { return tally.finished ? spots.length : 0; } };
  };
  const asked = [];
  const sentBoxes = [];
  let failing = 0;
  let perSquare = 50;
  // Every cell is forest: `perSquare` trees in each of its 64 squares.
  const loader = {
    async load({ z, x, y, boxes, strips, canopy }) {
      asked.push(`${z}/${x}/${y}`);
      sentBoxes.push({ boxes, strips, canopy });
      if (failing > 0) {
        failing -= 1;
        const error = new Error('service down');
        error.fatal = true;
        throw error;
      }
      const [s, w, n, e] = tileBounds(z, x, y);
      const chunks = [];
      for (let j = 0; j < CHUNKS; j += 1) {
        for (let i = 0; i < CHUNKS; i += 1) {
          // Mercator within one tile is near enough linear for a fake.
          const lat = n - ((n - s) * (j + 0.5)) / CHUNKS;
          const lon = w + ((e - w) * (i + 0.5)) / CHUNKS;
          const spots = new Float64Array(perSquare * 2);
          for (let k = 0; k < perSquare; k += 1) { spots[k * 2] = lat; spots[k * 2 + 1] = lon; }
          chunks.push({ i, j, lat, lon, spots, looks: new Uint8Array(perSquare) });
        }
      }
      return { chunks, count: chunks.length * perSquare };
    },
  };
  const trees = createTreeStream(viewer, {
    loader, plant, owned: () => [[1, 2, 3, 4]], runways: () => [{ half: 60 }],
  });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const step = async (lat, lon, agl = 300, rounds = 3, night = 0) => {
    for (let i = 0; i < rounds; i += 1) {
      clock += 120;
      trees.update(lat, lon, agl, night);
      for (let k = 0; k < 4; k += 1) await settle();
    }
    return trees.state();
  };
  const metres = (lat, lon, c) => Math.hypot((lat - c.lat) * 111320, (lon - c.lon) * 111320 * Math.cos((lat * Math.PI) / 180));
  const planted = () => [...standing].map((p) => p.spots);

  let st = await step(45, 6, 300, 400);
  await check(`stream: the squares round the aeroplane are planted, and only those (${st.squares} squares, ${st.trees} trees, ${st.cells} cells)`, () => {
    assert.ok(st.cells >= 1 && st.cells <= 9, JSON.stringify(st));
    assert.equal(st.built, st.cells);
    assert.ok(st.trees > 1000 && st.trees <= st.budget, JSON.stringify(st));
    assert.equal(st.trees, st.wanted);
    assert.equal(standing.size, st.squares);
    assert.ok(st.mapped > st.trees, 'a whole tile was planted');
    for (const p of standing) {
      const [x, y, z] = [p.spots[0].position.x, p.spots[0].position.y, p.spots[0].position.z];
      const lat = Math.atan2(z, Math.hypot(x, y) * (1 - 0.00669437999014)) * (180 / Math.PI);
      const lon = Math.atan2(y, x) * (180 / Math.PI);
      assert.ok(metres(45, 6, { lat, lon }) < st.reach + 460, 'a square planted beyond reach');
    }
    assert.ok(fadeSeen.far === st.reach && fadeSeen.farValue === 0 && fadeSeen.near < st.reach, 'the trees fade out at the reach');
  });
  await check('stream: the baked boxes and the runways go with every request', () => {
    assert.ok(sentBoxes.length > 0);
    for (const s of sentBoxes) {
      assert.deepEqual(s.boxes, [[1, 2, 3, 4]]);
      assert.deepEqual(s.strips, [{ half: 60 }]);
      assert.equal(s.canopy, true, 'the measured canopy is asked for unless switched off');
    }
  });
  await check('stream: `canopy: false` is the mapped woods alone', async () => {
    const sent = [];
    const plain = createTreeStream(viewer, { loader: { async load(request) { sent.push(request.canopy); return { chunks: [], count: 0 }; } }, plant, canopy: false });
    await settle();
    clock += 120;
    plain.update(45, 6, 300);
    await settle();
    assert.ok(sent.length > 0 && sent.every((c) => c === false), JSON.stringify(sent));
    assert.equal(plain.state().canopy, false);
    plain.destroy();
  });

  // Across 30 km of forest and back: bounded all the way, and what is
  // behind is let go.
  let most = 0;
  let mostCells = 0;
  for (let i = 0; i <= 120; i += 1) {
    const t = i <= 60 ? i / 60 : (120 - i) / 60;
    const s = await step(45 + 0.27 * t, 6, 300, 6);
    most = Math.max(most, s.wanted);
    mostCells = Math.max(mostCells, s.cells);
    assert.equal(standing.size, s.squares);
  }
  await check(`stream: bounded on a flight across a forest (at most ${most} trees, ${mostCells} cells)`, () => {
    assert.ok(most <= st.budget && mostCells <= 9);
  });
  st = await step(45, 6, 300, 200);
  await check('stream: ... and back where it began the same wood stands', () => {
    assert.ok(st.trees > 1000, JSON.stringify(st));
  });

  // A forest denser than the budget: full, and still nearest first.
  trees.toggle(false);
  await check('stream: switched off, nothing stands', () => assert.equal(standing.size, 0));
  trees.toggle(true);
  perSquare = 400;
  st = await step(45, 6, 300, 600);
  await check(`stream: never more than the budget (${st.wanted} of ${st.budget})`, () => {
    assert.ok(st.wanted <= st.budget && st.wanted > st.budget - 2 * perSquare, JSON.stringify(st));
  });
  // Fly 1.5 km north: the squares ahead take the place of the ones behind.
  st = await step(45.0135, 6, 300, 600);
  await check('stream: when full, the trees move with the aeroplane', () => {
    assert.ok(st.wanted <= st.budget);
    const north = planted().map((spots) => {
      const { x, y, z } = spots[0].position;
      return (Math.atan2(z, Math.hypot(x, y) * (1 - 0.00669437999014)) * (180 / Math.PI) - 45.0135) * 111320;
    });
    // Left where it was planted, the disc would be 1,500 m behind.
    const mean = north.reduce((a, b) => a + b, 0) / north.length;
    assert.ok(Math.abs(mean) < 300, `the trees are centred ${mean.toFixed(0)} m north of the aeroplane`);
  });
  perSquare = 50;

  // One square at a time.
  trees.toggle(false);
  trees.toggle(true);
  slow = true;
  tallies.length = 0;
  st = await step(45, 6, 300, 60);
  await check('stream: a square is not begun before the last one is in the ground', () => {
    assert.equal(tallies.length, 1);
    tallies[0].finished = true;
  });
  st = await step(45, 6, 300, 3);
  await check('stream: ... and then the next one is', () => assert.equal(tallies.length, 2));
  slow = false;
  for (const t of tallies) t.finished = true;

  // Night: every tree standing is told, and so is every tree planted after.
  {
    const colours = [];
    const lit = (c) => colours.push(c.red);
    for (const p of standing) {
      p.length = 2;
      p.get = () => ({ set color(c) { lit(c); } });
    }
    const squares = standing.size;
    await step(45, 6, 300, 2, 1);
    await check('stream: after dark the trees standing go as dark as the walls', () => {
      assert.equal(colours.length, squares * 2);
      assert.ok(colours.every((c) => Math.abs(c - 0.12) < 1e-9), String(colours[0]));
    });
    await step(45.02, 6, 300, 200, 1);
    await check('stream: ... and a tree planted at night is planted dark', () => {
      assert.ok(Math.abs(lastColour.red - 0.12) < 1e-9);
    });
    await step(45, 6, 300, 200, 0);
  }

  const n = asked.length;
  st = await step(45, 6, 3000, 5);
  await check('stream: above 2,500 m nothing stands and nothing is fetched', () => {
    assert.equal(st.cells, 0);
    assert.equal(standing.size, 0);
    assert.equal(st.wanted, 0);
    assert.equal(asked.length, n);
  });
  failing = 2;
  st = await step(-1.29, 36.82, 300, 6);
  const during = asked.length;
  for (let i = 0; i < 20; i += 1) await step(-1.29, 36.82, 300, 1);
  await check('stream: a dead service is not hammered', () => {
    assert.ok(trees.state().dead);
    assert.equal(asked.length, during);
  });
  clock += 121000;
  st = await step(-1.29, 36.82, 300, 300);
  await check('stream: ... and after two minutes the wood grows after all', () => assert.ok(st.trees > 0, JSON.stringify(st)));
  trees.destroy();
  await check('stream: destroy leaves nothing standing', () => assert.equal(standing.size, 0));
}

// ---- trees.js: the slices are still the baked woods' as well.
{
  const { inSlices } = await import('../src/fly/trees.js');
  await check('trees.js: plantSpots is exported next to plantTrees', async () => {
    const mod = await import('../src/fly/trees.js');
    assert.equal(typeof mod.plantSpots, 'function');
    assert.equal(typeof mod.plantTrees, 'function');
    const tally = inSlices([1, 2, 3], () => {}, { schedule: () => {}, now: () => 0 });
    assert.ok(tally.done >= 1);
  });
}

if (process.argv.includes('--live')) {
  const { findStreetTiles, tileUrl } = await import('../src/fly/streettiles.js');
  await check('live: the Tijuca forest above Rio has thousands of trees, Schiphol a handful', async () => {
    const template = await findStreetTiles();
    const count = async (lat, lon) => {
      const t = tileAt(lat, lon, Z);
      const res = await fetch(tileUrl(template, Z, t.x, t.y));
      assert.ok(res.ok, `HTTP ${res.status}`);
      return woodSpots(new Uint8Array(await res.arrayBuffer()), Z, t.x, t.y).count;
    };
    const rio = await count(-22.95, -43.22);
    const eham = await count(52.31, 4.76);
    console.log(`      Rio ${rio} trees, Schiphol ${eham}`);
    assert.ok(rio > 3000 && eham < 300);
  });
  await check('live: the canopy tiles answer a browser, and stand trees round Rio Branco where the map has a fifth of them', async () => {
    const { decodePng } = await import('./lib/png.mjs');
    const template = await findStreetTiles();
    const t = tileAt(-9.8689, -67.8981, Z); // SBRB
    const res = await fetch(canopyUrl(CANOPY_ZOOM, t.x >> 1, t.y >> 1), { headers: { origin: 'https://example.org' } });
    assert.ok(res.ok, `HTTP ${res.status}`);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.match(res.headers.get('content-type') ?? '', /^image\/png/);
    const cover = { ...decodePng(Buffer.from(await res.arrayBuffer())), z: CANOPY_ZOOM, x: t.x >> 1, y: t.y >> 1 };
    assert.equal(cover.size, 256);
    const map = new Uint8Array(await (await fetch(tileUrl(template, Z, t.x, t.y))).arrayBuffer());
    const mapped = woodSpots(map, Z, t.x, t.y).count;
    const both = woodSpots(map, Z, t.x, t.y, { canopy: cover }).count;
    console.log(`      Rio Branco ${mapped} trees from the map, ${both} with the canopy`);
    assert.ok(both > mapped * 2 && both > 2500);
  });
}

if (bad) {
  console.error(`\n${bad} check(s) failed`);
  process.exit(1);
}
console.log('\nall tree checks passed');
