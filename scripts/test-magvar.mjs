#!/usr/bin/env node
// A runway number is a compass heading, and the compass is not north.
//
//   npm run test:magvar
//
// No network, a second. Three questions:
//
// 1. Is src/fly/magvar.js the World Magnetic Model? Held to the model's own
//    published test values (WMM2025_TestValues.txt, NOAA NCEI), which are
//    given aloft and to a hundredth of a degree.
// 2. Does reading a runway number through it describe the world? Asked of
//    the runways in the index whose two ends were surveyed: their number
//    against the line through their ends, read as a true heading and read as
//    a magnetic one. This is the measurement the change was made on, so it
//    is kept as a test rather than as a sentence in a document.
// 3. Is the index built that way? Half its runways have no surveyed ends and
//    are laid out from the number; those must lie on the corrected bearing,
//    and a field that was twenty degrees out must come out on its asphalt.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { declination, bearingOfNumber, MAGVAR_YEAR } from '../src/fly/magvar.js';
import { fromIndexRow, runwayLine } from '../src/fly/airports.js';

let failed = 0;
let checks = 0;
function ok(what, condition) {
  checks += 1;
  if (!condition) {
    failed += 1;
    console.log(`  FOUT  ${what}`);
  }
}
const wrap = (degrees) => ((((degrees + 180) % 360) + 360) % 360) - 180;
/** The angle between two lines, whichever way each is walked. */
const between = (a, b) => {
  const d = Math.abs(wrap(a - b));
  return Math.min(d, 180 - d);
};

// --- 1. The model -------------------------------------------------------------
// [year, height km, latitude, longitude, declination] from the published file.
// Not its rows inside the polar caps where the model calls itself unreliable
// (under 2,000 nT of horizontal field): there `declination` answers null.
const PUBLISHED = [
  [2025, 48, 80, -96, -29.91],
  [2025, 54, 82, 87, 54.89],
  [2025, 65, 43, 93, 0.50],
  [2025, 51, -33, 109, -5.49],
  [2025, 39, -59, -8, -15.75],
  [2025, 3, -50, -103, 27.96],
  [2025, 94, -29, -110, 15.74],
  [2025, 66, 14, 143, -0.19],
  [2025, 18, 0, 21, 1.29],
  [2027.5, 8, 62, 53, 19.39],
  [2027.5, 77, -68, -7, -16.19],
  [2027.5, 98, -5, 159, 7.79],
  [2027.5, 34, -29, -107, 15.64],
  [2027.5, 60, 27, 65, 1.85],
  [2027.5, 96, -46, -85, 17.93],
  [2027.5, 0, -13, -59, -17.49],
  [2027.5, 16, 66, -178, 0.37],
  [2029.5, 31, 13, -132, 9.04],
  [2029.5, 93, -2, 158, 7.09],
  [2029.5, 51, -76, 40, -56.34],
  [2029.5, 64, 22, -132, 10.23],
];
let worst = 0;
for (const [year, km, lat, lon, published] of PUBLISHED) {
  const ours = declination(lat, lon, year, km);
  const error = ours === null ? Infinity : Math.abs(wrap(ours - published));
  worst = Math.max(worst, error);
  ok(`WMM ${year} ${lat},${lon} at ${km} km: ${published}, we say ${ours?.toFixed(3)}`, error < 0.006);
}
console.log(`  model: ${PUBLISHED.length} published values, worst difference ${worst.toFixed(4)} degrees`);

// Places whose compass error a pilot knows by heart, to the nearest couple
// of degrees: a sign error or a swapped latitude and longitude fails here in
// words rather than in a table.
for (const [name, lat, lon, about] of [
  ['Recife', -8.13, -34.92, -21], ['Auckland', -37.0, 174.8, 20], ['Cape Town', -33.97, 18.6, -26],
  ['Anchorage', 61.17, -150.0, 14], ['Seattle', 47.45, -122.3, 15], ['Boston', 42.36, -71.0, -14],
  ['Amsterdam', 52.3, 4.76, 3], ['Nairobi', -1.32, 36.93, 0],
]) {
  const d = declination(lat, lon);
  ok(`${name}: about ${about}, we say ${d?.toFixed(1)}`, d !== null && Math.abs(d - about) < 2);
}
// Nothing to say where a compass has nothing to say, and never a NaN.
ok('at the geographic pole there is no east', declination(90, 0) === null);
ok('near the magnetic pole the needle has nothing to pull it', declination(85.8, 139, MAGVAR_YEAR) === null);
ok('not a position', declination(NaN, 0) === null && declination(0, undefined) === null);
let holes = 0;
for (let lat = -84; lat <= 84; lat += 4) {
  for (let lon = -180; lon < 180; lon += 4) {
    const d = declination(lat, lon);
    if (d !== null && !(Math.abs(d) <= 180)) holes += 1;
  }
}
ok('every answer between the polar caps is a number', holes === 0);

// --- 2. The number, read both ways ---------------------------------------------
ok('09 at Amsterdam is a few degrees past east', Math.abs(bearingOfNumber('09', 52.3, 4.76, 'NL') - 92.6) < 0.5);
ok('18 at Recife is 159 true', Math.abs(bearingOfNumber('18', -8.13, -34.92, 'BR') - 158.9) < 0.5);
ok('a name that is not a number has no bearing', bearingOfNumber('H1', 50, 5) === null
  && bearingOfNumber('N/S', 50, 5) === null && bearingOfNumber('', 50, 5) === null
  && bearingOfNumber(undefined, 50, 5) === null && bearingOfNumber('37', 50, 5) === null);
ok('one that says it is true, is', bearingOfNumber('12T', 63.35, -90.73, 'US') === 120);
// Arctic Canada numbers on true north; the Mackenzie delta, Yellowknife and
// Nunavik do not.
for (const [name, lat, lon] of [['Resolute Bay', 74.72, -94.97], ['Paulatuk', 69.36, -124.08],
  ['Kugluktuk', 67.82, -115.14], ['Ekati', 64.7, -110.61], ['Whale Cove', 62.24, -92.6],
  ['Coral Harbour', 64.19, -83.36], ['Cape Dorset', 64.23, -76.53], ['Qikiqtarjuaq', 67.55, -64.03]]) {
  ok(`${name} is numbered on true north`, bearingOfNumber('17', lat, lon, 'CA') === 170);
}
for (const [name, lat, lon] of [['Tuktoyaktuk', 69.43, -133.03], ['Fort Good Hope', 66.24, -128.65],
  ['Deline', 65.21, -123.44], ['Yellowknife', 62.46, -114.44], ['Ivujivik', 62.42, -77.93],
  ['Churchill', 58.74, -94.07], ['Vancouver', 49.19, -123.18]]) {
  ok(`${name} is numbered on the compass`, bearingOfNumber('17', lat, lon, 'CA') === 170 + declination(lat, lon));
}
// Antarctica numbers on true or grid north; read magnetic, McMurdo's
// Williams Field turned 140 degrees.
ok('Antarctica is not read off the compass', bearingOfNumber('07', -77.87, 167.06, 'AQ') === 70
  && bearingOfNumber('18', -79.78, -83.32, 'AQ') === 180);
ok('the same spot in another country is not Canada', bearingOfNumber('17', 76.5, -68.7, 'GL') !== 170);

const index = JSON.parse(readFileSync(resolve('public/airports/index.json'), 'utf8'));
const fixes = JSON.parse(readFileSync(resolve('public/airports/runwayfixes.json'), 'utf8')).fields;
const M = 111320;
const FT = 0.3048;

// Which runways the index laid out itself: the middle is the airport
// position and the bearing is the one the number gives. Everything else has
// two ends somebody put there.
const surveyed = { n: 0, true15: 0, magnetic15: 0, asTrue: [], asMagnetic: [] };
const laid = { n: 0, oldWay: 0, turned15: 0 };
for (const [, , lat, lon, , country, runways] of index.airports) {
  const scale = M * Math.cos((lat * Math.PI) / 180);
  for (const [leLat, leLon, heLat, heLon, lengthFt, , , leId] of runways) {
    const want = bearingOfNumber(leId, lat, lon, country);
    if (want === null) continue;
    const plain = Number.parseInt(leId, 10) * 10;
    const north = (heLat - leLat) * M;
    const east = (heLon - leLon) * scale;
    const bearing = (Math.atan2(east, north) * 180) / Math.PI;
    const off = Math.hypot(((leLat + heLat) / 2 - lat) * M, ((leLon + heLon) / 2 - lon) * scale);
    // Ends rounded to a metre, which on a short strip is a visible angle.
    const slack = Math.max(0.3, (Math.atan2(2.2, (lengthFt * FT) / 2) * 180) / Math.PI);
    if (off < 2 && Math.abs(wrap(bearing - want)) <= slack) {
      laid.n += 1;
      if (Math.abs(wrap(want - plain)) > 15) laid.turned15 += 1;
      continue;
    }
    if (off < 2 && Math.abs(wrap(bearing - plain)) <= slack && Math.abs(wrap(want - plain)) > 3) {
      // Laid out on the bare number where the compass is more than three
      // degrees out: what the whole index looked like before. OurAirports
      // itself carries about a hundred of these as "surveyed" ends.
      laid.oldWay += 1;
      continue;
    }
    if (Math.hypot(north, east) < 150) continue;
    const asTrue = Math.abs(wrap(plain - bearing));
    const asMagnetic = Math.abs(wrap(want - bearing));
    // Ends written down in the other order, or not the ends of this runway.
    if (asTrue > 60 && asMagnetic > 60) continue;
    surveyed.n += 1;
    surveyed.asTrue.push(asTrue);
    surveyed.asMagnetic.push(asMagnetic);
    if (asTrue > 15) surveyed.true15 += 1;
    if (asMagnetic > 15) surveyed.magnetic15 += 1;
  }
}
const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
console.log(`  ${surveyed.n} surveyed runways, number against the line through the ends:`);
console.log(`    read as a true heading:     middle ${middle(surveyed.asTrue).toFixed(1)} degrees, ${surveyed.true15} more than 15 out`);
console.log(`    read as a magnetic heading: middle ${middle(surveyed.asMagnetic).toFixed(1)} degrees, ${surveyed.magnetic15} more than 15 out`);
ok('the index still has its surveyed runways', surveyed.n > 15000);
ok('read as true, one surveyed runway in eight is more than 15 degrees out', surveyed.true15 / surveyed.n > 0.1);
ok('read through the compass, fewer than one in fifty', surveyed.magnetic15 / surveyed.n < 0.02);
ok('and the middle error is what rounding to ten degrees leaves', middle(surveyed.asMagnetic) < 3.8
  && middle(surveyed.asMagnetic) < middle(surveyed.asTrue) - 1.5);

// --- 3. The index ---------------------------------------------------------------
console.log(`  ${laid.n} runways laid out from their number, ${laid.turned15} of them turned more than 15 degrees;`
  + ` ${laid.oldWay} still on the bare number`);
ok('the runways without surveyed ends are laid out through the compass', laid.n > 16000);
ok('and not on the bare number (a rebuild with an old builder would be thousands)', laid.oldWay < 300);

// Fields that lay across their own runway, with the true bearing of the
// asphalt as OpenStreetMap has it (December 2026). With the fix table they
// are on it; without it — a fork, a consumer that lacks the file — they are
// within what a rounded number allows.
const byIdent = new Map(index.airports.map((row) => [row[0], row]));
for (const [ident, name, asphalt] of [
  ['SBRF', 'Recife', 161.9], ['SBSL', 'São Luís', 38.9], ['SBJP', 'João Pessoa', 135.4],
  ['SBMQ', 'Macapá', 57.2], ['SBTE', 'Teresina', 354.0], ['ULAM', 'Naryan-Mar', 82.1],
  ['CFN5', 'La Crete', 89.9], ['NZGB', 'Great Barrier', 120.0],
]) {
  const row = byIdent.get(ident);
  ok(`${ident} is in the index`, Boolean(row));
  if (!row) continue;
  const bare = runwayLine(fromIndexRow(row));
  const fixed = runwayLine(fromIndexRow(row, fixes));
  const number = Number.parseInt(row[6][0][7], 10) * 10;
  ok(`${ident} ${name}: runway ${row[6][0][7]} lies on ${asphalt}, not on ${number}`, between(number, asphalt) > 9);
  ok(`${ident} ${name}: laid out within 8 degrees of the asphalt (${bare?.heading.toFixed(1)})`,
    bare && between(bare.heading, asphalt) < 8);
  ok(`${ident} ${name}: on the asphalt with the fix table (${fixed?.heading.toFixed(1)})`,
    fixed && between(fixed.heading, asphalt) < 1.5);
}
// Arctic Canada stays where it was.
for (const ident of ['CYCS', 'CDL7']) {
  const row = byIdent.get(ident);
  const bare = row && runwayLine(fromIndexRow(row));
  const number = row ? Number.parseInt(row[6][0][7], 10) * 10 : NaN;
  ok(`${ident}: still on its number (${bare?.heading.toFixed(1)})`, bare && between(bare.heading, number) < 0.5);
}

console.log(failed
  ? `\n${failed} van ${checks} controles fout`
  : `\n${checks} controles goed`);
process.exit(failed ? 1 : 0);
