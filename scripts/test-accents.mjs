#!/usr/bin/env node
// Who speaks with which voice on the radio: src/fly/accents.js. The voices
// are the ones macOS and Chrome hand over; what they sound like is for ears.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { airlineLand } from '../src/fly/accents.js';
import { voicesFor } from '../src/fly/radio.js';

const all = [
  ['Samantha', 'en-US'], ['Daniel', 'en-GB'], ['Moira', 'en-IE'], ['Rishi', 'en-IN'], ['Zarvox', 'en-US'],
  ['Alice', 'it-IT'], ['Eddy (Italian (Italy))', 'it-IT'], ['Anna', 'de-DE'], ['Google Deutsch', 'de-DE'],
  ['Mónica', 'es-ES'], ['Paulina', 'es-MX'], ['Ellen', 'nl-BE'], ['Xander', 'nl-NL'], ['Thomas', 'fr-FR'], ['Melina', 'el-GR'],
].map(([name, lang]) => ({ name, lang }));
const names = (land, from = all) => voicesFor(from, land).list.map((v) => v.name);

assert.deepEqual(names('IT'), ['Alice'], 'Italian, and not the Eloquence joke');
assert.deepEqual(names(airlineLand('EWG')), ['Google Deutsch'], 'Eurowings, the better German voice');
assert.deepEqual(names(airlineLand('IBE')), ['Mónica'], 'Iberia is Spanish and not Mexican');
assert.deepEqual(names(airlineLand('RYR')), ['Moira']);
assert.deepEqual(names('BE'), ['Ellen', 'Thomas'], 'Flemish, and French where there is no Belgian voice');
assert.deepEqual(names('AT'), ['Google Deutsch'], 'no Austrian voice: a German one');
assert.deepEqual(names('GR'), names(null), 'another alphabet stays English');
assert.deepEqual(names('AU'), names(null), 'no Australian voice is no accent');
assert.deepEqual(names('IT', all.map((v) => ({ ...v, lang: v.lang.replace('-', '_') }))), ['Alice'], 'Android writes it_IT');
assert.equal(voicesFor(all, 'IT').foreign, true);
assert.equal(voicesFor(all, 'IE').foreign, false);
assert.equal(voicesFor([], 'IT').list.length, 0);

const { airlines } = JSON.parse(readFileSync(new URL('../public/airports/routes.json', import.meta.url)));
const known = airlines.filter(([icao]) => airlineLand(icao)).length;
assert.ok(known > 150, `${known} airlines have a country`);
console.log(`accents: ok, ${known} of ${airlines.length} airlines have a voice of their own`);
