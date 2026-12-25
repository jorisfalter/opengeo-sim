#!/usr/bin/env node
// Streets on the ground: the arithmetic, without a browser.
//
//   npm run test:groundpaint           # seconds, no network
//   npm run test:groundpaint -- --live # and read real tiles at eight airports
//
// What is checked offline, each against something it could get wrong:
//   - which roads of a tile are painted: tunnels, ferries, footpaths and
//     roads under construction are not, an unpaved road is its own colour;
//   - where a road lands in the picture, at the vector tile's own level and
//     two levels below it — one wrong shift and every street on earth is
//     drawn beside its houses;
//   - the width: metres at the tile's latitude, never under a pixel, fainter
//     instead, and left out when it would be a fifth of one;
//   - the order, main roads over side streets;
//   - that a tile is fetched once however many pictures are painted from
//     it, that a failure is forgotten, and that a missing service is not
//     asked again for every tile;
//   - the boxes where nothing is painted: the fields this simulator starts
//     at are inside one, and the towns just across a border are not.
//
// `--live` is the measurement in docs/flight-view.md: the tile under each of
// eight ordinary airports on five continents, with bytes and what is in it.
// Eight requests and the TileJSON; it reads, it does not crawl.
import assert from 'node:assert/strict';
import { tileAt } from '../src/fly/vectortile.js';
import {
  COVERED_LEVEL, MAX_LEVEL, MIN_LEVEL, PHOTOGRAPHED, STYLES, TILE_PX, VECTOR_ZOOM,
  createStrokeSource, findPaintTiles, metresPerPixel, paintTile, photographed, sourceOf,
  strokesOf, tileMidLat, tileMidLon,
} from '../src/fly/groundpaint.js';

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

// ---- A vector tile written by hand: one `transportation` layer of lines.
const varint = (n, out) => { while (n >= 128) { out.push((n % 128) | 128); n = Math.floor(n / 128); } out.push(n); };
const zig = (n) => (n < 0 ? -2 * n - 1 : 2 * n);
const field = (num, wire, out) => varint(num * 8 + wire, out);
const bytesOf = (num, payload, out) => { field(num, 2, out); varint(payload.length, out); out.push(...payload); };
const str = (s) => [...new TextEncoder().encode(s)];
function lineGeometry(line) {
  const out = [];
  varint(1 | (1 << 3), out);
  varint(zig(line[0][0]), out); varint(zig(line[0][1]), out);
  varint(2 | ((line.length - 1) << 3), out);
  for (let i = 1; i < line.length; i += 1) {
    varint(zig(line[i][0] - line[i - 1][0]), out);
    varint(zig(line[i][1] - line[i - 1][1]), out);
  }
  return out;
}
/** rows: [{props: {class, brunnel?, surface?}, line: [[x, y], ...]}] */
function roadTile(rows, layerName = 'transportation') {
  const keys = [];
  const values = [];
  const index = (list, v) => { let i = list.indexOf(v); if (i < 0) { list.push(v); i = list.length - 1; } return i; };
  const features = rows.map(({ props, line }) => {
    const tags = [];
    for (const [k, v] of Object.entries(props)) { varint(index(keys, k), tags); varint(index(values, v), tags); }
    const f = [];
    bytesOf(2, tags, f);
    field(3, 0, f); varint(2, f);
    bytesOf(4, lineGeometry(line), f);
    return f;
  });
  const layer = [];
  bytesOf(1, str(layerName), layer);
  for (const f of features) bytesOf(2, f, layer);
  for (const k of keys) bytesOf(3, str(k), layer);
  for (const v of values) { const value = []; bytesOf(1, str(v), value); bytesOf(4, value, layer); }
  field(5, 0, layer); varint(4096, layer);
  const out = [];
  bytesOf(3, layer, out);
  return new Uint8Array(out);
}

/** Something that takes what a 2D context takes and remembers it. */
function recorder() {
  const strokes = [];
  let path = [];
  return {
    strokes,
    lineJoin: '', lineCap: '', strokeStyle: '', lineWidth: 0,
    beginPath() { path = []; },
    moveTo(x, y) { path.push([[x, y]]); },
    lineTo(x, y) { path[path.length - 1].push([x, y]); },
    stroke() { strokes.push({ style: this.strokeStyle, width: this.lineWidth, lines: path }); },
  };
}

const across = [[0, 2048], [4096, 2048]];
const tile = roadTile([
  { props: { class: 'minor' }, line: across },
  { props: { class: 'primary' }, line: [[2048, 0], [2048, 4096]] },
  { props: { class: 'minor', brunnel: 'tunnel' }, line: [[0, 100], [4096, 100]] },
  { props: { class: 'ferry' }, line: [[0, 200], [4096, 200]] },
  { props: { class: 'path' }, line: [[0, 300], [4096, 300]] },
  { props: { class: 'minor_construction' }, line: [[0, 400], [4096, 400]] },
  { props: { class: 'track', surface: 'unpaved' }, line: [[0, 500], [4096, 500]] },
  { props: { class: 'minor', surface: 'unpaved' }, line: [[0, 600], [4096, 600]] },
  { props: { class: 'rail' }, line: [[0, 3000], [4096, 3000]] },
  { props: { class: 'minor', brunnel: 'bridge' }, line: [[1024, 1024], [3072, 1024], [3072, 3072]] },
]);

await check('only roads and railways are painted: no tunnel, ferry, footpath or building site', () => {
  const groups = strokesOf(tile);
  const lines = Object.fromEntries(groups.map((g) => [g.key, g.lines.length]));
  assert.deepEqual(lines, { 'track:unpaved': 1, 'minor:unpaved': 1, minor: 2, primary: 1, rail: 1 });
  // And nothing at all from a tile that has no roads layer.
  assert.equal(strokesOf(roadTile([{ props: { class: 'minor' }, line: across }], 'waterway')).length, 0);
});

await check('painting order: tracks first, main roads over side streets, unpaved under paved', () => {
  const keys = strokesOf(tile).map((g) => g.key);
  assert.deepEqual(keys, ['track:unpaved', 'minor:unpaved', 'minor', 'primary', 'rail']);
  const widths = STYLES.filter((s) => s.key !== 'rail').map((s) => s.width);
  assert.deepEqual(widths, [...widths].sort((a, b) => a - b), 'STYLES is narrow to wide');
});

await check('an unpaved road is narrower and not the grey of asphalt', () => {
  const groups = strokesOf(tile);
  const paved = groups.find((g) => g.key === 'minor');
  const dirt = groups.find((g) => g.key === 'minor:unpaved');
  assert.ok(dirt.width < paved.width);
  assert.ok(dirt.colour[0] - dirt.colour[2] > 20, 'earth is redder than it is blue');
  assert.ok(Math.abs(paved.colour[0] - paved.colour[2]) < 6, 'asphalt is grey');
});

await check('sourceOf: the vector tile above an imagery tile, and where in it', () => {
  assert.deepEqual(sourceOf(14, 9000, 6000), { z: 14, x: 9000, y: 6000, span: 1, u0: 0, v0: 0 });
  // Level 16, the south-east of the sixteen under 9000/6000.
  assert.deepEqual(sourceOf(16, 36003, 24003), { z: 14, x: 9000, y: 6000, span: 4, u0: 0.75, v0: 0.75 });
  // Every level-16 tile under one vector tile names that tile.
  const seen = new Set();
  for (let dx = 0; dx < 4; dx += 1) {
    for (let dy = 0; dy < 4; dy += 1) {
      const s = sourceOf(16, 36000 + dx, 24000 + dy);
      seen.add(`${s.x}/${s.y}`);
    }
  }
  assert.deepEqual([...seen], ['9000/6000']);
});

await check('a road lands where it is: the same street at level 14 and at level 16', () => {
  const strokes = strokesOf(roadTile([{ props: { class: 'minor' }, line: across }]));
  // Level 14: the tile is the picture, the road crosses its middle.
  const whole = recorder();
  assert.equal(paintTile(whole, strokes, 14, 9000, 6000), 1);
  assert.deepEqual(whole.strokes[0].lines[0], [[0, TILE_PX / 2], [TILE_PX, TILE_PX / 2]]);
  // Level 16: v = 0.5 of the vector tile is the top edge of row 2 of 4.
  const top = recorder();
  assert.equal(paintTile(top, strokes, 16, 36001, 24002), 1);
  assert.deepEqual(top.strokes[0].lines[0], [[-TILE_PX, 0], [3 * TILE_PX, 0]]);
  // Row 1 has it on its bottom edge, so the two halves of the stroke meet.
  const bottom = recorder();
  assert.equal(paintTile(bottom, strokes, 16, 36001, 24001), 1);
  assert.equal(bottom.strokes[0].lines[0][0][1], TILE_PX);
  // Row 0 is 256 pixels from it and draws nothing.
  const far = recorder();
  assert.equal(paintTile(far, strokes, 16, 36001, 24000), 0);
  assert.equal(far.strokes.length, 0);
});

await check('width is metres on the ground at the tile\'s latitude', () => {
  const strokes = strokesOf(roadTile([{ props: { class: 'minor' }, line: across }]));
  const minor = STYLES.find((s) => s.key === 'minor').width;
  // On the equator at level 16 a pixel is 2.39 m.
  // Row 2 of the four under a vector tile is the one the street crosses.
  const yEquator = 2 ** 15 + 2;
  assert.ok(Math.abs(metresPerPixel(16, tileMidLat(16, yEquator)) - 2.389) < 0.01);
  const equator = recorder();
  paintTile(equator, strokes, 16, 0, yEquator);
  assert.ok(Math.abs(equator.strokes[0].width - minor / 2.389) < 0.02);
  // At 60 N the same street is twice as many pixels.
  const y60 = Math.floor(tileAt(60, 0, 16).y / 4) * 4 + 2;
  const north = recorder();
  paintTile(north, strokes, 16, 0, y60);
  assert.ok(Math.abs(north.strokes[0].width / equator.strokes[0].width - 2) < 0.02);
  assert.match(north.strokes[0].style, /,1\.00\)$/);
});

await check('narrower than a pixel is one pixel and fainter; a fifth of a pixel is nothing', () => {
  const strokes = strokesOf(roadTile([
    { props: { class: 'minor' }, line: across },
    { props: { class: 'track' }, line: [[0, 100], [4096, 100]] },
  ]));
  // Level 14 on the equator: 9.55 m a pixel. A 6 m street is 0.63 of one.
  const ctx = recorder();
  paintTile(ctx, strokes, 14, 0, 2 ** 13);
  const street = ctx.strokes.find((s) => s.style.startsWith('rgba(104'));
  assert.equal(street.width, 1);
  assert.match(street.style, /,0\.63\)$/);
  // The 3 m track is 0.31: still there, fainter still.
  assert.equal(ctx.strokes.length, 2);
  // Below the coarsest level nothing is painted at all.
  const coarse = recorder();
  assert.equal(paintTile(coarse, strokes, MIN_LEVEL - 1, 0, 2 ** 12), 0);
  assert.equal(coarse.strokes.length, 0);
  // And a group thinner than a fifth of a pixel is left out.
  const hair = recorder();
  assert.equal(paintTile(hair, [{ ...strokes[0], width: 1.5 }], 14, 0, 2 ** 13), 0);
});

await check('levels: painted from the vector tiles\' own level, never finer under a photograph', () => {
  assert.equal(MIN_LEVEL, VECTOR_ZOOM);
  assert.ok(MAX_LEVEL > COVERED_LEVEL && COVERED_LEVEL > MIN_LEVEL);
});

const fakeFetch = (log, { tilejson = true, status = 200 } = {}) => async (url) => {
  log.push(url);
  if (url.endsWith('/planet')) {
    if (!tilejson) return { ok: false, status: 503 };
    return { ok: true, status: 200, json: async () => ({ tiles: ['https://example.test/v1/{z}/{x}/{y}.pbf'] }) };
  }
  return { ok: status === 200, status, arrayBuffer: async () => tile.buffer.slice(0) };
};

await check('one request per vector tile, however many pictures are painted from it', async () => {
  const log = [];
  const source = createStrokeSource({ fetchImpl: fakeFetch(log) });
  const all = await Promise.all(Array.from({ length: 16 }, () => source.strokes(14, 9000, 6000)));
  assert.ok(all.every((s) => s === all[0]) && all[0].length === 5);
  assert.deepEqual(log, ['https://tiles.openfreemap.org/planet', 'https://example.test/v1/14/9000/6000.pbf']);
  await source.strokes(14, 9001, 6000);
  assert.equal(log.length, 3, 'the TileJSON is read once');
  assert.equal(source.stats.fetched, 2);
});

await check('the sea is empty, a failure is asked again, the oldest tile goes first', async () => {
  const sea = createStrokeSource({ fetchImpl: fakeFetch([], { status: 404 }), template: 't/{z}/{x}/{y}' });
  assert.deepEqual(await sea.strokes(14, 1, 1), []);

  const log = [];
  let status = 500;
  const flaky = createStrokeSource({
    template: 't/{z}/{x}/{y}',
    fetchImpl: async (url) => { log.push(url); return { ok: status === 200, status, arrayBuffer: async () => tile.buffer.slice(0) }; },
  });
  await assert.rejects(flaky.strokes(14, 5, 5), /HTTP 500/);
  status = 200;
  assert.equal((await flaky.strokes(14, 5, 5)).length, 5);
  assert.equal(log.length, 2);

  const small = createStrokeSource({ template: 't/{z}/{x}/{y}', keep: 2, fetchImpl: fakeFetch(log) });
  log.length = 0;
  await small.strokes(14, 1, 1);
  await small.strokes(14, 2, 1);
  await small.strokes(14, 1, 1); // used again: now the newest
  await small.strokes(14, 3, 1); // pushes 2 out, not 1
  await small.strokes(14, 1, 1);
  assert.equal(log.length, 3);
  await small.strokes(14, 2, 1);
  assert.equal(log.length, 4);
});

await check('a service that cannot be found is left alone for a minute', async () => {
  const log = [];
  let clock = 0;
  const source = createStrokeSource({ fetchImpl: fakeFetch(log, { tilejson: false }), now: () => clock });
  await assert.rejects(source.strokes(14, 1, 1), /TileJSON HTTP 503/);
  await assert.rejects(source.strokes(14, 2, 1), /not reachable/);
  await assert.rejects(source.strokes(14, 3, 1), /not reachable/);
  assert.equal(log.length, 1, 'asked once, not once per tile');
  clock = 61000;
  await assert.rejects(source.strokes(14, 4, 1), /TileJSON HTTP 503/);
  assert.equal(log.length, 2);
  // And a TileJSON without a template is an error, not a URL called undefined.
  await assert.rejects(findPaintTiles(async () => ({ ok: true, json: async () => ({}) })), /no tile URL/);
});

await check('tile middles: the tile a point is in has its middle near that point', () => {
  for (const [lat, lon] of [[-21.13, -47.77], [50.43, -104.66], [39.7, 66.98], [-8.76, 116.28]]) {
    const t = tileAt(lat, lon, 16);
    assert.ok(Math.abs(tileMidLat(16, t.y) - lat) < 0.004);
    assert.ok(Math.abs(tileMidLon(16, t.x) - lon) < 0.004);
  }
});

await check('nothing is painted under a certain photograph, and the neighbours keep their streets', () => {
  const inside = {
    'Chambéry': [45.64, 5.88], 'Courchevel': [45.40, 6.63], 'Geneva': [46.24, 6.11], 'Megève': [45.82, 6.65],
    'Le Bourget': [48.97, 2.44], 'Los Angeles': [33.94, -118.41], 'San Francisco': [37.62, -122.38],
    'Jackson Hole': [43.61, -110.74], 'Telluride': [37.95, -107.91], 'Mountain Air': [35.87, -82.34],
    'JFK': [40.64, -73.78],
  };
  for (const [name, [lat, lon]] of Object.entries(inside)) assert.ok(photographed(lat, lon), name);
  const outside = {
    // No open aerial photograph, or none that is certain.
    'Heathrow': [51.47, -0.45], 'London City': [51.50, 0.05], 'Lydd': [50.96, 0.94], 'Charleroi': [50.46, 4.45],
    'Luxembourg': [49.63, 6.21], 'Andorra la Vella': [42.51, 1.52], 'Monaco': [43.73, 7.42],
    'Turin': [45.20, 7.65], 'Hamburg': [53.63, 9.99], 'Frankfurt': [50.03, 8.56], 'Ljubljana': [46.22, 14.46],
    'Toronto': [43.68, -79.63], 'Windsor, Ontario': [42.28, -82.96], 'Pelee Island': [41.78, -82.66],
    'Vancouver': [49.19, -123.18], 'Victoria': [48.65, -123.43], 'Tijuana': [32.54, -116.97],
    'Ciudad Juárez': [31.64, -106.43], 'Nuevo Laredo': [27.44, -99.57], 'Nassau': [25.04, -77.47],
    // And the eight the measurement was taken at.
    'Ribeirão Preto': [-21.13, -47.77], 'Mombasa': [-4.03, 39.59], 'Coimbatore': [11.03, 77.04],
    'Townsville': [-19.25, 146.77], 'Regina': [50.43, -104.66], 'Samarkand': [39.70, 66.98],
    'Lombok': [-8.76, 116.28], 'Djerba': [33.87, 10.78],
  };
  for (const [name, [lat, lon]] of Object.entries(outside)) assert.ok(!photographed(lat, lon), name);
  for (const [south, west, north, east] of PHOTOGRAPHED) assert.ok(south < north && west < east);
});

if (process.argv.includes('--live')) {
  const places = {
    'SBRP Ribeirão Preto': [-21.134, -47.774], 'HKMO Mombasa': [-4.035, 39.594],
    'VOCB Coimbatore': [11.03, 77.043], 'YBTL Townsville': [-19.253, 146.767],
    'CYQR Regina': [50.432, -104.661], 'UTSS Samarkand': [39.702, 66.981],
    'WADL Lombok': [-8.76, 116.278], 'DTTJ Djerba': [33.874, 10.777],
  };
  console.log('\nlive, the zoom-14 tile under each field:');
  try {
    const template = await findPaintTiles();
    for (const [name, [lat, lon]] of Object.entries(places)) {
      const t = tileAt(lat, lon, VECTOR_ZOOM);
      const url = template.replace('{z}', VECTOR_ZOOM).replace('{x}', t.x).replace('{y}', t.y);
      // Asked for uncompressed so that the length is what is in the tile;
      // the browser gets it gzipped, at a half to a third of this.
      const res = await fetch(url);
      const bytes = new Uint8Array(await res.arrayBuffer());
      const started = performance.now();
      const groups = strokesOf(bytes);
      const ms = performance.now() - started;
      const lines = groups.reduce((n, g) => n + g.lines.length, 0);
      const ctx = recorder();
      paintTile(ctx, groups, VECTOR_ZOOM, t.x, t.y);
      console.log(`  ${name.padEnd(22)} ${String(bytes.length).padStart(6)} B decoded  ${String(lines).padStart(4)} lines`
        + `  ${ms.toFixed(1).padStart(5)} ms  ${groups.map((g) => `${g.key} ${g.lines.length}`).join(', ')}`);
      if (!lines) { failures += 1; console.log('FAIL  no roads in the tile under an airport'); }
    }
  } catch (error) {
    failures += 1;
    console.log(`FAIL  live: ${error.message}`);
  }
}

console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
