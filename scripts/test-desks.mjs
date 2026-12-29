// From the stand at Brussels to the apron at Charleroi, one frequency at a time.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createDesks, deskAt } from '../src/fly/desks.js';
import { phrase, spoken } from '../src/fly/radio.js';

const { airports } = JSON.parse(await readFile(new URL('../public/airports/frequencies.json', import.meta.url)));
const EBBR = { ident: 'EBBR', name: 'Brussels Airport', lat: 50.901, lon: 4.484 };
const EBCI = { ident: 'EBCI', name: 'Brussels South Charleroi Airport', lat: 50.459, lon: 4.454 };
const heard = [];
const desks = createDesks({ table: () => airports, say: (kind, from, { to }) => heard.push(`${from.name}: ${kind}${to ? ` ${to.name} ${to.mhz}` : ''}`) });
const last = () => heard.at(-1);
const at = (lat, onGround, speed = 80) => ({ lat, lon: 4.47, onGround, speed });

desks.update(1, at(50.9, true, 0), { field: EBBR });
assert.equal(desks.desk.name, 'Brussels Ground');
desks.update(1, at(50.9, true, 0), { field: EBBR, atHold: true });
assert.equal(last(), 'Brussels Ground: contact Brussels Tower 118.605');
desks.go();
assert.ok(desks.is(EBBR, 'tower'));
desks.airborne(EBBR);
assert.equal(last(), 'Brussels Tower: contact Brussels Departure 126.63');
// Left on the button: once more, and then no more.
for (let i = 0; i < 200; i += 1) desks.update(1, at(50.88, false), { field: EBBR, going: EBCI });
assert.equal(heard.filter((h) => h.includes('Departure 126')).length, 2);
desks.go();
desks.update(1, at(50.8, false), { field: EBCI, going: EBCI });
assert.equal(last(), 'Brussels Departure: contact Charleroi Approach 133.125');
desks.go();
const before = heard.length;
desks.update(1, at(50.6, false), { field: EBCI, going: EBCI, on: 'final', out: 25000 });
assert.equal(heard.length, before, 'not the tower yet at 25 km');
desks.update(1, at(50.55, false), { field: EBCI, going: EBCI, on: 'final', out: 12000 });
assert.equal(last(), 'Charleroi Approach: contact Charleroi Tower 121.3');
desks.go();
desks.touchdown();
desks.update(1, at(50.46, true, 50), { field: EBCI, going: EBCI, on: 'runway' });
assert.equal(desks.due, null, 'not while you are still on the runway');
desks.update(1, at(50.46, true, 8), { field: EBCI, going: EBCI });
assert.equal(last(), 'Charleroi Tower: contact Charleroi Ground 121.8');
desks.go();
const quiet = heard.length;
for (let i = 0; i < 100; i += 1) desks.update(1, at(50.46, true, 5), { field: EBCI, going: EBCI });
assert.equal(heard.length, quiet, 'and then it is quiet');

// A field with only a tower: no hand-offs on the ground, none after take-off.
const small = { ident: 'XXXX', name: 'Small', lat: 10, lon: 10 };
assert.equal(deskAt({ XXXX: [118.5, 0, 0, 0] }, small, 'ground').unit, 'tower');
assert.equal(deskAt({ XXXX: [118.5, 0, 0, 0] }, small, 'departure'), null);
assert.equal(deskAt({ XXXX: [118.5, 0, 0, 0] }, small, 'approach').unit, 'tower');
// The list did not come: the names still work, without a number.
assert.equal(deskAt(null, EBBR, 'ground').name, 'Brussels Ground');
// Far from everybody.
const out = createDesks({ table: () => airports, say: (kind) => heard.push(kind) });
out.on(EBBR, 'tower'); out.airborne(EBBR); out.go();
out.update(1, at(50.3, false), { going: null });
assert.equal(last(), 'leaving'); assert.equal(out.desk, null);
// Started on final: straight to the tower, without a word.
const n = heard.length;
out.update(1, at(50.5, false), { field: EBCI, on: 'final', out: 8000 });
assert.ok(out.is(EBCI, 'tower')); assert.equal(heard.length, n);

assert.match(spoken('contact Charleroi Approach on 133.125'), /on one tree tree decimal one two fife$/);
assert.match(phrase('contact', { sign: 'OO-ABC', to: { name: 'Charleroi Tower', mhz: 121.3 } })[0].text, /contact Charleroi Tower on 121\.3/);
assert.match(phrase('lineUp', { sign: 'SAS 4414', runway: '09', backtrack: true })[0].text, /^SAS 4414, backtrack and line up runway 09$/);
assert.match(phrase('lineUp', { sign: 'SAS 4414', runway: '09' })[0].text, /runway 09, line up and wait$/);
console.log('Alles goed.');
