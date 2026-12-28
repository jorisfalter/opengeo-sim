#!/usr/bin/env node
// The windsocks: where they stand and how they hang, without a browser.
//
//   npm run test:windsocks          # a second, no network
//   npm run test:windsocks -- --live  # and the tiles of six real fields
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { fromIndexRow } from '../src/fly/airports.js';
import {
  JOINTS, LENGTH_M, choices, clearOf, clothWind, hang, socksFor, trustedLines,
} from '../src/fly/windsock.js';
import { createSockGround, takenIn } from '../src/fly/windsockground.js';
import { tileAt } from '../src/fly/vectortile.js';

const M = 111320;
let failed = 0;
const check = (what, got, good) => {
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}: ${got}`);
  if (!good) failed += 1;
};
const near = (a, b, by) => Math.abs(a - b) <= by;

// --- how it hangs ------------------------------------------------------------
const tail = (kt) => hang(kt).at(-1);
const angle = (kt) => (Math.atan2(tail(kt).down, tail(kt).out) * 180) / Math.PI;
check('no wind: the tail hangs under the mouth', `${angle(0).toFixed(0)}° below level`, angle(0) > 60);
check('15 knots: straight out', `${angle(15).toFixed(1)}°, ${tail(15).out.toFixed(2)} m`, angle(15) < 1 && near(tail(15).out, LENGTH_M, 0.01));
check('and at 40 knots too', `${angle(40).toFixed(1)}°`, angle(40) < 1);
const steps = Array.from({ length: 31 }, (_, i) => angle(i / 2));
check('more wind never hangs lower', steps.filter((_, i) => i % 6 === 0).map((a) => a.toFixed(0)).join(' '),
  steps.every((a, i) => i === 0 || a <= steps[i - 1] + 1e-9));
const lengthOf = (joints) => joints.slice(1).reduce((sum, p, i) =>
  sum + Math.hypot(p.out - joints[i].out, p.down - joints[i].down), 0);
check('the cloth keeps its length', [0, 4, 9, 20].map((kt) => lengthOf(hang(kt)).toFixed(2)).join(' '),
  [0, 4, 9, 20].every((kt) => near(lengthOf(hang(kt)), LENGTH_M, 1e-6)) && hang(5).length === JOINTS);

// A frame later it has hardly moved, also an hour in and while the wind grows.
let jump = 0;
for (let i = 0; i < 6000; i += 1) {
  const t = 3600 + i / 60;
  const of = (at) => hang(clothWind({ windKt: 9, windDeg: 200, gustKt: 18 }, at).kt, at).at(-1);
  const [a, b] = [of(t), of(t + 1 / 60)];
  jump = Math.max(jump, Math.hypot(a.out - b.out, a.down - b.down, a.side - b.side));
}
check('the tail moves smoothly', `${(jump * 100).toFixed(1)} cm in a frame at most`, jump < 0.08);

const winds = Array.from({ length: 600 }, (_, i) => clothWind({ windKt: 12, windDeg: 355, gustKt: 22 }, i));
check('gusts stay under the reported gust', `${Math.max(...winds.map((w) => w.kt)).toFixed(1)} kt`,
  Math.max(...winds.map((w) => w.kt)) < 23 && Math.min(...winds.map((w) => w.kt)) > 10);
check('and the direction stays within 8° of 355', `${winds.length} seconds`,
  winds.every((w) => near(((w.from - 355 + 540) % 360) - 180, 0, 8)));
check('no weather is no wind', clothWind(null, 5).kt, clothWind(null, 5).kt === 0);

// --- where it stands -----------------------------------------------------------
const index = JSON.parse(readFileSync(resolve('public/airports/index.json'), 'utf8')).airports;
const fixes = JSON.parse(readFileSync(resolve('public/airports/runwayfixes.json'), 'utf8')).fields;
const mapped = JSON.parse(readFileSync(resolve('public/airports/windsocks.json'), 'utf8')).fields;
const tally = { mapped: 0, rule: 0, without: 0 };
const wrong = { onRunway: 0, far: 0, many: 0 };
for (const row of index) {
  const airport = fromIndexRow(row, fixes);
  const lines = trustedLines(airport);
  const known = mapped[airport.ident];
  const spots = known
    ? Array.from({ length: known.length / 2 }, (_, i) => [known[2 * i] / 1e5, known[2 * i + 1] / 1e5])
    : socksFor(airport);
  tally[known ? 'mapped' : spots.length ? 'rule' : 'without'] += 1;
  for (const [lat, lon] of spots) {
    const n = (lat - airport.lat) * M;
    const e = (lon - airport.lon) * M * Math.cos((airport.lat * Math.PI) / 180);
    const clear = Math.min(...lines.map((line) => clearOf(line, n, e)));
    if (clear < (known ? 3 : 29)) wrong.onRunway += 1;
    if (clear > 510) wrong.far += 1;
  }
  if (!known && spots.length > 8) wrong.many += 1;
}
const total = index.length;
check('fields with a windsock', `${tally.mapped} mapped + ${tally.rule} by the rule of ${total}, ${tally.without} without`,
  tally.mapped > 5000 && tally.without < total * 0.01);
check('none on a runway, none far from one', JSON.stringify(wrong), !wrong.onRunway && !wrong.far && !wrong.many);

// A field with one runway along the equator, 2,000 m, and the rule by hand.
const plain = {
  ident: 'TEST', lat: 0, lon: 0,
  runways: [{ leLat: 0, leLon: -1000 / M, heLat: 0, heLon: 1000 / M, lengthFt: 2000 / 0.3048, widthFt: 148, surface: 'hard', leId: '09', heId: '27' }],
};
const metres = (spots) => spots.map(([lat, lon]) => [Math.round(lon * M), Math.round(lat * M)]);
check('one at each end, on the left as you land', JSON.stringify(metres(socksFor(plain))),
  JSON.stringify(metres(socksFor(plain))) === '[[-620,118],[620,-118]]');
const north = (lat) => lat > 0;
check('on the right where the left is taken', JSON.stringify(metres(socksFor(plain, north))),
  JSON.stringify(metres(socksFor(plain, north))) === '[[-620,-118],[620,-118]]');
check('and none where everything is', socksFor(plain, () => true).length, socksFor(plain, () => true).length === 0);

// --- what a tile says ------------------------------------------------------------
// One small vector tile, written here: a sea north of the runway, a taxiway
// south of its west end.
const varint = (n) => { const out = []; while (n > 127) { out.push((n % 128) | 128); n = Math.floor(n / 128); } out.push(n); return out; };
const part = (field, bytes) => [...varint(field * 8 + 2), ...varint(bytes.length), ...bytes];
const text = (value) => [...new TextEncoder().encode(value)];
const zig = (n) => (n < 0 ? -n * 2 - 1 : n * 2);
function layer(name, type, points, cls) {
  const geometry = [];
  let [px, py] = [0, 0];
  points.forEach(([gx, gy], i) => {
    if (i === 0) geometry.push(...varint(9)); else if (i === 1) geometry.push(...varint((points.length - 1) * 8 + 2));
    geometry.push(...varint(zig(gx - px)), ...varint(zig(gy - py)));
    [px, py] = [gx, gy];
  });
  if (type === 3) geometry.push(...varint(15));
  const feature = [...part(2, [0, 0]), 24, type, ...part(4, geometry)];
  return part(3, [120, 2, ...part(1, text(name)), ...part(2, feature), ...part(3, text('class')),
    ...part(4, part(1, text(cls))), ...varint(40), ...varint(4096)]);
}
const tile = tileAt(0.0005, 0.001, 13);
const side = 40075016.686 / 2 ** 13;
// Tile units from metres east of and below the tile's north-west corner.
const [spotE, spotS] = [1000, side - 2000];
const u = (m) => Math.round((m / side) * 4096);
const spotAt = (east, south) => ({
  lon: ((tile.x + east / side) / 2 ** 13) * 360 - 180, lat: ((side - south) / side) * (360 / 2 ** 13),
});
const spots = [spotAt(spotE, spotS), spotAt(spotE + 1500, spotS), spotAt(spotE + 1500, spotS + 700)];
const sea = layer('water', 3, [[u(500), u(spotS - 400)], [u(1500), u(spotS - 400)], [u(1500), u(spotS + 100)], [u(500), u(spotS + 100)]], 'ocean');
const taxiway = layer('aeroway', 2, [[u(2000), u(spotS + 715)], [u(4000), u(spotS + 715)]], 'taxiway');
const taken = takenIn(new Uint8Array([...sea, ...taxiway]), tile, spots);
check('in the sea, on the grass, on a taxiway', spots.map((spot) => taken.has(spot)).join(' '),
  spots.map((spot) => taken.has(spot)).join(' ') === 'true false true');

// --- the live tiles --------------------------------------------------------------
if (process.argv.includes('--live')) {
  const ground = createSockGround();
  // Two atolls, an island, the Riviera, a town field and a desert strip.
  await Promise.all(['NTGJ', 'NTAA', 'PKMJ', 'LFMN', 'KTTD', 'HLSA'].map(async (ident) => {
    const airport = fromIndexRow(index.find((row) => row[0] === ident), fixes);
    const isTaken = await ground(airport);
    const all = choices(airport).flat();
    const kept = socksFor(airport, isTaken);
    check(`${ident}`, `${all.filter((s) => isTaken(s.lat, s.lon)).length} of ${all.length} places taken, ${kept.length} windsocks`,
      kept.length > 0 && kept.every(([lat, lon]) => !isTaken(lat, lon)));
  }));
}

console.log(failed ? `\n${failed} FOUT` : '\nAlles goed');
process.exit(failed ? 1 : 0);
