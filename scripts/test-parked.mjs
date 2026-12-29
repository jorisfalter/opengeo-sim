#!/usr/bin/env node
// Car parks: are the bays inside the outline, clear of each other, and as many as in life?
//
//   npm run test:parked                    # no network
//   npm run test:parked -- --live [icao…]  # real tiles round real fields
//
// The live half also compares the bays laid out with the `capacity` that
// mappers counted, which is what docs/parked.md quotes.
import { readFileSync } from 'node:fs';
import { plan } from '../src/fly/buildingtiles.js';
import { PARKED_FLOATS, layOut, mainAngle, parkedCars, rowsOf, wantedCars } from '../src/fly/parktiles.js';
import { createPylonLoader } from '../src/fly/pylontiles.js';

let failed = 0;
const check = (what, good, got = '') => {
  if (!good) failed += 1;
  console.log(`${good ? '  ok ' : '  NO '} ${what}${got === '' ? '' : `  (${got})`}`);
};
const turn = (ring, a) => ring.map(([x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]);
const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const within = (ring, [x, y]) => ring.reduce((hit, [xi, yi], i) => {
  const [xj, yj] = ring[(i || ring.length) - 1];
  return (yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi ? !hit : hit;
}, false);
/** Every bay's middle and the way along its row. */
const spots = ({ runs }) => runs.flatMap(({ a, b, n }) => Array.from({ length: n }, (_, k) => {
  const t = (k + 0.5) / n;
  return { at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], row: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}));

const plain = box(0, 0, 100, 50);
const flat = layOut([plain]);
check('a hectare holds what a hectare holds', flat.stalls * 2 >= 330 && flat.stalls * 2 <= 480, `${flat.stalls * 2} bays`);
const tilted = turn(plain, 0.4);
check('the way it lies is found', Math.abs(mainAngle(tilted) - 0.4) < 0.01, mainAngle(tilted).toFixed(3));
check('and turned it holds as many', Math.abs(layOut([tilted]).stalls - flat.stalls) <= 8, layOut([tilted]).stalls);

const shapes = {
  rectangle: [plain], turned: [tilted],
  'an L': [[[0, 0], [90, 0], [90, 30], [35, 30], [35, 80], [0, 80]]],
  'a triangle': [[[0, 0], [80, 10], [20, 70]]],
  'with a building in it': [box(0, 0, 120, 80), box(40, 25, 80, 55).reverse()],
};
for (const [name, rings] of Object.entries(shapes)) {
  const all = spots(layOut(rings));
  // The four corners of the car itself, 4.4 by 1.8.
  const corners = ({ at, row }) => [[-0.9, -2.2], [0.9, -2.2], [0.9, 2.2], [-0.9, 2.2]]
    .map(([u, v]) => [at[0] + u * Math.cos(row) - v * Math.sin(row), at[1] + u * Math.sin(row) + v * Math.cos(row)]);
  const out = all.filter((s) => corners(s).some((p) => !within(rings[0], p) || rings.slice(1).some((hole) => within(hole, p))));
  check(`${name}: every car inside it`, all.length > 20 && !out.length, `${all.length} bays, ${out.length} outside`);
  let near = Infinity;
  all.forEach((p, i) => all.slice(i + 1).forEach((q) => { near = Math.min(near, Math.hypot(p.at[0] - q.at[0], p.at[1] - q.at[1])); }));
  check('  and none in another', near > 2.55, `${near.toFixed(2)} m apart`);
}
check('a strip along a kerb: cars nose to tail', layOut([box(0, 0, 60, 2.5)]).along && layOut([box(0, 0, 60, 2.5)]).stalls === 10);
check('an aisle wide enough to drive in, at every depth', Array.from({ length: 180 }, (_, i) => 11 + i / 2).every((deep) => {
  const { at } = rowsOf(deep);
  // From one side of each row there is an aisle, or the edge is open.
  return at.every((t, i) => {
    const [before, after] = [i ? t - at[i - 1] - 5.2 : t - 2.6, i < at.length - 1 ? at[i + 1] - t - 5.2 : deep - t - 2.6];
    return before >= 4.99 || after >= 4.99 || deep < 15.4;
  });
}));

const { runs, stalls } = flat;
const park = { lat: 51.1, lon: -0.2, stalls, full: 0.8, along: false, bays: Uint8Array.from(runs, (r) => r.n) };
const local = Float64Array.from(runs.flatMap(({ a, b }) => [...a, 3, ...b, 3]));
const some = parkedCars([park], local, 5000);
check('as full as it says', Math.abs(some.count / stalls - 0.8) < 0.1, `${some.count} of ${stalls}`);
check('the same cars on the next visit', Buffer.from(parkedCars([park], local, 5000).data.buffer).equals(Buffer.from(some.data.buffer)));
const few = parkedCars([park], local, 60);
check('a cap thins them out, and is one', few.count <= 60 && few.count > 40, few.count);
const west = Array.from({ length: some.count >> 1 }, (_, i) => some.data[i * PARKED_FLOATS]).filter((x) => x < 50).length / (some.count >> 1);
check('the first half of the list is spread over all of it', west > 0.35 && west < 0.65, west.toFixed(2));

if (process.argv.includes('--live')) {
  const wanted = process.argv.slice(process.argv.indexOf('--live') + 1);
  const index = JSON.parse(readFileSync(new URL('../public/airports/index.json', import.meta.url))).airports;
  const idents = wanted.length ? wanted : ['EGKK', 'EFHK', 'LGAV', 'GMMB', 'FACT', 'OIBK', 'VTBS', 'YSRI', 'NZCH', 'SBGR', 'SBPF', 'CYYC'];
  const live = createPylonLoader({ keep: 9999 });
  const counted = [];
  console.log('\nfield\tcar parks\tbays\tcars');
  await Promise.all(idents.map(async (ident) => {
    const [, , lat, lon] = index.find((f) => f[0] === ident);
    const cells = plan(lat, lon, { near: 2500, far: 2500, maxCells: 30 });
    const parks = (await Promise.all(cells.map((c) => live.load({ ...c, parks: true })))).flat();
    counted.push(...parks.filter((p) => p.said).map((p) => p.stalls / p.said));
    console.log([ident, parks.length, parks.reduce((sum, p) => sum + p.stalls, 0), Math.round(wantedCars(parks))].join('\t'));
  }));
  counted.sort((a, b) => a - b);
  const at = (share) => counted[Math.floor(counted.length * share)]?.toFixed(2);
  console.log(`\nbays laid out against bays counted by a mapper, ${counted.length} car parks: median ${at(0.5)}, middle half ${at(0.25)} to ${at(0.75)}`);
}
console.log(failed ? `\n${failed} fout` : '\nAlles goed');
process.exit(failed ? 1 : 0);
