#!/usr/bin/env node
// How much of the night picture on final is taxiway, and how much runway.
//
//   node scripts/measure-taxilamps.mjs          # the table
//
// scripts/test-nightscape.mjs (`npm run test:night`) checks the same pictures.
//
// No browser: the lamps are laid from the baked files the way nightscape.js
// lays them (an edge lamp every 50 m, 11 m to either side, a green one every
// 30 m down the middle at a big field), and projected onto a 1280 x 800
// picture with the cockpit's 75 degree field of view from a point on a
// three-degree glide path. Each lamp counts as its drawn area times its
// opacity, which is what a point primitive puts on the screen; the runway's
// own lamps (runwaylamps.js, sized as lights.js sizes them) are counted the
// same way. "old" is the rule before the taxiway lamps had their own, kept
// here so the comparison can be made again.
//
// What a real night approach shows is the runway: thousands of candelas on
// the approach against the two or three of a blue taxiway lamp, so the
// number to watch is the taxiways' light over the runway's.
import { readFileSync } from 'node:fs';
import { runwayLamps } from '../src/fly/runwaylamps.js';
import { taxiLamp } from '../src/fly/nightscape.js';

const M = 111320;
const DEG = Math.PI / 180;
const W = 1280;
const H = 800;
const FOCAL = W / 2 / Math.tan((75 * DEG) / 2);
const EDGE_STEP_M = 50;
const EDGE_OFFSET_M = 11;
const CENTRE_STEP_M = 30;
const BIG_FIELD_TAXIWAYS = 80;
const EDGE_RANGE_M = 7000;

const lerpOn = (d, near, nv, far, fv) => (d <= near ? nv : d >= far ? fv
  : nv + ((fv - nv) * (d - near)) / (far - near));
// Before: 4 and 3 pixels, doubled inside 200 m, opaque to two thirds of the
// range and the same through dusk.
export const oldLamp = (kind, d, night = 1) => ({
  pixels: (kind === 'centre' ? 3 : 4) * lerpOn(d, 200, 2, 4000, 1),
  alpha: d > EDGE_RANGE_M ? 0 : lerpOn(d, EDGE_RANGE_M * 0.66, 1, EDGE_RANGE_M, 0) * Math.min(1, night * 1.3),
});
export const newLamp = (kind, d, night = 1) => {
  const lamp = taxiLamp(kind, d, night);
  return { pixels: lamp.pixels, alpha: lamp.alpha * Math.min(1, night * 1.3) };
};
// lights.js: six pixels, 1.2 at 400 m to 0.45 at 18 km, opaque to 12 km.
export const runwayLamp = (d) => ({
  pixels: 6 * lerpOn(d, 400, 1.2, 18000, 0.45),
  alpha: lerpOn(d, 12000, 1, 26000, 0.3),
});

const index = JSON.parse(readFileSync('public/airports/index.json', 'utf8'));

function along(line, step, mpl, visit) {
  let carry = 0;
  for (let i = 0; i < line.length - 1; i += 1) {
    const a = line[i];
    const b = line[i + 1];
    const length = Math.hypot((b[1] - a[1]) * mpl, (b[0] - a[0]) * M);
    if (length < 0.01) continue;
    const bearing = Math.atan2((b[1] - a[1]) * mpl, (b[0] - a[0]) * M);
    for (let s = carry; s < length; s += step) {
      visit(a[0] + ((b[0] - a[0]) * s) / length, a[1] + ((b[1] - a[1]) * s) / length, bearing);
    }
    carry = (carry - length) % step;
    if (carry < 0) carry += step;
  }
  const last = line[line.length - 1];
  visit(last[0], last[1], 0);
}

/** The picture on final to `ident` at `icao`, `nm` miles out, at night factor `night`. */
export function picture(icao, ident, nm, night = 1, rule = newLamp) {
  const data = JSON.parse(readFileSync(`public/fly/nightscape/${icao}.json`, 'utf8'));
  const field = index.airports.find((row) => row[0] === icao);
  const row = field[6].find((r) => r[7] === ident || r[8] === ident);
  const forward = row[7] === ident;
  const from = forward ? [row[0], row[1]] : [row[2], row[3]];
  const to = forward ? [row[2], row[3]] : [row[0], row[1]];
  const displacedM = (forward ? row[9] : row[10]) * 0.3048;
  const mpl = M * Math.cos(from[0] * DEG);
  const course = Math.atan2((to[1] - from[1]) * mpl, (to[0] - from[0]) * M);
  const lengthM = Math.hypot((to[1] - from[1]) * mpl, (to[0] - from[0]) * M);
  // The end in the index is the pavement's; the threshold is displaced along it.
  const back = nm * 1852 + displacedM;
  const eye = { e: -Math.sin(course) * back, n: -Math.cos(course) * back, u: 15 + nm * 1852 * Math.tan(3 * DEG) };
  const pitch = -4 * DEG;
  const fwd = [Math.sin(course) * Math.cos(pitch), Math.cos(course) * Math.cos(pitch), Math.sin(pitch)];
  const right = [Math.cos(course), -Math.sin(course), 0];
  const up = [-Math.sin(course) * Math.sin(pitch), -Math.cos(course) * Math.sin(pitch), Math.cos(pitch)];
  const seen = (east, north) => {
    const v = [east - eye.e, north - eye.n, 0.35 - eye.u];
    const z = v[0] * fwd[0] + v[1] * fwd[1] + v[2] * fwd[2];
    if (z < 1) return null;
    const x = W / 2 + (FOCAL * (v[0] * right[0] + v[1] * right[1])) / z;
    const y = H / 2 - (FOCAL * (v[0] * up[0] + v[1] * up[1] + v[2] * up[2])) / z;
    if (x < 0 || x >= W || y < 0 || y >= H) return null;
    return Math.hypot(...v);
  };
  const local = (lat, lon) => [(lon - from[1]) * mpl, (lat - from[0]) * M];
  const light = (lamp) => (lamp.alpha > 0 ? lamp.alpha * Math.PI * (lamp.pixels / 2) ** 2 : 0);

  let taxi = 0;
  let lamps = 0;
  let nearPixels = null;
  const big = data.taxiways.length >= BIG_FIELD_TAXIWAYS;
  for (const line of data.taxiways) {
    along(line, EDGE_STEP_M, mpl, (lat, lon, bearing) => {
      for (const side of [1, -1]) {
        const [e, n] = local(lat, lon);
        const d = seen(e + side * Math.cos(bearing) * EDGE_OFFSET_M, n - side * Math.sin(bearing) * EDGE_OFFSET_M);
        if (d === null) continue;
        const lamp = rule('edge', d, night);
        taxi += light(lamp);
        lamps += 1;
        if (nearPixels === null || d < nearPixels.d) nearPixels = { d, pixels: lamp.pixels };
      }
    });
    if (big) {
      along(line, CENTRE_STEP_M, mpl, (lat, lon) => {
        const d = seen(...local(lat, lon));
        if (d !== null) taxi += light(rule('centre', d, night));
      });
    }
  }
  let runway = 0;
  for (const lamp of runwayLamps({ lengthM, widthM: row[5] * 0.3048, displacedM })) {
    // Not the closely packed ones either: they are drawn smaller than this counts.
    if (lamp.flash !== undefined || lamp.fine) continue;
    const at = lamp.along + displacedM;
    const d = seen(Math.sin(course) * at + Math.cos(course) * lamp.across,
      Math.cos(course) * at - Math.sin(course) * lamp.across);
    if (d !== null) runway += light(runwayLamp(d));
  }
  return { taxi, runway, lamps, share: taxi / runway };
}

export const CASES = [
  ['EHAM', '18C', 0.5], ['EHAM', '06', 0.5], ['EHAM', '27', 0.5], ['EHAM', '06', 2],
  ['LFMN', '04R', 0.5], ['LFMN', '04R', 2], ['LFLB', '18', 0.5], ['LFLB', '18', 2],
  ['KJFK', '31L', 0.5], ['LSGG', '22', 0.5],
];

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log('taxiway light / runway light on final (area x opacity), night and dusk (sun -2 degrees)');
  for (const [icao, ident, nm] of CASES) {
    const cells = [];
    for (const night of [1, 0.5]) {
      const before = picture(icao, ident, nm, night, oldLamp);
      const after = picture(icao, ident, nm, night, newLamp);
      cells.push(`${night === 1 ? 'night' : 'dusk '} ${before.share.toFixed(2)} -> ${after.share.toFixed(2)}`);
    }
    console.log(`  ${icao} ${ident.padEnd(3)} ${String(nm).padStart(3)} nm  ${cells.join('   ')}`);
  }
  const lamp = (rule, d) => rule('edge', d).pixels.toFixed(1);
  console.log(`edge lamp, pixels at 50 m / 1 km / 3 km: before ${lamp(oldLamp, 50)} / ${lamp(oldLamp, 1000)} / ${lamp(oldLamp, 3000)}, `
    + `now ${lamp(newLamp, 50)} / ${lamp(newLamp, 1000)} / ${lamp(newLamp, 3000)}; runway edge lamp at 1 km ${runwayLamp(1000).pixels.toFixed(1)}`);
}
