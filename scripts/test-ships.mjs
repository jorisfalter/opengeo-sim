// Ships: that they are on the water, sail on evenly, and are as many as there are.
//   node scripts/test-ships.mjs           no network
//   node scripts/test-ships.mjs --live    real tiles as well
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { shipMesh } from '../src/fly/shipmesh.js';
import {
  CELLS, KIND, NO_WAY, WAY_STEP, bend, createShipLoader, densityOf, hash, levelOf, planShips, sail, shareOf, shipsOf, waterMask,
} from '../src/fly/shiptracks.js';
import { tileAt, tileBounds } from '../src/fly/vectortile.js';

// A vector tile written by hand: just enough of one.
const varint = (n) => { const out = []; let v = n; while (v > 127) { out.push((v % 128) + 128); v = Math.floor(v / 128); } return [...out, v]; };
const field = (n, bytes) => [...varint(n * 8 + 2), ...varint(bytes.length), ...bytes];
const text = (s) => [...new TextEncoder().encode(s)];
const zig = (n) => (n < 0 ? -n * 2 - 1 : n * 2);
function draw(paths, closed) {
  const out = [];
  let [px, py] = [0, 0];
  for (const path of paths) {
    path.forEach(([x, y], i) => {
      if (i === 0) out.push(9);
      if (i === 1) out.push(...varint((path.length - 1) * 8 + 2));
      out.push(...varint(zig(x - px)), ...varint(zig(y - py)));
      [px, py] = [x, y];
    });
    if (closed) out.push(15);
  }
  return out;
}
const layer = (name, type, klass, paths) => field(3, [
  ...field(1, text(name)),
  ...field(2, [...field(2, [0, 0]), 24, type, ...field(4, draw(paths, type === 3))]),
  ...field(3, text('class')), ...field(4, field(1, text(klass))), 40, ...varint(4096), 120, 2,
]);

const X = 521;
const Y = 341;
const [south, west, north, east] = tileBounds(10, X, Y);
const metres = (40075016.686 * Math.cos((((south + north) / 2) * Math.PI) / 180)) / 1024;
const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

// Water in the western half, with an island in it.
const half = new Uint8Array(layer('water', 3, 'ocean', [box(-64, -64, 2048, 4160), box(800, 1000, 1200, 1400).reverse()]));
const mask = waterMask(half);
const wetShare = mask.reduce((a, b) => a + b, 0) / mask.length;
assert.ok(Math.abs(wetShare - (0.5 - (400 * 400) / 4096 ** 2)) < 0.002, `half the tile is wet, less an island: ${wetShare}`);

const full = 15 * 16;
const uv = (lat, lon) => {
  const m = (v) => Math.asinh(Math.tan((v * Math.PI) / 180));
  return [((lon - west) / (east - west)) * 512, ((m(north) - m(lat)) / (m(north) - m(south))) * 512];
};
let afloat = 0;
for (let k = 0; k < 40; k += 1) {
  // The same tile under other lanes: a shift of the grid is another draw.
  for (const ship of shipsOf(half, X, Y, (cx, cy) => full + ((cx + cy + k) % 15))) {
    afloat += 1;
    const [la, lo, lb, le] = ship.line;
    const [a, b] = [uv(la, lo), uv(lb, le)];
    for (let t = 0; t <= 1; t += 0.02) {
      const [u, v] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t].map((n) => Math.min(511, Math.max(0, Math.floor(n))));
      assert.equal(mask[v * 512 + u], 1, 'a ship on land');
    }
  }
}
assert.ok(afloat > 20, `${afloat} ships on half a tile, forty times`);

// Freighters keep to the lane, within the ten degrees they are given.
const open = new Uint8Array(layer('water', 3, 'ocean', [box(-64, -64, 4160, 4160)]));
let [seen, expected] = [0, 0];
for (let x = X; x < X + 60; x += 1) {
  for (const { kind, line } of shipsOf(open, x, Y, () => full + 3)) {
    seen += 1;
    if (kind !== KIND.cargo) continue;
    const bearing = (Math.atan2((line[3] - line[1]) * Math.cos((line[0] * Math.PI) / 180), line[2] - line[0]) * 180) / Math.PI;
    const off = Math.abs(((((bearing - 3 * WAY_STEP) % 180) + 270) % 180) - 90);
    assert.ok(off < 5.5, `a freighter ${off} degrees off its lane`);
  }
  expected += densityOf(15) * (metres / 1000) ** 2;
}
assert.ok(Math.abs(seen / expected - 1) < 0.25, `${seen} ships where ${Math.round(expected)} belong`);
assert.deepEqual(shipsOf(open, X, Y, () => full + NO_WAY), shipsOf(open, X, Y, () => full + NO_WAY), 'the same ships for everybody');
assert.equal(shipsOf(open, X, Y, () => 0).length, 0, 'none where none were heard');

// A short ferry line goes to and fro, one that leaves the tile sails through.
const near = Math.round((4000 / metres) * 4096);
const ferries = shipsOf(new Uint8Array(layer('transportation', 2, 'ferry', [[[500, 500], [500 + near, 500]], [[-900, 2000], [5000, 2000]]])), X, Y, () => 0);
const shuttle = ferries.filter((s) => s.shuttle);
assert.equal(shuttle.length, 1);
const through = ferries.filter((s) => !s.shuttle);
assert.ok(through.length >= 1);
for (const s of through) assert.ok(Math.max(s.line[1], s.line.at(-1)) <= east + 1e-6, 'cut at the edge of the tile');

// A wake has as much room as there is water beside the ship, no more.
const canal = new Uint8Array([
  ...layer('water', 3, 'river', [box(-64, 2000 - Math.round((200 / metres) * 4096), 4160, 2000 + Math.round((200 / metres) * 4096))]),
  ...layer('transportation', 2, 'ferry', [[[-900, 2000], [5000, 2000]]]),
]);
const canals = shipsOf(canal, X, Y, () => 0);
assert.ok(canals.length && canals.every((s) => s.room.length > 20 && s.room.every((m) => m >= 125 && m <= 225)), 'the banks of a canal');
assert.ok(shipsOf(open, X, Y, () => full + 3).every((s) => s.room.every((m) => m === 500)), 'and none at sea');

// At the quay a ferry lies against it, and its wake is no longer than its trip.
for (let t = 0; t < 9000; t += 5) {
  const { s, run } = sail(shuttle[0], 4000, t);
  assert.ok(s >= shuttle[0].length / 2 - 1e-6 && s <= 4000 - shuttle[0].length / 2 + 1e-6, 'a ferry up the quay');
  assert.ok(run >= 0 && run <= 4000 - shuttle[0].length + 1e-6);
}

// A long straight line follows the round sea: a chord of 39 km is 30 m under it.
const bent = bend([51, 1, 51, 1.55]);
assert.deepEqual([bent[0], bent[1], bent.at(-2), bent.at(-1)], [51, 1, 51, 1.55]);
for (let k = 2; k < bent.length; k += 2) assert.ok(111320 * Math.cos((51 * Math.PI) / 180) * (bent[k + 1] - bent[k - 1]) <= 2001);

// Even, without a jump, but for a lane's end; there it has faded out.
for (const [ship, total] of [[shuttle[0], 4000], [through[0], 9000]]) {
  let last = sail(ship, total, 0);
  for (let t = 0.5; t < 9000; t += 0.5) {
    const now = sail(ship, total, t);
    assert.ok(now.s >= 0 && now.s <= total);
    if (Math.abs(now.s - last.s) > ship.speed * 0.5 + 1e-6) assert.ok(!ship.shuttle && now.seen < 0.05 && last.seen < 0.05, 'a jump in sight');
    last = now;
  }
}

// The grid that is published: whole, and as many ships as there are.
const DIR = new URL('../public/fly/ships/', import.meta.url);
const files = await readdir(DIR);
assert.equal(files.length, 162);
let [atSea, bytes] = [0, 0];
const grids = new Map();
for (const name of files) {
  const packed = await readFile(new URL(name, DIR));
  bytes += packed.length;
  const cells = gunzipSync(packed);
  assert.equal(cells.length, CELLS * CELLS);
  grids.set(name, cells);
  const row = Number(name.split('_')[0]);
  cells.forEach((byte, i) => {
    if (byte) atSea += densityOf(byte >> 4) * 123.9 * Math.cos(((90 - row * 20 - Math.floor(i / CELLS) / 10) * Math.PI) / 180);
  });
}
assert.ok(atSea > 60000 && atSea < 80000, `${Math.round(atSea)} ships at sea`);
const level = (lat, lon) => {
  const [r, c] = [Math.floor((90 - lat) * 10), Math.floor((lon + 180) * 10)];
  const byte = grids.get(`${Math.floor(r / CELLS)}_${Math.floor(c / CELLS)}.bin`)[(r % CELLS) * CELLS + (c % CELLS)];
  return [byte >> 4, (byte & 15) * WAY_STEP];
};
assert.ok(level(51.05, 1.45)[0] >= 12, 'the Strait of Dover is full');
assert.ok(Math.abs(level(51.05, 1.45)[1] - 36) <= 24, 'and runs north-east');
assert.ok(Math.abs(level(35.95, -5.5)[1] - 75) <= 24, 'Gibraltar runs east');
for (const [lat, lon] of [[-40, -120], [46, 8], [32.9, -97], [25, 5]]) assert.equal(level(lat, lon)[0], 0, `ships at ${lat}, ${lon}`);
for (let n = 2; n < 16; n += 1) assert.equal(levelOf(shareOf(n)), n);

// Tiles round a point, over the date line too.
const cells = planShips(-17, 179.99, 22000, 9);
assert.equal(cells[0].distance, 0);
assert.ok(cells.some((c) => c.x < 5) && cells.some((c) => c.x > 1018) && cells.every((c) => c.distance <= 22000));
assert.ok(hash(1, 2, 3) !== hash(1, 3, 2));

const mesh = shipMesh();
assert.ok(Math.max(...mesh.indices) < mesh.vertices.length / 8 && mesh.vertices.every(Number.isFinite));
for (let i = 0; i < mesh.indices.length; i += 3) {
  // Every face turned outwards, or the light falls on the wrong side.
  const [a, b, c] = [0, 1, 2].map((k) => mesh.vertices.subarray(mesh.indices[i + k] * 8, mesh.indices[i + k] * 8 + 8));
  if (a[6] > 4) continue;
  const [p, q] = [[0, 1, 2].map((k) => b[k] - a[k]), [0, 1, 2].map((k) => c[k] - a[k])];
  const n = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  assert.ok(n[0] * a[3] + n[1] * a[4] + n[2] * a[5] > 0, 'a face inside out');
}
console.log(`${files.length} grid files, ${(bytes / 1e6).toFixed(2)} MB, ${Math.round(atSea)} ships at sea; ${mesh.indices.length / 3} triangles for three kinds of ship`);

if (process.argv.includes('--live')) {
  let got = 0;
  const loader = createShipLoader({
    fetchImpl: async (url, options) => {
      if (url.startsWith('file:')) return new Response(await readFile(new URL(url)));
      const res = await fetch(url, options);
      const body = await res.arrayBuffer();
      got += body.byteLength;
      return new Response(res.status === 204 ? null : body, { status: res.status });
    },
  });
  for (const [name, lat, lon] of [
    ['Strait of Dover', 51.0, 1.5], ['Rotterdam', 51.95, 4.1], ['IJmuiden', 52.46, 4.5], ['Amsterdam', 52.39, 4.9], ['Hong Kong', 22.29, 114.15],
    ['Singapore', 1.2, 103.85], ['Piraeus', 37.9, 23.55], ['Istanbul', 41.1, 29.05], ['San Francisco', 37.8, -122.4], ['Los Angeles', 33.7, -118.2],
    ['Baltic', 55, 14], ['mid-Atlantic', 45, -30], ['South Pacific', -40, -120], ['Alps', 46, 7.5], ['Dallas', 32.9, -97],
  ]) {
    got = 0;
    const began = performance.now();
    const ships = await loader.load({ ...tileAt(lat, lon, 10), base: DIR.href });
    const of = (kind) => ships.filter((s) => s.kind === kind).length;
    console.log(`${name.padEnd(16)} ${String(of(0)).padStart(3)} freighters ${String(of(1)).padStart(3)} ferries ${String(of(2)).padStart(3)} small  ${Math.round(got / 1024)} kB, ${Math.round(performance.now() - began)} ms`);
  }
}
console.log('Alles goed.');
