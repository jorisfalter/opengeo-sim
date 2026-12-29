// Cars on the roads: how busy, which side, and that they drive on evenly.
//   node scripts/test-cars.mjs [tile.pbf]
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PLACE_FLOATS, busyAt, carPlaces, drivesLeft, roadPieces } from '../src/fly/cartiles.js';

assert.ok(busyAt(3) < 0.12 && busyAt(8) > 0.85 && busyAt(17.5) > 0.85 && busyAt(12) > 0.5 && busyAt(12) < 0.8);
assert.ok(Math.abs(busyAt(27) - busyAt(3)) < 1e-9);
assert.ok(drivesLeft(51.5, -0.1) && drivesLeft(35.7, 139.7) && drivesLeft(-33.9, 151.2));
assert.ok(!drivesLeft(50.45, 4.45) && !drivesLeft(48.9, 2.3) && !drivesLeft(40.7, -74));

// One straight motorway of a kilometre in pieces of 90 m, one way.
const n = 12;
const roads = { starts: new Uint32Array([0, n]), kinds: new Uint8Array([0]), oneway: new Int8Array([1]) };
const local = new Float64Array(n * 3);
for (let i = 0; i < n; i += 1) local[i * 3 + 1] = i * 90;
const { data, count } = carPlaces(roads, local, 1000);
// What the vertex shader does with a place, in the same words.
const roll = (k, seed) => { const x = Math.sin(k * 12.9898 + seed * 78.233) * 43758.5453; return x - Math.floor(x); };
const seen = (t) => {
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const [, y0, , , y1, , along, k, gap, speed, seed] = data.subarray(i * PLACE_FLOATS).filter((_, j) => j < 11);
    const went = t * speed;
    const car = Math.floor((along - went) / gap) + k;
    const s = (car + roll(car, seed) * 0.8) * gap + went - along;
    if (s >= 0 && s < y1 - y0) out.push([car, y0 + s]);
  }
  return new Map(out);
};
const now = seen(100);
const later = seen(100.5);
assert.ok(now.size >= 8 && now.size <= 14, `${now.size} cars on a kilometre`);
let both = 0;
for (const [car, y] of now) {
  if (!later.has(car)) { assert.ok(y > 990 - 16, 'only off the far end does one go'); continue; }
  both += 1;
  assert.ok(Math.abs(later.get(car) - y - 15) < 0.01, 'half a second at thirty metres a second, over the joins as well');
}
assert.ok(both >= 7);

if (process.argv[2]) {
  const [z, x, y] = process.argv[3].split('/').map(Number);
  const read = roadPieces(new Uint8Array(await readFile(process.argv[2])), z, x, y);
  const kinds = [0, 0, 0, 0, 0, 0];
  read.kinds.forEach((k) => { kinds[k] += 1; });
  console.log({ km: Math.round(read.km), points: read.points.length / 2, roads: kinds });
}
// The trains ride in the same cells, off the same tile.
await import('./test-trains.mjs');
// And the bridges both cross stand in them.
await import('./test-bridges.mjs');
console.log('Alles goed.');
