#!/usr/bin/env node
// The trees mapped one by one (src/fly/mappedtrees.js): read out of the tile
// the pylons read, put into the tree stream's squares within its budget.
//
//   npm run test:mappedtrees                 # offline, a made-up tile
//   npm run test:mappedtrees -- --live       # and the survey in docs/trees.md:
//                                            # 8 fields a region, seed 155
//   npm run test:mappedtrees -- --live 12 7  # 12 a region, seed 7
//
// `--live` reads, for the zoom-13 tile each field lies in, the Overture base
// tile (the mapped trees), the OpenFreeMap tile and the canopy picture (the
// woods, through treetiles' own woodSpots), and counts the mapped trees and
// the metres of tree row that have no tree standing within 21 m, before and
// after mergeMapped. Everything fetched is kept in the system's temporary
// directory (opengeo-mappedtrees/), so a second run asks no server anything.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { MIN_GAP_M, ROW_STEP_M, mergeMapped, readMappedTrees } from '../src/fly/mappedtrees.js';
import { createPylonLoader } from '../src/fly/pylontiles.js';
import { CHUNKS, TREE_SPACING_M, clearways, unpack, woodSpots } from '../src/fly/treetiles.js';
import { tileAt, tileBounds, tileToLonLat } from '../src/fly/vectortile.js';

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

// ---- A tiny vector-tile writer (test-trees.mjs'), with points as well.
const varint = (n, out) => {
  let v = n;
  while (v >= 0x80) { out.push((v % 128) | 0x80); v = Math.floor(v / 128); }
  out.push(v);
};
const zz = (n) => (n < 0 ? -2 * n - 1 : 2 * n);
const field = (num, wire, out) => varint(num * 8 + wire, out);
const bytesOf = (num, payload, out) => { field(num, 2, out); varint(payload.length, out); out.push(...payload); };
const text = (s) => [...new TextEncoder().encode(s)];
function geometry(type, parts) {
  const out = [];
  let x = 0;
  let y = 0;
  if (type === 1) {
    varint(1 | (parts.length << 3), out);
    for (const [px, py] of parts) { varint(zz(px - x), out); varint(zz(py - y), out); x = px; y = py; }
    return out;
  }
  for (const part of parts) {
    varint(1 | (1 << 3), out);
    varint(zz(part[0][0] - x), out); varint(zz(part[0][1] - y), out);
    [x, y] = part[0];
    const rest = part.slice(1);
    varint(2 | (rest.length << 3), out);
    for (const [px, py] of rest) { varint(zz(px - x), out); varint(zz(py - y), out); x = px; y = py; }
  }
  return out;
}
/** layers: { name: [{type: 1|2, props, parts}] }; a point's parts are [[x, y]] */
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
      bytesOf(4, geometry(f.type, f.parts), feature);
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

const Z = 13;
const { x: TX, y: TY } = tileAt(45, 6, Z);
const [S, , N] = tileBounds(Z, TX, TY);
const tileM = (40075016.686 * Math.cos((((S + N) / 2) * Math.PI) / 180)) / 2 ** Z;
const M = 111320;
const K = Math.cos((45 * Math.PI) / 180);
const apart = (a, b) => Math.hypot((a.lat - b.lat) * M, (a.lon - b.lon) * M * K);
const tags = (t) => JSON.stringify({ natural: 'tree', ...t });
// A row 1,000 m long across the middle, west to east.
const rowUnits = Math.round((1000 / tileM) * 4096);
const bytes = tile({
  land: [
    { type: 1, props: { subtype: 'tree', class: 'tree', source_tags: tags({ leaf_type: 'needleleaved', height: '25' }) }, parts: [[1000, 1000]] },
    { type: 1, props: { subtype: 'tree', class: 'tree', source_tags: tags({ leaf_type: 'broadleaved', height: '18' }) }, parts: [[1100, 1000]] },
    { type: 1, props: { subtype: 'tree', class: 'tree', source_tags: tags({}) }, parts: [[1200, 1000]] },
    { type: 1, props: { subtype: 'tree', class: 'tree', source_tags: 'not json' }, parts: [[1300, 1000]] },
    // In the buffer: the neighbour's.
    { type: 1, props: { subtype: 'tree', class: 'tree' }, parts: [[-20, 1000]] },
    { type: 1, props: { subtype: 'tree', class: 'tree' }, parts: [[4100, 1000]] },
    // Not a tree.
    { type: 1, props: { subtype: 'physical', class: 'peak' }, parts: [[1400, 1000]] },
    { type: 2, props: { subtype: 'tree', class: 'tree_row', source_tags: JSON.stringify({ natural: 'tree_row' }) }, parts: [[[1000, 2048], [1000 + rowUnits / 2, 2048], [1000 + rowUnits, 2048]]] },
    { type: 2, props: { subtype: 'shrub', class: 'hedge' }, parts: [[[1000, 3000], [3000, 3000]]] },
  ],
  infrastructure: [
    { type: 1, props: { subtype: 'power', class: 'power_tower' }, parts: [[500, 500]] },
  ],
});
const read = readMappedTrees(bytes, Z, TX, TY);
const listed = (r) => Array.from(r.looks, (look, k) => ({ lat: r.spots[k * 2], lon: r.spots[k * 2 + 1], u: r.uv[k * 2], v: r.uv[k * 2 + 1], look, ...unpack(look) }));
const trees = listed(read);

await check('read: every natural=tree in the tile, none in its buffer, nothing else', () => {
  assert.equal(read.single, 4, 'six points are trees, two of them in the buffer');
  const points = trees.filter((t) => Math.abs(t.v - 1000 / 4096) < 1e-6);
  assert.equal(points.length, 4);
  assert.ok(trees.every((t) => t.u >= 0 && t.u < 1 && t.v >= 0 && t.v < 1));
});
await check(`read: a row is a tree every ${ROW_STEP_M} m along it, and a hedge is not a row`, () => {
  assert.equal(read.rows, 1);
  const row = trees.filter((t) => Math.abs(t.v - 0.5) < 1e-6);
  assert.ok(Math.abs(row.length - 1000 / ROW_STEP_M) <= 1, `${row.length} trees on 1,000 m`);
  row.sort((a, b) => a.lon - b.lon);
  for (let k = 1; k < row.length; k += 1) assert.ok(Math.abs(apart(row[k], row[k - 1]) - ROW_STEP_M) < 0.5, `${apart(row[k], row[k - 1])} m apart`);
  // The bend in the middle of the line does not put two trees together.
  assert.ok(apart(row[0], { lat: row[0].lat, lon: tileToLonLat(Z, TX, TY, 1000, 2048, 4096)[0] }) > 4);
});
await check('read: the kind and the height from the tags; without them a street tree, not a giant', () => {
  const [spruce, broad, plain, broken] = trees.filter((t) => Math.abs(t.v - 1000 / 4096) < 1e-6).sort((a, b) => a.u - b.u);
  assert.equal(spruce.kind, 'spruce');
  assert.ok(Math.abs(spruce.tall - 25) < 0.5, String(spruce.tall));
  assert.equal(broad.kind, 'broad');
  assert.ok(Math.abs(broad.tall - 18) < 0.5, String(broad.tall));
  for (const t of [plain, broken]) assert.ok(t.tall <= (t.kind === 'spruce' ? 21.5 : 14.5), `${t.kind} ${t.tall}`);
  assert.deepEqual(readMappedTrees(bytes, Z, TX, TY).looks, read.looks, 'the same tree every time');
});

// ---- Into the squares.
const spacing = TREE_SPACING_M;
const perSide = Math.round(tileM / spacing);
const forest = Math.ceil((perSide / CHUNKS) ** 2);
const flat = (list) => {
  const spots = new Float64Array(list.length * 2);
  list.forEach((t, k) => { spots[k * 2] = t.lat; spots[k * 2 + 1] = t.lon; });
  return spots;
};
const mappedOf = (list) => ({
  spots: flat(list),
  uv: Float32Array.from(list.flatMap((t) => [t.u, t.v])),
  looks: Uint8Array.from(list.map((t) => t.look ?? 0)),
  single: list.length,
  rows: 0,
});
const at = (u, v) => {
  const [lon, lat] = tileToLonLat(Z, TX, TY, u, v, 1);
  return { lat, lon, u, v, look: 0 };
};
const squareOf = (t) => ({ i: Math.min(CHUNKS - 1, Math.floor(t.u * CHUNKS)), j: Math.min(CHUNKS - 1, Math.floor(t.v * CHUNKS)) });
const all = (r) => r.chunks.flatMap((c) => Array.from(c.looks, (look, k) => ({ lat: c.spots[k * 2], lon: c.spots[k * 2 + 1], look, chunk: c })));
const NONE = { chunks: [], count: 0 };

await check('merge: with no woods the mapped trees are planted, each in the square it is in', () => {
  const merged = mergeMapped(NONE, read, Z, TX, TY, { spacing });
  assert.equal(merged.count, trees.length);
  assert.equal(merged.mapped, trees.length);
  for (const t of all(merged)) {
    const u = trees.find((m) => m.lat === t.lat && m.lon === t.lon);
    assert.ok(u, 'a tree that was not mapped');
    assert.deepEqual(squareOf(u), { i: t.chunk.i, j: t.chunk.j });
  }
  const [lon, lat] = tileToLonLat(Z, TX, TY, (merged.chunks[0].i + 0.5) / CHUNKS, (merged.chunks[0].j + 0.5) / CHUNKS, 1);
  assert.ok(Math.abs(merged.chunks[0].lat - lat) < 1e-9 && Math.abs(merged.chunks[0].lon - lon) < 1e-9, 'a new square has its middle');
});
await check('merge: nothing without mapped trees, and the woods untouched', () => {
  const woods = { chunks: [{ i: 1, j: 1, lat: 0, lon: 0, spots: flat([at(0.2, 0.2)]), looks: Uint8Array.of(9) }], count: 1 };
  assert.equal(mergeMapped(woods, null, Z, TX, TY, { spacing }).chunks, woods.chunks);
  const same = mergeMapped(woods, mappedOf([]), Z, TX, TY, { spacing });
  assert.equal(same.chunks, woods.chunks);
  assert.equal(same.count, 1);
});
await check(`read: no two closer than ${MIN_GAP_M} m, the first in the map's order kept`, () => {
  const units = (m) => Math.round((m / tileM) * 4096);
  const dense = tile({
    land: [0, 4, 30, 33, 60].map((m) => ({ type: 1, props: { subtype: 'tree', class: 'tree' }, parts: [[2000 + units(m), 2000]] }))
      .concat([{ type: 2, props: { subtype: 'tree', class: 'tree_row' }, parts: [[[2000 + units(62), 1990], [2000 + units(62), 2010]]] }]),
  });
  const got = listed(readMappedTrees(dense, Z, TX, TY)).map((t) => Math.round(((t.u * 4096 - 2000) / 4096) * tileM));
  assert.deepEqual(got, [0, 30, 60], 'a row tree beside a mapped one, 3.6 and 8.3 m off, is not planted twice');
});
await check('merge: a lattice tree within half a spacing of a mapped one goes, one farther off stays', () => {
  const a = at(0.3, 0.3);
  const lattice = at(0.3, 0.3 + 15 / tileM); // 15 m south of it
  const far = at(0.3, 0.3 + 100 / tileM);
  const woods = { chunks: [{ ...squareOf(a), lat: 0, lon: 0, spots: flat([lattice, far]), looks: Uint8Array.of(1, 2) }], count: 2 };
  const merged = mergeMapped(woods, mappedOf([a]), Z, TX, TY, { spacing });
  const got = all(merged);
  assert.equal(merged.mapped, 1);
  assert.equal(got.length, 2, JSON.stringify(got.map((t) => t.look)));
  assert.ok(!got.some((t) => t.lat === lattice.lat), 'the canopy\'s guess at the same tree stands as well');
  assert.ok(got.some((t) => t.lat === far.lat && t.look === 2), 'the wood 100 m off is gone');
  assert.equal(got.length, merged.count);
});
await check('merge: not on a runway, not in a baked box', () => {
  const list = Array.from({ length: 20 }, (_, k) => at(0.05 + k * 0.045, 0.6));
  const strip = { lat1: list[0].lat, lon1: list[0].lon, lat2: list[4].lat, lon2: list[4].lon, half: 60 };
  const merged = mergeMapped(NONE, mappedOf(list), Z, TX, TY, { spacing, strips: [strip], skip: (lat, lon) => lon > list[15].lon - 1e-9 });
  // The strip and 300 m off its ends take the first seven; the box the last five.
  const left = all(merged).map((t) => list.findIndex((m) => m.lon === t.lon));
  assert.ok(left.length > 0 && left.every((k) => k > 4 && k < 15), JSON.stringify(left));
});
await check(`merge: a square holds no more than unbroken forest (${forest}), and a street keeps its length`, () => {
  // A street every 40 m north to south across one square, a tree every 15 m
  // along it: three times a forest.
  const list = [];
  for (let u = 0.5; u < 0.5 + 1 / CHUNKS; u += 40 / tileM) for (let v = 0.5; v < 0.5 + 1 / CHUNKS; v += 15 / tileM) list.push(at(u, v));
  assert.ok(list.length > 2 * forest, `${list.length} trees`);
  const merged = mergeMapped(NONE, mappedOf(list), Z, TX, TY, { spacing });
  const square = merged.chunks.filter((c) => c.i === 4 && c.j === 4);
  assert.equal(square.length, 1);
  assert.ok(square[0].looks.length <= forest, String(square[0].looks.length));
  assert.ok(square[0].looks.length >= forest * 0.9, String(square[0].looks.length));
  const vs = all({ chunks: square }).map((t) => list.find((m) => m.lat === t.lat && m.lon === t.lon).v);
  const span = (Math.max(...vs) - Math.min(...vs)) * tileM;
  assert.ok(span > 0.8 * (tileM / CHUNKS), `the street is ${span.toFixed(0)} m of ${(tileM / CHUNKS).toFixed(0)}`);
  // And a forest square takes few: it is full.
  const woodSquare = { i: 4, j: 4, lat: 0, lon: 0, spots: flat(Array.from({ length: forest }, (_, k) => at(0.5 + ((k % 9) * 45) / tileM, 0.5 + (Math.floor(k / 9) * 45) / tileM))), looks: new Uint8Array(forest) };
  const full = mergeMapped({ chunks: [woodSquare], count: forest }, mappedOf(list), Z, TX, TY, { spacing });
  assert.ok(full.count <= forest, `${full.count} in a forest square`);
});

// ---- The pylons' tile.
await check('loader: the tile the pylons read is read once, and gives its trees as well', async () => {
  let asked = 0;
  const archive = { header: async () => ({}), tile: async () => { asked += 1; return bytes; } };
  const loader = createPylonLoader({ archives: ['x'], open: () => archive });
  const [pylons, got] = [await loader.load({ x: TX, y: TY }), await loader.load({ x: TX, y: TY, trees: true })];
  assert.equal(asked, 1);
  assert.equal(pylons.towers.length, 1);
  assert.deepEqual(got.looks, read.looks);
  const none = createPylonLoader({ archives: ['x'], open: () => ({ header: async () => ({}), tile: async () => null }) });
  assert.equal(await none.load({ x: TX, y: TY, trees: true }), null);
});

// ---- The stream, against fake loaders and a fake planter.
{
  const { createTreeStream } = await import('../src/fly/treestream.js');
  let clock = 0;
  const realNow = performance.now.bind(performance);
  performance.now = () => clock;
  const standing = new Set();
  const viewer = {
    isDestroyed: () => false,
    scene: { primitives: { add(p) { standing.add(p); return p; }, remove(p) { standing.delete(p); return true; } } },
  };
  const plant = (v, spots) => {
    const billboards = { spots };
    v.scene.primitives.add(billboards);
    const tally = { finished: true, longest: 1, done: spots.length };
    return { billboards, tally, total: spots.length, get planted() { return spots.length; } };
  };
  const empty = { async load() { return { chunks: [], count: 0 }; } };
  // A row of street trees through the middle of every cell.
  const street = ({ x, y }) => {
    const list = Array.from({ length: 200 }, (_, k) => {
      const [lon, lat] = tileToLonLat(Z, x, y, 0.5, (k + 0.5) / 200, 1);
      return { lat, lon, u: 0.5, v: (k + 0.5) / 200 };
    });
    return mappedOf(list);
  };
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const fly = async (trees, rounds = 200) => {
    for (let i = 0; i < rounds; i += 1) {
      clock += 120;
      trees.update(45, 6, 300, 0);
      for (let k = 0; k < 3; k += 1) await settle();
    }
    return trees.state();
  };
  const asked = [];
  let st = await fly(createTreeStream(viewer, { loader: empty, plant, mapped: async (request) => { asked.push(request); return street(request); } }));
  await check(`stream: the street trees stand where there is no wood (${st.trees} trees standing, ${st.single} in the cells)`, () => {
    assert.ok(st.trees > 100 && st.single >= st.trees && st.mapped === st.single, JSON.stringify(st));
    assert.ok(asked.length && asked.every((r) => r.trees === true && Number.isInteger(r.x) && Number.isInteger(r.y)));
  });
  standing.clear();
  st = await fly(createTreeStream(viewer, { loader: empty, plant }));
  await check('stream: without `mapped` the woods alone, as before', () => {
    assert.equal(st.single, 0);
    assert.equal(st.trees, 0);
  });
  standing.clear();
  const woody = {
    async load({ x, y }) {
      const [lon, lat] = tileToLonLat(Z, x, y, 0.1, 0.1, 1);
      return { chunks: [{ i: 0, j: 0, lat, lon, spots: Float64Array.of(lat, lon), looks: Uint8Array.of(1) }], count: 1 };
    },
  };
  const failing = await fly(createTreeStream(viewer, { loader: woody, plant, mapped: async () => { throw new Error('tile down'); } }));
  standing.clear();
  const silent = await fly(createTreeStream(viewer, { loader: woody, plant, mappedWaitMs: 50, mapped: () => new Promise(() => {}) }), 30);
  await check('stream: a mapped tile that fails or never comes does not keep the woods back', () => {
    assert.ok(failing.built === failing.cells && failing.trees > 0 && failing.single === 0, JSON.stringify(failing));
    assert.ok(silent.trees > 0, JSON.stringify(silent));
  });
  performance.now = realNow;
}

// ---- The survey.
if (process.argv.includes('--live')) {
  const at0 = process.argv.indexOf('--live');
  const per = Number(process.argv[at0 + 1]) || 8;
  const seed0 = Number(process.argv[at0 + 2]) || 155;
  const { findArchives } = await import('../src/fly/buildingtiles.js');
  const { openPMTiles } = await import('../src/fly/vectortile.js');
  const { findStreetTiles, tileUrl } = await import('../src/fly/streettiles.js');
  const { CANOPY_ZOOM, canopyUrl } = await import('../src/fly/canopy.js');
  const { decodePng } = await import('./lib/png.mjs');
  const CACHE = resolve(tmpdir(), 'opengeo-mappedtrees');
  mkdirSync(CACHE, { recursive: true });
  const cached = async (file, get) => {
    const path = resolve(CACHE, file);
    if (existsSync(path)) return new Uint8Array(readFileSync(path));
    const got = await get();
    writeFileSync(path, got);
    await new Promise((done) => setTimeout(done, 200));
    return got;
  };
  const fetched = async (url) => {
    const res = await fetch(url, { headers: { 'user-agent': 'opengeo-sim/1.0 (tree survey)' } });
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : new Uint8Array(0);
  };
  const index = JSON.parse(readFileSync(new URL('../public/airports/index.json', import.meta.url), 'utf8'));
  const airports = index.airports.map(([ident, name, lat, lon, , country, rows]) => ({
    ident, name, lat, lon, country,
    runways: rows.map(([leLat, leLon, heLat, heLon, lengthFt, widthFt, surface]) => ({ leLat, leLon, heLat, heLon, lengthFt, widthFt, surface })),
  }));
  // The regions and the draw of test-buildings.mjs' runway survey.
  const region = ({ lat, lon }) => {
    if (lon < -30) return lat > 13 ? 'N America' : 'S America';
    if (lon > 110 && lat < -10) return 'Oceania';
    if (lat < 35 && lon < 52 && lon > -20) return 'Africa';
    if (lon > 40 || lat < 35) return 'Asia';
    return 'Europe';
  };
  const pools = {};
  for (const a of airports) {
    if (!a.runways.some((r) => r.surface === 'hard' && r.lengthFt >= 3000)) continue;
    (pools[region(a)] ??= []).push(a);
  }
  let seed = seed0;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const draw = Object.entries(pools).sort().flatMap(([, list]) => Array.from({ length: per }, () => list[Math.floor(rnd() * list.length)]));
  const base = openPMTiles((await findArchives(fetch, 'base'))[0]);
  const template = await findStreetTiles();
  const total = { fields: 0, withTrees: 0, withRows: 0, trees: 0, rowM: 0, bareBefore: 0, bareAfter: 0, rowBareBefore: 0, rowBareAfter: 0, planted: 0, plantedAfter: 0, ms: 0 };
  console.log(`\nlive, ${per} paved fields a region, seed ${seed0}: the tile each lies in`);
  const seen = new Set();
  for (const a of draw) {
    if (seen.has(a.ident)) continue;
    seen.add(a.ident);
    const { x, y } = tileAt(a.lat, a.lon, Z);
    const bounds = tileBounds(Z, x, y);
    const baseBytes = await cached(`base-${x}-${y}.mvt`, async () => (await base.tile(Z, x, y)) ?? new Uint8Array(0));
    const omt = await cached(`omt-${x}-${y}.pbf`, () => fetched(tileUrl(template, Z, x, y)));
    const cx = x >> (Z - CANOPY_ZOOM);
    const cy = y >> (Z - CANOPY_ZOOM);
    const png = await cached(`canopy-${cx}-${cy}.png`, () => fetched(canopyUrl(CANOPY_ZOOM, cx, cy)));
    const canopy = png.length ? { ...decodePng(Buffer.from(png)), z: CANOPY_ZOOM, x: cx, y: cy } : null;
    const strips = clearways(airports.filter((b) => Math.abs(b.lat - a.lat) < 0.2 && Math.abs(b.lon - a.lon) < 0.3), bounds);
    const woods = omt.length ? woodSpots(omt, Z, x, y, { strips, canopy }) : NONE;
    const t0 = performance.now();
    const mapped = baseBytes.length ? readMappedTrees(baseBytes, Z, x, y) : null;
    const merged = mergeMapped(woods, mapped, Z, x, y, { spacing, strips });
    total.ms = Math.max(total.ms, performance.now() - t0);
    // Which mapped trees, and which points of the rows, have a tree within 21 m.
    const k = Math.cos((a.lat * Math.PI) / 180);
    const gridOf = (r) => {
      const grid = new Map();
      for (const t of all(r)) {
        const key = `${Math.floor((t.lat * M) / 30)},${Math.floor((t.lon * M * k) / 30)}`;
        (grid.get(key) ?? grid.set(key, []).get(key)).push(t);
      }
      return grid;
    };
    const near = (grid, t) => {
      const ci = Math.floor((t.lat * M) / 30);
      const cj = Math.floor((t.lon * M * k) / 30);
      for (let di = -1; di <= 1; di += 1) {
        for (let dj = -1; dj <= 1; dj += 1) {
          for (const p of grid.get(`${ci + di},${cj + dj}`) ?? []) if (Math.hypot((p.lat - t.lat) * M, (p.lon - t.lon) * M * k) < 21) return true;
        }
      }
      return false;
    };
    const before = gridOf(woods);
    const after = gridOf(merged);
    // readMappedTrees gives the map's trees first and the rows' after them.
    const list = mapped ? listed(mapped) : [];
    const points = list.slice(0, mapped?.single ?? 0);
    const rowPts = list.slice(mapped?.single ?? 0);
    const row = { m: rowPts.length * ROW_STEP_M, bareBefore: rowPts.filter((t) => !near(before, t)).length * ROW_STEP_M, bareAfter: rowPts.filter((t) => !near(after, t)).length * ROW_STEP_M };
    const pt = { n: points.length, bareBefore: points.filter((t) => !near(before, t)).length, bareAfter: points.filter((t) => !near(after, t)).length };
    total.fields += 1;
    if (pt.n) total.withTrees += 1;
    if (row.m) total.withRows += 1;
    total.trees += pt.n;
    total.rowM += row.m;
    total.bareBefore += pt.bareBefore;
    total.bareAfter += pt.bareAfter;
    total.rowBareBefore += row.bareBefore;
    total.rowBareAfter += row.bareAfter;
    total.planted += woods.count;
    total.plantedAfter += merged.count;
    if (pt.n || row.m) {
      console.log(`  ${region(a).padEnd(9)} ${a.ident.padEnd(8)} ${a.name.slice(0, 30).padEnd(30)} trees ${String(pt.n).padStart(5)}, bare ${String(pt.bareBefore).padStart(5)} → ${String(pt.bareAfter).padStart(4)} | rows ${(row.m / 1000).toFixed(1)} km, bare ${(row.bareBefore / 1000).toFixed(1)} → ${(row.bareAfter / 1000).toFixed(1)} km | planted ${woods.count} → ${merged.count}`);
    }
  }
  console.log(`  ${total.fields} fields: ${total.withTrees} with mapped trees (${total.trees}), ${total.withRows} with tree rows (${(total.rowM / 1000).toFixed(1)} km)`);
  console.log(`  mapped trees with no tree within 21 m: ${total.bareBefore} → ${total.bareAfter}; tree rows: ${(total.rowBareBefore / 1000).toFixed(1)} → ${(total.rowBareAfter / 1000).toFixed(1)} km`);
  console.log(`  trees in these tiles ${total.planted} → ${total.plantedAfter}; slowest read and merge ${total.ms.toFixed(0)} ms`);
  if (!total.trees || total.bareAfter > total.bareBefore * 0.5) {
    bad += 1;
    console.log('FAIL  live: most mapped trees should now have a tree');
  }
}

console.log(bad ? `\n${bad} failed` : '\nall passed');
process.exit(bad ? 1 : 0);
