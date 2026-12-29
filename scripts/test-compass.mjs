// The numbers on the glass, against the numbers painted on the runways.
//
//   npm run test:compass
//
// Lined up on a runway, the compass reads its number to within the rounding
// (and the drift of magnetic north since it was painted). That is the test:
// every runway in the index whose ends were surveyed, as a pilot on it would
// read its course, before (true) and after (magnetic). No network, no page.
import { readFileSync } from 'node:fs';
import { byCompass, compassText, createCompass } from '../src/fly/compass.js';
import { bearingOfNumber, declination, trueNorthAt, variation } from '../src/fly/magvar.js';
import { components } from '../src/fly/weather.js';
import { windWords } from '../src/fly/radio.js';
import { apSeed } from '../src/fly/jsbsim.js';
import { approachEnds } from '../src/fly/approach.js';
import { fromIndexRow } from '../src/fly/airports.js';
import { typeFor } from '../src/fly/fleet.js';

let checks = 0;
let failed = 0;
const ok = (what, good, note = '') => {
  checks += 1;
  if (!good) failed += 1;
  console.log(`${good ? '  ok ' : 'FOUT '} ${what}${note ? ` (${note})` : ''}`);
};
const between = (a, b) => Math.abs(((a - b + 540) % 360 + 360) % 360 - 180);

// --- 1. Every surveyed runway -------------------------------------------------
const index = JSON.parse(readFileSync(new URL('../public/airports/index.json', import.meta.url)));
const errors = { before: [], after: [] };
let strays = 0;
const fields = new Map();
for (const row of index.airports) {
  const field = fromIndexRow(row);
  fields.set(field.ident, field);
  // Half the index has no surveyed ends and is laid around the field's own
  // position on the bearing its number gives. Those agree by construction.
  const laidOut = (r) => Math.hypot((r.leLat + r.heLat) / 2 - field.lat,
    ((r.leLon + r.heLon) / 2 - field.lon) * Math.cos((field.lat * Math.PI) / 180)) * 111320 < 2;
  const skip = new Set(field.runways.filter(laidOut).flatMap((r) => [r.leId, r.heId]));
  for (const end of approachEnds(field, 0)) {
    if (skip.has(end.runway)) continue;
    const number = Number(/^(\d{1,2})[LRC]?$/.exec(end.runway)?.[1]) * 10;
    if (!number) continue;
    // The same north as the runways are laid out with, which knows the country.
    if (between(bearingOfNumber(end.runway, end.lat, end.lon, row[5] ?? '') - number, variation(end.lat, end.lon)) > 0.5) strays += 1;
    const before = between(end.course, number);
    if (before > 60) continue; // written down the other way round
    errors.before.push(before);
    errors.after.push(between(Number(compassText(end.course, end)), number));
  }
}
const over = (list, deg) => list.filter((e) => e > deg).length;
const share = (list, deg) => `${((100 * over(list, deg)) / list.length).toFixed(1)}%`;
console.log(`  ${errors.after.length} runway ends; more than 10 degrees between the compass and the painted number:`
  + ` ${over(errors.before, 10)} (${share(errors.before, 10)}) before, ${over(errors.after, 10)} (${share(errors.after, 10)}) now`);
ok('tens of thousands of runway ends', errors.after.length > 20000);
ok('few of them more than 10 degrees from their number', over(errors.after, 10) / errors.after.length < 0.05);
ok('against far more in true degrees', over(errors.before, 10) > over(errors.after, 10) * 4);
console.log(`  ${strays} surveyed ends where the cockpit's north is not the one the runway was numbered on`);

// --- 2. Places a visitor goes -------------------------------------------------
for (const [ident, runway] of [['KSFO', '28R'], ['KSEA', '16L'], ['KBOS', '04R'], ['KLAX', '25L'],
  ['NZQN', '05'], ['FACT', '19'], ['SBGR', '10L'], ['EHAM', '18R'], ['LFLB', '18']]) {
  const field = fields.get(ident);
  const end = field && approachEnds(field, 0).find((e) => e.runway === runway);
  ok(`${ident} has a runway ${runway}`, Boolean(end));
  if (!end) continue;
  const reads = compassText(end.course, end);
  ok(`${ident}: the compass on runway ${runway} reads ${reads}, true ${Math.round(end.course)}`,
    between(Number(reads), Number.parseInt(runway, 10) * 10) <= 7);
}

// --- 3. The wind --------------------------------------------------------------
const seattle = { lat: 47.45, lon: -122.31 };
const wind = { windDeg: 180, windKt: 12, gustKt: null };
const said = byCompass(wind, seattle.lat, seattle.lon);
ok('a METAR wind from 180 is one from 165 by the compass in Seattle', said.windDeg === 165, said.windDeg);
ok('and the tower rounds it to ten', /^wind (160|170)° 12 kt$/.test(windWords(said)), windWords(said));
ok('the report itself is left as it was', wind.windDeg === 180);
const off = variation(seattle.lat, seattle.lon);
ok('head and cross wind are the same either way',
  Math.abs(components(wind, 180.3).cross - components(said, 180.3 - off).cross) < 0.2);
ok('no wind direction stays none', byCompass({ windDeg: null, windKt: 2 }, 47, -122).windDeg === null && byCompass(null, 0, 0) === null);
ok('north is 360 and not 0', byCompass({ windDeg: variation(47.45, -122.31), windKt: 9 }, 47.45, -122.31).windDeg === 360);
ok('a course due north is 000', compassText(variation(47.45, -122.31) - 0.2, seattle) === '000');

// --- 4. The autopilot ---------------------------------------------------------
const type = typeFor('pc24');
const craft = { heading: (298 * Math.PI) / 180, alt: 1000, agl: 900, vs: 0, kias: 180, flaps: 0, gear: false };
const sfo = { lat: 37.62, lon: -122.38 };
const set = apSeed(craft, type, 0, variation(sfo.lat, sfo.lon)).hdg;
ok('switched on over San Francisco on 298 true it takes 285', set === 285, set);
ok('which is the way it was flying, to the rounding', between(set + variation(sfo.lat, sfo.lon), 298) <= 0.5);

const compass = createCompass();
ok('switching on is not a jump', compass.moved(sfo.lat, sfo.lon) === 0 && !compass.trueNorth);
let turned = 0;
for (let lon = -122.38; lon <= -71; lon += 0.05) turned += Math.abs(compass.moved(40, lon));
ok('the compass drifts across America without a jump', turned === 0 && compass.variation < -10, compass.variation.toFixed(1));
// North out of Yellowknife, over the line into the area of true headings.
const north = createCompass();
north.moved(62.5, -114);
let box = 350;
let crossings = 0;
for (let lat = 62.5; lat < 70; lat += 0.05) {
  const was = box + north.variation;
  const by = north.moved(lat, -114);
  if (!by) continue;
  crossings += 1;
  box += by;
  ok('over the line to true north the aeroplane does not turn', between(box + north.variation, was) < 0.2);
}
ok('it is crossed once', crossings === 1 && north.trueNorth && north.variation === 0);

// --- 5. Where a compass is no use ---------------------------------------------
for (const [name, lat, lon, want] of [
  ['Resolute Bay', 74.72, -94.97, true], ['Alert', 82.52, -62.28, true], ['Qikiqtarjuaq', 67.55, -64.03, true],
  ['McMurdo', -77.96, 166.5, true], ['the North Pole', 90, 0, true],
  ['Nuuk', 64.19, -51.68, false], ['Pituffik', 76.53, -68.7, false], ['Yellowknife', 62.46, -114.44, false],
  ['Longyearbyen', 78.25, 15.47, false], ['Ushuaia', -54.84, -68.3, false],
]) ok(`${name} reads ${want ? 'true' : 'magnetic'}`, trueNorthAt(lat, lon) === want);
ok('there is always a number', [-90, -45, 0, 45, 90].every((lat) => [-180, -90, 0, 90, 180].every((lon) => Number.isFinite(variation(lat, lon)))));
const began = performance.now();
for (let i = 0; i < 2000; i += 1) variation(40 + i / 1000, 5);
console.log(`  ${((performance.now() - began) / 2).toFixed(1)} µs each`);
ok('and EHAM is what the model says', Math.abs(variation(52.3, 4.76) - declination(52.3, 4.76)) < 1e-9);

console.log(failed ? `\n${failed} van ${checks} controles fout` : `\n${checks} controles goed`);
process.exit(failed ? 1 : 0);
