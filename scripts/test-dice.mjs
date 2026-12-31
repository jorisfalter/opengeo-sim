// The sharp die: which country, and what counts as inside.
//   node scripts/test-dice.mjs
import assert from 'node:assert/strict';
import { drawEvenly, isCensored, isCovered } from '../src/fly/dice.js';
import { fromIndexRow, softUnder } from '../src/fly/airports.js';
import { inQuebec } from '../src/fly/outlines.js';
import { readFile } from 'node:fs/promises';
import { FLEET } from '../src/fly/fleet.js';
import { PLACES } from '../src/fly/places.js';
import { runwayTrouble } from '../src/fly/runwayneed.js';

const fields = [];
for (const [country, n] of [['FR', 144], ['BE', 9], ['EE', 1]]) {
  for (let i = 0; i < n; i += 1) fields.push({ country });
}
// Weights 12, 3 and 1: a sixteenth of the draws each unit.
const seen = {};
for (let i = 0; i < 16000; i += 1) {
  const at = drawEvenly(fields);
  assert.ok(fields[at], 'an index that exists');
  seen[fields[at].country] = (seen[fields[at].country] ?? 0) + 1;
}
assert.ok(Math.abs(seen.FR - 12000) < 400, `France ${seen.FR}`);
assert.ok(Math.abs(seen.BE - 3000) < 300, `Belgium ${seen.BE}`);
assert.ok(Math.abs(seen.EE - 1000) < 200, `Estonia ${seen.EE}`);
assert.equal(drawEvenly([{ country: 'FR' }], () => 0.999999), 0);

assert.ok(inQuebec(45.47, -73.74), 'Montreal');
assert.ok(inQuebec(46.79, -71.39), 'Quebec City');
assert.ok(!inQuebec(45.32, -75.67), 'Ottawa');
assert.ok(!inQuebec(44.47, -73.15), 'Burlington');
assert.ok(!inQuebec(47.37, -68.33), 'Madawaska, Maine');

const field = (ident, country, lat, lon) => ({ ident, country, lat, lon });
assert.ok(isCovered(field('EBCI', 'BE', 50.46, 4.45)), 'Charleroi');
assert.ok(isCovered(field('LKPR', 'CZ', 50.1, 14.26)), 'Prague');
assert.ok(isCovered(field('LJBO', 'SI', 46.33, 13.55)), 'Bovec');
assert.ok(!isCovered(field('LDZA', 'HR', 45.74, 16.07)), 'Zagreb');
assert.ok(isCovered(field('TFFJ', 'BL', 17.9, -62.84)), 'Saint-Barthélemy');
assert.ok(isCovered(field('RJTT', 'JP', 35.55, 139.78)), 'Haneda');
assert.ok(!isCovered(field('ELLX', 'LU', 49.63, 6.2)), 'Luxembourg');
assert.ok(!isCovered(field('CYYZ', 'CA', 43.68, -79.63)), 'Toronto');
assert.ok(!isCovered(field('KJFK', 'US', 40.64, -73.78)), 'JFK');
assert.ok(isCensored('EPWA') && !isCensored('EPGD'));

// Grass under the wheels: on the strip, beside it, and on a paved field.
const strip = (surface, over = {}) => ({
  leLat: 46.32771, leLon: 13.54503, heLat: 46.33032, heLon: 13.55543, lengthFt: 2789, widthFt: 131,
  surface, leId: '07', heId: '25', ...over,
});
const bovec = { ...field('LJBO', 'SI', 46.32902, 13.55023), name: 'Bovec', runways: [strip('soft')] };
assert.equal(softUnder(bovec, 46.329, 13.5502), true, 'on the strip');
assert.equal(softUnder(bovec, 46.331, 13.55), true, 'a grass apron');
assert.equal(softUnder({ ...bovec, runways: [strip('hard')] }, 46.329, 13.5502), false, 'asphalt');
const both = { ...bovec, runways: [strip('hard'), strip('soft', { leLat: 46.32951, heLat: 46.33212 })] };
assert.equal(softUnder(both, 46.329, 13.5502), false, 'the paved one of two');
assert.equal(softUnder(both, 46.3308, 13.5502), true, 'the grass one of two');
assert.equal(softUnder(both, 46.327, 13.5502), false, 'beside both: taxiways');
assert.equal(softUnder(null, 46, 13), false, 'nowhere');

// The start menu says so when the chosen aeroplane cannot leave from a field.
const { airports } = JSON.parse(await readFile(new URL('../public/airports/index.json', import.meta.url), 'utf8'));
const byCode = new Map(airports.map((row) => [row[0], row]));
const says = (type, code, how) => runwayTrouble(FLEET[type], fromIndexRow(byCode.get(code)), how);
const high = { downhill: true };
assert.match(says('a380', 'LFLJ', high), /^Too short for the A380: it needs about 2,\d[05]0 m here$/);
assert.match(says('a320', 'LFLJ', high), /^Too short for the A320/, 'a slope does not save an airliner');
assert.match(says('concorde', 'LFLB'), /^Too short for Concorde/);
assert.equal(says('pc24', 'LFLJ', high), '', 'the PC-24 leaves Courchevel downhill');
for (const code of ['LFLB', 'LFLI', 'LFLE', 'EHHV']) assert.equal(says('pc24', code), '', `PC-24 at ${code}`);
assert.equal(says('a320', 'LFLB'), '', 'an A320 fits Chambéry');
for (const type of Object.keys(FLEET)) {
  for (const code of ['LSGG', 'EHAM', 'EBBR']) assert.equal(says(type, code), '', `${type} at ${code}`);
}
const grass = { elevationFt: 0, runways: [strip('soft', { lengthFt: 12000 })] };
assert.match(runwayTrouble(FLEET.a380, grass), /^Grass or gravel: the A380 needs a paved runway$/);
assert.equal(runwayTrouble(FLEET.pc24, grass), '');
assert.equal(runwayTrouble(FLEET.a380, { runways: [strip('hard', { lengthFt: null })] }), '', 'an unknown length is not a short one');
assert.equal(runwayTrouble(FLEET.a380, { runways: [] }), '');
// Whatever is long enough for the dice is never called too short, up to where
// airliners go: the two figures may not contradict each other in one menu.
for (const type of Object.values(FLEET)) {
  const bare = { elevationFt: 1500, runways: [strip('hard', { lengthFt: type.minRunwayFt })] };
  assert.equal(runwayTrouble(type, bare), '', `${type.label} at its own minimum`);
}
for (const type of Object.values(FLEET)) {
  const fields = PLACES.filter((place) => place.airport ?? place.icao);
  const marked = fields.filter((place) => {
    const row = byCode.get((place.airport ?? place.icao).toUpperCase());
    assert.ok(row, `${place.id} is in the index`);
    return runwayTrouble(type, fromIndexRow(row), { downhill: place.end === 'high' });
  });
  console.log(`${type.label}: ${marked.length} of ${fields.length} hand-picked fields marked${marked.length < 9 ? `: ${marked.map((p) => p.id).join(' ')}` : ''}`);
}
console.log('Alles goed.');
