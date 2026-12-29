// Trains on the railways: where they are, that they keep to their side, and
// that one drives on over the edge of a tile and round the hour.
//   node scripts/test-trains.mjs [tile.pbf z/x/y]
// Run by scripts/test-cars.mjs as well, which is in `npm run test:veld`.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  PITCH_M, ROUND_M, SLOTS, TRAINS_ROUND, TRAIN_FLOATS, TRAIN_SPEED, carriageAt, railPieces, trainOf, trainPlaces, trainsAt,
} from '../src/fly/traintiles.js';
import { TRAIN_PLACE, TRAIN_VS, trainShape } from '../src/fly/trains.js';

// ---- A vector tile written by hand.
const varint = (n, out) => { while (n >= 128) { out.push((n % 128) | 128); n = Math.floor(n / 128); } out.push(n); };
const zig = (n) => (n < 0 ? -2 * n - 1 : 2 * n);
const field = (num, wire, out) => varint(num * 8 + wire, out);
const bytesOf = (num, payload, out) => { field(num, 2, out); varint(payload.length, out); out.push(...payload); };
const str = (s) => [...new TextEncoder().encode(s)];
function tile(features) {
  const keys = [];
  const values = [];
  const index = (list, v) => { if (!list.includes(v)) list.push(v); return list.indexOf(v); };
  const layer = [];
  bytesOf(1, str('transportation'), layer);
  for (const { props, line } of features) {
    const tags = [];
    for (const [k, v] of Object.entries(props)) { varint(index(keys, k), tags); varint(index(values, v), tags); }
    const geometry = [];
    varint(1 | (1 << 3), geometry);
    varint(zig(line[0][0]), geometry); varint(zig(line[0][1]), geometry);
    varint(2 | ((line.length - 1) << 3), geometry);
    line.slice(1).forEach(([px, py], i) => { varint(zig(px - line[i][0]), geometry); varint(zig(py - line[i][1]), geometry); });
    const f = [];
    bytesOf(2, tags, f);
    field(3, 0, f); varint(2, f);
    bytesOf(4, geometry, f);
    bytesOf(2, f, layer);
  }
  for (const k of keys) bytesOf(3, str(k), layer);
  for (const v of values) { const value = []; bytesOf(1, str(String(v)), value); bytesOf(4, value, layer); }
  field(5, 0, layer); varint(4096, layer);
  const out = [];
  bytesOf(3, layer, out);
  return new Uint8Array(out);
}

// ---- The hour, and the round.
assert.ok(trainsAt(3) > 0.15 && trainsAt(3) < 0.3 && trainsAt(12) > 0.75 && trainsAt(12) <= 0.8 && Math.abs(trainsAt(27) - trainsAt(3)) < 1e-9);
assert.equal(ROUND_M, 3600 * TRAIN_SPEED, 'once round in the hour the clock takes');
assert.ok(Math.abs(PITCH_M * SLOTS * TRAINS_ROUND - ROUND_M) < 1e-6 && PITCH_M > 24 && PITCH_M < 30);
for (let q = 0; q < TRAINS_ROUND; q += 1) {
  const { goods, cars } = trainOf(q, 4);
  assert.ok(goods ? cars >= 14 && cars <= 28 : cars >= 3 && cars <= 10, `train ${q}: ${cars} carriages`);
}

// ---- The shader says what traintiles.js says.
for (const n of [TRAIN_SPEED, PITCH_M, SLOTS, SLOTS * TRAINS_ROUND]) assert.ok(TRAIN_VS.includes(n.toFixed(4)), `${n} in the shader`);
assert.equal(TRAIN_PLACE.reduce((sum, [, size]) => sum + size, 0), TRAIN_FLOATS);
const mesh = trainShape();
assert.equal(mesh.vertices.length % 7, 0);
assert.ok(Math.max(...mesh.indices) < mesh.vertices.length / 7 && mesh.indices.length % 3 === 0);

// ---- Two tiles side by side at 52° north, about 3 km each. A line of four
// tracks 5 m apart runs through both, a little off east; a single track runs
// north; a tunnel, a siding and a tram are there to be left out.
const Z = 13;
const [X, Y] = [4212, 2702];
const UNIT = (40075016.686 * Math.cos((52.1 * Math.PI) / 180)) / 2 ** Z / 4096; // metres to a tile unit
const lane = Math.round(5 / UNIT);
// The line in the numbers of the tile `dx` to the east: the same slope, carried on.
const through = (dx, row) => [-64, 2100, 4160].map((px) => [px, 1000 + row * lane + Math.round((px + dx * 4096) / 16)]);
const tileAtX = (dx) => tile([
  // The same four tracks in both tiles, each cut where the tile's margin ends.
  ...[0, 1, 2, 3].map((row) => ({ props: { class: 'rail', subclass: 'rail' }, line: through(dx, row) })),
  { props: { class: 'rail', subclass: 'rail' }, line: [[3000, 4160], [3000, 2600], [3000, 1600]] },
  { props: { class: 'rail', subclass: 'rail', brunnel: 'tunnel' }, line: [[100, 3000], [2000, 3000]] },
  { props: { class: 'rail', subclass: 'rail', service: 'yard' }, line: [[100, 3300], [2000, 3300]] },
  { props: { class: 'transit', subclass: 'tram' }, line: [[100, 3600], [2000, 3600]] },
  { props: { class: 'rail', subclass: 'funicular' }, line: [[100, 3800], [2000, 3800]] },
]);
const tiles = [0, 1].map((dx) => railPieces(tileAtX(dx), Z, X + dx, Y));
const [west, east] = tiles;
const total = (t) => t.tracks.reduce((a, b) => a + b, 0);
// 4 tracks × 3.0 km + (in each tile) a single one of 1.9 km, tunnel, siding, tram and funicular left out.
const across = 4096 * UNIT / 1000;
for (const t of tiles) {
  assert.ok(Math.abs(total(t) - (4 * across * Math.hypot(1, 1 / 16) + (2496 * UNIT) / 1000)) < 0.15, `${total(t).toFixed(2)} km of track`);
  // The two in the middle stay empty; the outer two carry the trains.
  assert.ok(Math.abs(t.tracks[3] - 2 * across) < 0.2 && Math.abs(t.tracks[1] - across) < 0.1 && Math.abs(t.tracks[2] - across) < 0.1, `${t.tracks.map((v) => v.toFixed(2))}`);
  assert.ok(Math.abs(t.tracks[0] - (2496 * UNIT) / 1000) < 0.2, 'the single track');
}

// Where every carriage is, in metres east of the western tile's edge and north of 52.05°.
const metres = (lat, lon) => [(lon - ((X / 2 ** Z) * 360 - 180)) * 111320 * Math.cos((lat * Math.PI) / 180), (lat - 52.05) * 111320];
function carriages(seconds, share = 1) {
  const out = new Map();
  tiles.forEach((t, which) => {
    const local = new Float64Array((t.points.length / 2) * 3);
    for (let i = 0; i < t.points.length / 2; i += 1) local.set([...metres(t.points[i * 2], t.points[i * 2 + 1]), 0], i * 3);
    const { data, count } = trainPlaces(t, local, 100000);
    for (let i = 0; i < count; i += 1) {
      const p = data.subarray(i * TRAIN_FLOATS, (i + 1) * TRAIN_FLOATS);
      const run = [...p.subarray(6, 11)];
      const seen = carriageAt(run, seconds, share);
      if (!seen) continue;
      // Each tile has a single track of its own, 3 km from the other's.
      const key = `${run[4] % 3 ? 'line' : `single ${which}`}/${run[4]}/${seen.q}/${seen.j}`;
      assert.ok(!out.has(key), `carriage ${key} is drawn once, not in both tiles or twice on a join (t=${seconds})`);
      out.set(key, { ...seen, way: run[3], kind: run[4] % 3, x: p[0] + (p[3] - p[0]) * seen.t, y: p[1] + (p[4] - p[1]) * seen.t, tile: which });
    }
  });
  return out;
}

// Where the single track begins and ends, north of that line.
const single = [Infinity, -Infinity];
west.runs.forEach((seed, i) => {
  if (i % 4 !== 3 || seed % 3) return;
  for (const at of [i - 3, i - 1]) {
    const [, north] = metres(west.points[at], west.points[at + 1]);
    single[0] = Math.min(single[0], north);
    single[1] = Math.max(single[1], north);
  }
});
let watched = 0;
let crossed = 0;
let alone = 0;
const kinds = new Set();
const north = { 1: [], 2: [] };
for (let t = 0; t < 3600; t += 1.5) {
  const now = carriages(t);
  if (!now.size) continue;
  const later = carriages(t + 0.5);
  const byTrain = new Map();
  for (const [key, c] of now) {
    kinds.add(c.kind);
    const next = later.get(key);
    const edge = c.kind === 0 ? c.y < single[0] + 60 || c.y > single[1] - 60 : c.x < 60 || c.x > 2 * across * 1000 - 60;
    if (!next) { assert.ok(edge, `carriage ${key} at ${c.x.toFixed(0)}, ${c.y.toFixed(0)} is gone half a second on (t=${t})`); continue; }
    const [dx, dy] = [next.x - c.x, next.y - c.y];
    // Up to 8 % more than the axis speed on a track off its axis, and the latitude band's few per cent.
    assert.ok(Math.abs(Math.hypot(dx, dy) - 16) < 1.6, `half a second is ${Math.hypot(dx, dy).toFixed(2)} m, over the joins and the tile edge as well`);
    if (c.kind === 0) { assert.ok(dy < 0, 'the single track is driven one way'); alone += 1; }
    // Keeping right: the southern track of the two goes east, the northern one west.
    else {
      assert.ok(c.kind === 2 ? dx > 0 : dx < 0, `track ${c.kind} goes ${dx > 0 ? 'east' : 'west'}`);
      north[c.kind].push(c.y + c.x / 16);
    }
    if (next.tile !== c.tile) crossed += 1;
    watched += 1;
    const id = key.slice(0, key.lastIndexOf('/'));
    if (!byTrain.has(id)) byTrain.set(id, []);
    byTrain.get(id).push(c);
  }
  // A train is coupled: carriage to carriage one pitch, also where it lies over the tile edge.
  for (const [id, list] of byTrain) {
    list.sort((a, b) => a.j - b.j);
    for (let i = 1; i < list.length; i += 1) {
      if (list[i].j !== list[i - 1].j + 1) {
        // Only a train half in view misses carriages, and those at one end.
        assert.ok(list[i - 1].kind !== 0, `train ${id} has a hole after carriage ${list[i - 1].j} (t=${t})`);
        continue;
      }
      const gap = Math.hypot(list[i].x - list[i - 1].x, list[i].y - list[i - 1].y);
      assert.ok(Math.abs(gap - PITCH_M) < 2.7, `carriages ${gap.toFixed(2)} m apart`);
    }
    assert.equal(list.filter((c) => c.front).length <= 1 && list.filter((c) => c.back).length <= 1, true);
  }
}
const mean = (list) => list.reduce((sum, v) => sum + v, 0) / list.length;
assert.ok(Math.abs(mean(north[1]) - mean(north[2]) - 15) < 2, `the outer tracks are ${(mean(north[1]) - mean(north[2])).toFixed(1)} m apart, eastbound to the south`);
assert.ok(watched > 5000 && crossed > 20 && alone > 50 && kinds.size === 3, `${watched} carriage steps, ${crossed} over the tile edge, ${alone} on the single track`);

// The hour goes round and no train jumps.
{
  const [before, after] = [carriages(3599.75), carriages(3600.25)];
  for (const [key, c] of before) {
    const next = after.get(key);
    if (next) assert.ok(Math.abs(Math.hypot(next.x - c.x, next.y - c.y) - 16) < 1.6, 'over the hour');
  }
  const t = [...Array(3600).keys()].find((s) => carriages(s).size > 12);
  const [a, b] = [carriages(t), carriages(t + 3600)];
  assert.equal(a.size, b.size);
  for (const [key, c] of a) assert.ok(Math.abs(b.get(key).x - c.x) < 0.05, 'the same hour again');
}

// At night fewer run, and never more than there are slots.
{
  const count = (share) => { let n = 0; for (let t = 0; t < 3600; t += 20) n += carriages(t, share).size; return n; };
  const [all, some] = [count(1), count(0.2)];
  assert.ok(some < all * 0.6 && some >= 0, `${some} of ${all} at night`);
}

// A cap is kept.
{
  const local = new Float64Array((west.points.length / 2) * 3);
  assert.equal(trainPlaces(west, local, 50).count, 50);
  assert.equal(trainPlaces({ runs: new Float32Array(0) }, local, 50).count, 0);
}

if (process.argv[2] && process.argv[1].endsWith('test-trains.mjs')) {
  const [z, x, y] = process.argv[3].split('/').map(Number);
  const t0 = performance.now();
  const read = railPieces(new Uint8Array(await readFile(process.argv[2])), z, x, y);
  const ms = performance.now() - t0;
  const places = trainPlaces(read, new Float64Array((read.points.length / 2) * 3), 1e6).count;
  console.log({ km: +read.km.toFixed(1), 'single, left, right, empty': read.tracks.map((v) => +v.toFixed(1)), pieces: read.runs.length / 4, places, ms: +ms.toFixed(1) });
}
console.log('Trains: alles goed.');
