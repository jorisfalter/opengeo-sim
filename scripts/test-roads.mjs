#!/usr/bin/env node
// Roads on the ground: the arithmetic, without a browser.
//
//   npm run test:roads           # seconds, no network
//   npm run test:roads -- --live # and read real tiles at five places
//
// What is checked offline, each against something it could get wrong:
//   - the line decoder, against a tile encoded here by hand;
//   - what is drawn and what is not (a tunnel, a footpath), and in which
//     order, so a main road crosses over a lane and not under it;
//   - where a road lands on the canvas of an imagery tile cut finer than
//     the source has tiles for — one wrong offset and every street below
//     zoom 14 is drawn a tile away, plausibly, between the wrong houses;
//   - width: real metres at the latitude, and fainter rather than thinner
//     once a road is narrower than a pixel;
//   - where roads are wanted: not under an orthophoto, but in the foreign
//     corners of its box;
//   - the source: one fetch per tile however often it is asked, the sea is
//     empty, and a service that is down is not asked once per tile;
//   - a request that fails, and one that is never answered at all: neither
//     costs the roads for longer than the outage.
//
// `--live` is the measurement in docs/flight-view.md: the zoom-13 tile at
// five places from the real service, with bytes, decode time and what is in
// it. Five requests and the TileJSON; it reads, it does not crawl.
import assert from 'node:assert/strict';
import { deserialize, serialize } from 'node:v8';
import { decodeLines, decodeTile, tileAt } from '../src/fly/vectortile.js';
import { createStrokeSource, strokesOf } from '../src/fly/groundpaint.js';
import { createRoadReader, packRoads, readVia, unpackRoads } from '../src/fly/roadread.js';
import {
  createRoadSource, decodeRoads, drawRoads, findRoadTiles, MAX_LEVEL, metresPerPixel, roadStyle, roadsWanted,
  SOURCE_MAX_ZOOM, sourceTile, UNCOVERED,
} from '../src/fly/roadtiles.js';
import { PROMPT_SILENT_MS } from '../src/fly/steadyfetch.js';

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

// ---- A vector tile written by hand: one layer, four roads.
const varint = (n, out) => { while (n >= 128) { out.push((n % 128) | 128); n = Math.floor(n / 128); } out.push(n); };
const zig = (n) => (n < 0 ? -2 * n - 1 : 2 * n);
const field = (num, wire, out) => varint(num * 8 + wire, out);
const bytesOf = (num, payload, out) => { field(num, 2, out); varint(payload.length, out); out.push(...payload); };
const str = (s) => [...new TextEncoder().encode(s)];
function geometry(lines) {
  const out = [];
  let x = 0;
  let y = 0;
  for (const line of lines) {
    varint(1 | (1 << 3), out);
    varint(zig(line[0][0] - x), out); varint(zig(line[0][1] - y), out);
    [x, y] = line[0];
    varint(2 | ((line.length - 1) << 3), out);
    for (const [px, py] of line.slice(1)) { varint(zig(px - x), out); varint(zig(py - y), out); x = px; y = py; }
  }
  return out;
}
function tile(roads, layerName = 'transportation') {
  const keys = [];
  const values = [];
  const index = (list, v) => { if (!list.includes(v)) list.push(v); return list.indexOf(v); };
  const layer = [];
  bytesOf(1, str(layerName), layer);
  for (const { props, lines } of roads) {
    const tags = [];
    for (const [k, v] of Object.entries(props)) { varint(index(keys, k), tags); varint(index(values, v), tags); }
    const f = [];
    bytesOf(2, tags, f);
    field(3, 0, f); varint(2, f);
    bytesOf(4, geometry(lines), f);
    bytesOf(2, f, layer);
  }
  for (const k of keys) bytesOf(3, str(k), layer);
  for (const v of values) { const value = []; bytesOf(1, str(String(v)), value); bytesOf(4, value, layer); }
  field(5, 0, layer); varint(4096, layer);
  const out = [];
  bytesOf(3, layer, out);
  return new Uint8Array(out);
}

// A lane across the top, a main road down the middle (two pieces), a tunnel
// and a footpath that must not be drawn.
const LANE = [[0, 1024], [4096, 1024]];
const MAIN_A = [[2048, -64], [2048, 2048]];
const MAIN_B = [[2048, 2048], [2048, 4160]];
const TILE = tile([
  { props: { class: 'primary', surface: 'paved' }, lines: [MAIN_A, MAIN_B] },
  { props: { class: 'minor', surface: 'unpaved' }, lines: [LANE] },
  { props: { class: 'primary', brunnel: 'tunnel' }, lines: [[[0, 0], [4096, 4096]]] },
  { props: { class: 'path' }, lines: [[[0, 4096], [4096, 0]]] },
]);

/** A 2D context that writes down what is stroked. */
function recorder() {
  const strokes = [];
  let path = [];
  return {
    strokes,
    beginPath() { path = []; },
    moveTo(x, y) { path.push([[x, y]]); },
    lineTo(x, y) { path[path.length - 1].push([x, y]); },
    stroke() { strokes.push({ path, width: this.lineWidth, alpha: this.globalAlpha, colour: this.strokeStyle }); },
  };
}

await check('the line decoder reads a hand-written tile', () => {
  const lines = decodeLines(TILE, ['transportation']);
  assert.equal(lines.length, 4);
  assert.deepEqual(lines[0].props, { class: 'primary', surface: 'paved' });
  assert.deepEqual(lines[0].lines, [MAIN_A, MAIN_B]);
  assert.deepEqual(lines[1].lines, [LANE]);
  assert.equal(decodeLines(TILE, ['building']).length, 0);
});

await check('tunnels, footpaths and building sites are not roads', () => {
  assert.equal(roadStyle({ class: 'primary', brunnel: 'tunnel' }), null);
  assert.equal(roadStyle({ class: 'path' }), null);
  assert.equal(roadStyle({ class: 'ferry' }), null);
  assert.equal(roadStyle({ class: 'motorway_construction' }), null);
  assert.ok(roadStyle({ class: 'primary', brunnel: 'bridge' }));
});

await check('surface decides the colour, and a guess is a third colour', () => {
  const paved = roadStyle({ class: 'minor', surface: 'paved' }).rgb;
  const unpaved = roadStyle({ class: 'minor', surface: 'unpaved' }).rgb;
  const unsure = roadStyle({ class: 'minor' }).rgb;
  assert.notDeepEqual(paved, unpaved);
  assert.notDeepEqual(unsure, paved);
  assert.notDeepEqual(unsure, unpaved);
  // A main road nobody tagged is asphalt; a track nobody tagged is earth.
  assert.deepEqual(roadStyle({ class: 'primary' }).rgb, paved);
  assert.deepEqual(roadStyle({ class: 'track' }).rgb, unpaved);
  assert.deepEqual(roadStyle({ class: 'track', surface: 'paved' }).rgb, paved);
  assert.deepEqual(roadStyle({ class: 'primary', surface: 'unpaved' }).rgb, unpaved);
  // Earth is lighter than asphalt: that is what it is from the air.
  assert.ok(unpaved[0] > paved[0] + 30);
  assert.ok(roadStyle({ class: 'motorway', ramp: 1 }).width < roadStyle({ class: 'motorway' }).width);
});

await check('roads are grouped by style and drawn least first', () => {
  const roads = decodeRoads(TILE);
  assert.equal(roads.extent, 4096);
  assert.equal(roads.lines, 3);
  assert.equal(roads.groups.length, 2);
  assert.ok(roads.groups[0].rank < roads.groups[1].rank);
  assert.equal(roads.groups[1].lines.length, 2);
  assert.deepEqual(roads.groups[0].lines[0].box, [0, 1024, 4096, 1024]);
  assert.equal(decodeRoads(tile([{ props: { class: 'primary' }, lines: [LANE] }], 'waterway')).lines, 0);
});

await check('an imagery tile below the deepest source zoom is a square of its ancestor', () => {
  assert.equal(SOURCE_MAX_ZOOM, 13);
  assert.deepEqual(sourceTile(13, 4171, 3945), { z: 13, x: 4171, y: 3945, scale: 1, ox: 0, oy: 0 });
  assert.deepEqual(sourceTile(11, 5, 6), { z: 11, x: 5, y: 6, scale: 1, ox: 0, oy: 0 });
  assert.deepEqual(sourceTile(14, 8343, 7890), { z: 13, x: 4171, y: 3945, scale: 2, ox: 1, oy: 0 });
  assert.deepEqual(sourceTile(15, 16686, 15783), { z: 13, x: 4171, y: 3945, scale: 4, ox: 2, oy: 3 });
});

await check('a road lands on the right pixel of the right child', () => {
  const roads = decodeRoads(TILE);
  const size = 512;
  // The whole tile: main road down the middle, lane a quarter of the way down.
  const whole = recorder();
  assert.equal(drawRoads(whole, roads, { level: 13, x: 4000, y: 4000, size }), 3);
  assert.equal(whole.strokes.length, 2);
  // Least first: the lane, then the main road over it.
  assert.deepEqual(whole.strokes[0].path, [[[0, 128], [512, 128]]]);
  assert.deepEqual(whole.strokes[1].path[0], [[256, -8], [256, 256]]);
  // One stroke for both pieces of the main road, or the joint is a blot.
  assert.equal(whole.strokes[1].path.length, 2);
  // The four children one level down. The main road is the shared edge of
  // the west and east ones, so both have it, on their own edge.
  const child = (dx, dy) => {
    const ctx = recorder();
    const n = drawRoads(ctx, roads, { level: 14, x: 8000 + dx, y: 8000 + dy, size });
    return { n, strokes: ctx.strokes };
  };
  const nw = child(0, 0);
  assert.deepEqual(nw.strokes[0].path, [[[0, 256], [1024, 256]]]);    // lane, half-way down
  assert.deepEqual(nw.strokes[1].path[0], [[512, -16], [512, 512]]);  // main road, east edge
  const ne = child(1, 0);
  assert.deepEqual(ne.strokes[0].path, [[[-512, 256], [512, 256]]]);
  assert.deepEqual(ne.strokes[1].path[0], [[0, -16], [0, 512]]);      // the same road, west edge
  // The southern children have the main road and no lane: that is 256 px
  // above their top.
  const sw = child(0, 1);
  assert.equal(sw.strokes.length, 1);
  assert.equal(sw.strokes[0].colour, nw.strokes[1].colour);
  assert.deepEqual(sw.strokes[0].path[1], [[512, 0], [512, 528]]);
});

await check('a tile no road crosses stays empty', () => {
  const far = decodeRoads(tile([{ props: { class: 'minor' }, lines: [[[100, 100], [300, 100]]] }]));
  const ctx = recorder();
  // Level 15, the far corner of the vector tile: the street is kilometres away.
  assert.equal(drawRoads(ctx, far, { level: 15, x: 32003, y: 32003, size: 512 }), 0);
  assert.equal(ctx.strokes.length, 0);
  assert.equal(drawRoads(recorder(), far, { level: 15, x: 32000, y: 32000, size: 512 }), 1);
});

await check('width is metres at the latitude; under a pixel it fades instead', () => {
  // 2.39 m a pixel on the equator at level 15, half that at 60 degrees.
  const equator = 2 ** 15 / 2;
  assert.ok(Math.abs(metresPerPixel(15, equator, 512) - 2.389) < 0.01);
  const at60 = tileAt(60, 10, 15).y;
  assert.ok(Math.abs(metresPerPixel(15, at60, 512) / metresPerPixel(15, equator, 512) - 0.5) < 0.01);

  const roads = decodeRoads(TILE);
  const near = recorder();
  // The third sixteenth along: the main road runs down its west edge.
  drawRoads(near, roads, { level: 15, x: 16002, y: equator, size: 512 });
  const main = near.strokes[near.strokes.length - 1];
  assert.equal(main.colour, 'rgb(112,111,108)');
  assert.ok(Math.abs(main.width - 9 / 2.389) < 0.02, `a 9 m road is ${main.width} px`);
  assert.equal(main.alpha, roadStyle({ class: 'primary' }).alpha);

  // Level 12: 19 m a pixel. The main road is half a pixel: drawn at the
  // floor width, at about half its strength.
  const far = recorder();
  drawRoads(far, roads, { level: 12, x: 2000, y: 2 ** 12 / 2, size: 512 });
  const faint = far.strokes[far.strokes.length - 1];
  assert.ok(faint.width >= 0.9 && faint.width < 1);
  assert.ok(faint.alpha < main.alpha * 0.6 && faint.alpha > main.alpha * 0.4, `alpha ${faint.alpha}`);
  // Level 11: the lane is a sixth of a pixel and is left out; the main road
  // is a quarter and is the last thing still stroked.
  const farther = recorder();
  drawRoads(farther, roads, { level: 11, x: 1000, y: 2 ** 11 / 2, size: 512 });
  assert.ok(farther.strokes.length <= 1);
});

await check('no roads under an orthophoto, except in the foreign corners of its box', () => {
  const france = [41.3, -5.3, 51.2, 9.7];
  const lower48 = [24.4, -125, 49.4, -66.9];
  const sharp = [france, lower48];
  assert.equal(roadsWanted(6.58, 3.32, sharp), true);     // Lagos
  assert.equal(roadsWanted(51.47, -0.45, sharp), true);   // Heathrow, north of the box
  assert.equal(roadsWanted(45.64, 5.88, sharp), false);   // Chambéry
  assert.equal(roadsWanted(48.86, 2.35, sharp), false);   // Paris
  assert.equal(roadsWanted(40.64, -73.78, sharp), false); // JFK
  assert.equal(roadsWanted(33.94, -118.4, sharp), false); // Los Angeles
  assert.equal(roadsWanted(50.46, 4.45, sharp), false);   // Charleroi, under Wallonia's own photograph
  assert.equal(roadsWanted(35.18, 128.94, [[24, 122.9, 45.6, 146]]), true); // Busan, in Japan's box
  assert.equal(roadsWanted(49.63, 6.2, sharp), true);     // Luxembourg
  assert.equal(roadsWanted(43.68, -79.63, sharp), true);  // Toronto, in the lower 48's box
  assert.equal(roadsWanted(45.47, -73.74, sharp), true);  // Montreal
  assert.equal(roadsWanted(49.19, -123.18, sharp), true); // Vancouver
  assert.equal(roadsWanted(32.54, -116.97, sharp), true); // Tijuana
  assert.equal(roadsWanted(25.78, -100.1, sharp), true);  // Monterrey
  assert.equal(roadsWanted(25.04, -77.47, sharp), true);  // Nassau
  for (const [south, west, north, east] of UNCOVERED) assert.ok(south < north && west < east);
});

const answer = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
});

await check('one fetch per tile, the sea is empty, and the oldest tile goes first', async () => {
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(url);
    if (url.endsWith('/planet')) return answer(200, { tiles: ['https://example.test/p/{z}/{x}/{y}.pbf'] });
    if (url.includes('/14/1/')) return answer(204, new Uint8Array(0));
    return answer(200, TILE);
  };
  assert.equal(await findRoadTiles(fetchImpl), 'https://example.test/p/{z}/{x}/{y}.pbf');
  asked.length = 0;
  const source = createRoadSource({ fetchImpl, keep: 2 });
  const [a, b] = await Promise.all([source.tile(14, 5, 6), source.tile(14, 5, 6)]);
  assert.equal(a, b);
  assert.equal(a.lines, 3);
  assert.deepEqual(asked, ['https://tiles.openfreemap.org/planet', 'https://example.test/p/14/5/6.pbf']);
  assert.equal(source.pending, 0);
  assert.equal((await source.tile(14, 1, 1)).lines, 0);
  assert.equal(source.stats.tiles, 1);
  assert.equal(source.stats.bytes, TILE.length);
  // Two kept: asking for a third drops the one asked for longest ago.
  await source.tile(14, 5, 6);
  await source.tile(14, 7, 7);
  assert.equal(source.has(14, 5, 6), true);
  assert.equal(source.has(14, 1, 1), false);
});

await check('a service that is down costs three requests, then none for a minute', async () => {
  let clock = 0;
  let calls = 0;
  const fetchImpl = async (url) => {
    if (url.endsWith('/planet')) return answer(200, { tiles: ['https://example.test/p/{z}/{x}/{y}.pbf'] });
    calls += 1;
    if (clock >= 60000) return answer(200, TILE);
    throw new Error('offline');
  };
  const source = createRoadSource({ fetchImpl, now: () => clock, retryMs: 60000 });
  for (let i = 0; i < 10; i += 1) assert.equal((await source.tile(14, i, 0)).lines, 0);
  assert.equal(calls, 3);
  // Being asked while quiet does not keep it quiet for ever.
  clock = 59000;
  await source.tile(14, 20, 0);
  clock = 60001;
  assert.equal((await source.tile(14, 21, 0)).lines, 3);
  assert.equal(calls, 4);
});

await check('a TileJSON that cannot be read is empty tiles, not an exception', async () => {
  const source = createRoadSource({ fetchImpl: async () => answer(503, {}) });
  assert.equal((await source.tile(14, 1, 1)).lines, 0);
});

// ---- Off the main thread (roadread.js). There is no Worker in Node, so the
// reader is called here and its answer copied the way a message copies it.
const PLANET = { tiles: ['https://example.test/p/{z}/{x}/{y}.pbf'] };
const posted = (reader) => ({ load: async (request) => structuredClone(await reader.load(request)) });

await check('a layer that is not wanted is not read, wherever its name stands', () => {
  // A layer of nonsense with a good name in front: read, it would throw.
  const broken = [];
  bytesOf(1, str('poi'), broken);
  bytesOf(4, [0x20, 0x80], broken);
  const rubbish = [];
  bytesOf(3, broken, rubbish);
  const both = new Uint8Array([...rubbish, ...TILE]);
  assert.throws(() => decodeLines(both, null));
  assert.deepEqual(decodeLines(both, ['transportation']), decodeLines(TILE, ['transportation']));
  assert.deepEqual(decodeTile(both, ['transportation']), []);
  // A layer that says its name last is still found by it.
  const late = [];
  const feature = [];
  field(3, 0, feature); varint(2, feature);
  bytesOf(4, geometry([LANE]), feature);
  bytesOf(2, feature, late);
  field(5, 0, late); varint(4096, late);
  bytesOf(1, str('rivers'), late);
  const out = [];
  bytesOf(3, late, out);
  const named = new Uint8Array([...out, ...TILE]);
  assert.deepEqual(decodeLines(named, ['rivers']).map((f) => f.lines), [[LANE]]);
  assert.equal(decodeLines(named, ['transportation']).length, 4);
});

await check('a decoded tile comes back from the message as it went in, for both layers', () => {
  for (const [kind, decode] of [['drape', decodeRoads], ['paint', strokesOf]]) {
    const plain = decode(TILE);
    const packed = packRoads(kind, plain);
    // Three long arrays and the styles, not a small array per line.
    assert.equal(packed.points instanceof Float32Array && packed.ends instanceof Uint32Array, true);
    assert.equal(packed.ends.length, 3);
    assert.deepEqual(unpackRoads(kind, structuredClone(packed)), plain, kind);
  }
  // And a tile with nothing in it.
  assert.deepEqual(unpackRoads('drape', structuredClone(packRoads('drape', decodeRoads(tile([]))))), decodeRoads(tile([])));
  assert.deepEqual(unpackRoads('paint', structuredClone(packRoads('paint', []))), []);
});

await check('read in a worker, a source gives the same roads, the same counts and the same sea', async () => {
  const fetchImpl = async (url) => {
    if (url.endsWith('/planet')) return answer(200, PLANET);
    if (url.includes('/14/1/')) return answer(404, new Uint8Array(0));
    if (url.includes('/14/2/')) return answer(200, new Uint8Array(0));
    return answer(200, TILE);
  };
  const reader = posted(createRoadReader({ fetchImpl }));
  const here = createRoadSource({ fetchImpl });
  const there = createRoadSource({ fetchImpl, read: readVia(() => reader, 'drape') });
  for (const x of [5, 1, 2]) assert.deepEqual(await there.tile(14, x, 6), await here.tile(14, x, 6));
  assert.deepEqual(there.stats, here.stats);
  // What is drawn from it is the same picture.
  const [a, b] = [recorder(), recorder()];
  drawRoads(a, await here.tile(14, 5, 6), { level: 15, x: 10, y: 12, size: 512 });
  drawRoads(b, await there.tile(14, 5, 6), { level: 15, x: 10, y: 12, size: 512 });
  assert.equal(a.strokes.length > 0, true);
  assert.deepEqual(b.strokes, a.strokes);

  const paintHere = createStrokeSource({ fetchImpl });
  const paintThere = createStrokeSource({ fetchImpl, read: readVia(() => reader, 'paint') });
  for (const x of [5, 1, 2]) assert.deepEqual(await paintThere.strokes(14, x, 6), await paintHere.strokes(14, x, 6));
  assert.deepEqual(paintThere.stats, paintHere.stats);
});

await check('read in a worker, a service that is down is still three requests and then quiet', async () => {
  let calls = 0;
  const fetchImpl = async (url) => {
    if (url.endsWith('/planet')) return answer(200, PLANET);
    calls += 1;
    return answer(503, new Uint8Array(0));
  };
  const reader = posted(createRoadReader({ fetchImpl }));
  const source = createRoadSource({ fetchImpl, now: () => 0, read: readVia(() => reader, 'drape') });
  for (let i = 0; i < 10; i += 1) assert.equal((await source.tile(14, i, 0)).lines, 0);
  assert.equal(calls, 3);
  const paint = createStrokeSource({ fetchImpl, read: readVia(() => reader, 'paint') });
  await assert.rejects(paint.strokes(14, 3, 3));
  assert.equal(paint.stats.errors, 1);
});

await check('a worker whose script did not load costs no tile: the question is asked once more here', async () => {
  const fetchImpl = async () => answer(200, TILE);
  const good = createRoadReader({ fetchImpl });
  let asked = 0;
  // What tileworker.js does: the requests in the air fail, the next are answered in this thread.
  const loader = { load: (request) => ((asked += 1) === 1 ? Promise.reject(new Error('tile worker failed')) : good.load(request)) };
  const source = createRoadSource({ template: 't/{z}/{x}/{y}', read: readVia(() => loader, 'drape') });
  assert.equal((await source.tile(14, 5, 6)).lines, 3);
  assert.equal(asked, 2);
  assert.equal(source.stats.failures, 0);
  // Any other failure is not asked twice.
  const dead = { load: () => { asked += 1; return Promise.reject(new Error('offline')); } };
  asked = 0;
  const lost = createRoadSource({ template: 't/{z}/{x}/{y}', read: readVia(() => dead, 'drape') });
  assert.equal((await lost.tile(14, 5, 6)).lines, 0);
  assert.equal(asked, 1);
});

// ---- The service comes back (imageryretry.js, handed vector tiles). The
// timers are the real ones' stand-ins, turned by hand; `globe` is what Cesium
// does: ask for a picture once, and again only when the layer is laid anew.
//
// With `hang` the requests are the page's own (no `fetchImpl` handed in) and
// a broken one is not refused but never answered, until whoever asked gives
// up on it.
async function outage(kind, brokenIs, { hang = false } = {}) {
  const real = globalThis.setTimeout;
  const realNow = Date.now;
  const realFetch = globalThis.fetch;
  let clock = 1e6;
  const timers = [];
  globalThis.setTimeout = (fn, ms) => { timers.push({ at: clock + ms, fn }); return { unref() {} }; };
  Date.now = () => clock;
  const settle = async () => { for (let i = 0; i < 5; i += 1) await new Promise((r) => { setImmediate(r); }); };
  const w = { up: false, calls: 0, laid: 0, seen: new Map() };
  const fetchImpl = async (url) => {
    w.calls += 1;
    if (!w.up && brokenIs(url)) throw new Error('offline');
    return url.endsWith('/planet') ? answer(200, PLANET) : answer(200, TILE);
  };
  const lay = () => {
    for (let x = 0; x < 10; x += 1) {
      const asked = kind === 'drape'
        ? source.tile(14, x, 6).then((roads) => roads.lines > 0)
        : source.strokes(14, x, 6).then((strokes) => strokes.length > 0, () => false);
      asked.then((drawn) => w.seen.set(x, drawn));
    }
  };
  if (hang) {
    globalThis.fetch = (url, init) => {
      w.calls += 1;
      if (w.up || !brokenIs(url)) {
        return Promise.resolve(url.endsWith('/planet') ? Response.json(PLANET) : new Response(TILE));
      }
      return new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    };
  }
  const make = kind === 'drape' ? createRoadSource : createStrokeSource;
  const source = make({
    ...(hang ? {} : { fetchImpl }), now: () => clock, onBack: () => { w.laid += 1; lay(); },
  });
  w.source = source;
  w.drawn = () => [...w.seen.values()].filter(Boolean).length;
  w.advance = async (ms) => {
    const end = clock + ms;
    for (;;) {
      await settle();
      timers.sort((a, b) => a.at - b.at);
      if (!timers.length || timers[0].at > end) break;
      const next = timers.shift();
      clock = next.at;
      next.fn();
    }
    clock = end;
  };
  w.stop = () => { globalThis.setTimeout = real; Date.now = realNow; globalThis.fetch = realFetch; };
  lay();
  await settle();
  return w;
}

for (const kind of ['drape', 'paint']) {
  for (const [what, brokenIs] of [
    ['the TileJSON', (url) => url.endsWith('/planet')],
    ['the tiles', (url) => !url.endsWith('/planet')],
  ]) {
    await check(`${kind}: ${what} out of reach for 64 s, and then the roads come by themselves`, async () => {
      const w = await outage(kind, brokenIs);
      try {
        const atFirst = w.calls;
        await w.advance(64000);
        assert.equal(w.drawn(), 0);
        assert.equal(w.laid, 0);
        // One question per pause: 1, 2, 4, 8, 15 and 30 s.
        assert.equal(w.calls - atFirst, 6);
        w.up = true;
        await w.advance(31000);
        assert.equal(w.drawn(), 10);
        assert.equal(w.laid, 1);
        const settled = w.calls;
        await w.advance(600000);
        assert.equal(w.calls, settled, 'and then it is quiet');
        assert.equal(w.laid, 1);
      } finally {
        w.stop();
      }
    });
  }
  // A request nobody answers is how a connection dies on a phone. Plain
  // `fetch` waits for it for ever: the ground under that tile waited with it,
  // six of them were all the places roaddrape.js has, and the TileJSON
  // unanswered was every road of the visit.
  for (const [what, brokenIs] of [
    ['the TileJSON', (url) => url.endsWith('/planet')],
    ['the tiles', (url) => !url.endsWith('/planet')],
  ]) {
    await check(`${kind}: ${what} never answered is given up on, and then the roads come by themselves`, async () => {
      const w = await outage(kind, brokenIs, { hang: true });
      try {
        await w.advance(PROMPT_SILENT_MS - 100);
        assert.equal(w.seen.size, 0, 'given up on too early for a slow line');
        await w.advance(200);
        assert.equal(w.seen.size, 10, 'still waiting');
        assert.equal(w.drawn(), 0);
        if (kind === 'drape') assert.equal(w.source.pending, 0, 'places still taken');
        w.up = true;
        await w.advance(60000);
        assert.equal(w.drawn(), 10);
        assert.ok(w.laid >= 1);
      } finally {
        w.stop();
      }
    });
  }
  await check(`${kind}: one dropped tile is back within two seconds`, async () => {
    let dropped = false;
    const w = await outage(kind, (url) => url.includes('/14/4/') && !dropped && (dropped = true));
    try {
      assert.equal(w.drawn(), 9);
      await w.advance(2000);
      assert.equal(w.drawn(), 10);
      assert.equal(w.laid, 1);
    } finally {
      w.stop();
    }
  });
}

// ---- The real service, on request.
if (process.argv.includes('--live')) {
  const PLACES = [
    ['Lagos', 6.6, 3.33], ['Nairobi', -1.32, 36.85], ['Ludhiana', 30.77, 75.93],
    ['São Paulo', -23.56, -46.65], ['Reykjavík', 64.13, -21.9],
  ];
  const template = await findRoadTiles();
  console.log(`\n${template}`);
  for (const [name, lat, lon] of PLACES) {
    const { z, x, y } = tileAt(lat, lon, SOURCE_MAX_ZOOM);
    const res = await fetch(template.replace('{z}', z).replace('{x}', x).replace('{y}', y));
    const data = new Uint8Array(await res.arrayBuffer());
    const began = performance.now();
    const roads = decodeRoads(data);
    const decodeMs = performance.now() - began;
    const ctx = recorder();
    const paint = performance.now();
    const cut = 2 ** (MAX_LEVEL - z);
    for (let dx = 0; dx < cut; dx += 1) {
      for (let dy = 0; dy < cut; dy += 1) drawRoads(ctx, roads, { level: MAX_LEVEL, x: x * cut + dx, y: y * cut + dy, size: 512 });
    }
    const paintMs = performance.now() - paint;
    const points = roads.groups.reduce((n, g) => n + g.lines.reduce((m, l) => m + l.xy.length / 2, 0), 0);
    // What is left of the decode in the page's own thread now that a worker
    // does it: taking the message apart and cutting it back into lines.
    const message = serialize(packRoads('drape', roads));
    const unpack = performance.now();
    unpackRoads('drape', deserialize(message));
    const unpackMs = performance.now() - unpack;
    console.log(`  ${name.padEnd(10)} ${z}/${x}/${y}  ${(data.length / 1024).toFixed(0).padStart(4)} kB unpacked`
      + `  ${String(roads.lines).padStart(4)} lines ${String(points).padStart(6)} points`
      + `  decode ${decodeMs.toFixed(1)} ms (in the page after a worker has done it: ${unpackMs.toFixed(1)} ms),`
      + ` walk ${cut * cut} canvases ${(paintMs).toFixed(1)} ms`);
    await new Promise((r) => setTimeout(r, 400));
  }
}

console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
