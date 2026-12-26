// Which tower you are talking to.
//   node scripts/test-station.mjs
import assert from 'node:assert/strict';
import { landsHere, letsGo, nextStation, saidName, wantedField } from '../src/fly/station.js';
import { pickVoices } from '../src/fly/radio.js';

const EBBR = { ident: 'EBBR', name: 'Brussels Airport', lat: 50.9014, lon: 4.4844 };
const EBCI = { ident: 'EBCI', name: 'Brussels South Charleroi Airport', lat: 50.4592, lon: 4.4538 };
const at = (lat, lon, aglM = 900) => ({ lat, lon, aglM, onGround: aglM === 0 });

const parked = at(50.9014, 4.48, 0);
assert.equal(wantedField(parked, { field: EBBR, going: EBCI, nearest: EBBR }), EBBR, 'on the ground, the field you are on');

const off = at(50.87, 4.49);
assert.equal(wantedField(off, { field: EBBR, going: EBCI, nearest: EBBR }), EBBR, 'just off, still the field behind you');
assert.equal(landsHere(off, { field: EBBR, going: EBCI }), false, 'and it is not asked for a landing');

const away = at(50.80, 4.48);
const want = wantedField(away, { field: EBBR, going: EBCI, nearest: EBBR });
assert.equal(want, EBCI, '11 km out it is Charleroi, 38 km before it');
assert.ok(letsGo(away, { field: EBBR, want, going: EBCI }));
assert.ok(landsHere(away, { field: EBCI, going: EBCI }));
assert.equal(landsHere(away, { field: EBBR, going: EBCI }), false);
assert.equal(letsGo(away, { field: EBCI, want: wantedField(away, { field: EBCI, going: EBCI, nearest: EBBR }), going: EBCI }), false, 'no flapping back');

assert.equal(wantedField(away, { field: EBBR, nearest: EBBR }), EBBR, 'no plan: the nearest');
assert.ok(landsHere(away, { field: EBBR }), 'no plan: you may come back');
assert.equal(wantedField(away, { field: EBCI, going: EBCI, tuned: EBBR, nearest: EBBR }), EBBR, 'what you picked comes first');
assert.ok(landsHere(away, { field: EBBR, going: EBCI, tuned: EBBR }));
assert.equal(nextStation([EBBR, EBCI], 'EBBR'), EBCI);
assert.equal(nextStation([EBBR, EBCI], 'EBCI'), EBBR);
assert.equal(nextStation([], 'EBBR'), null);
assert.equal(saidName(EBCI), 'Charleroi');
assert.equal(saidName(EBBR), 'Brussels');
const v = (...names) => names.map((name) => ({ name, lang: 'en-US' }));
assert.deepEqual(pickVoices(v('Zarvox', 'Fred', 'Eddy (English (US))', 'Samantha', 'Daniel')).map((x) => x.name), ['Samantha', 'Daniel']);
assert.equal(pickVoices(v('Samantha', 'Google US English', 'Google UK English Male', 'Google UK English Female')).length, 3);
assert.equal(pickVoices(v('Zarvox')).length, 0, 'silence and text rather than Zarvox');
assert.equal(pickVoices(v('Somebody new')).length, 1);
console.log('Alles goed.');
