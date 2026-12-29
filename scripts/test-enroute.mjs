#!/usr/bin/env node
// Zwartberg to Melun on the radio: src/fly/enroute.js, flown on a line.
// Joris, 2026-12-29: nobody said a word from the one to the other.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { areaDesk } from '../src/fly/areas.js';
import { createDesks } from '../src/fly/desks.js';
import { createEnroute, heightWords } from '../src/fly/enroute.js';
import { metres } from '../src/fly/ground.js';
import { phrase, spoken } from '../src/fly/radio.js';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const { airports: table } = read('../public/airports/frequencies.json');
const fields = read('../public/airports/index.json').airports.map(([ident, name, lat, lon, , country]) => ({ ident, name, lat, lon, country }));
const field = (ident) => fields.find((f) => f.ident === ident);
const near = (me) => fields.reduce((best, f) => (metres(me, f) < metres(me, best) ? f : best));

function fly(from, to, { towered = true, start = null, answers = true, cruiseFt = 27000 } = {}) {
  const heard = [];
  const say = (kind, desk, o) => heard.push(phrase(kind, { sign: 'PILATUS 24', ...o }).map((l) => `${desk.name}: ${l.text}`)[0]);
  const desks = createDesks({ table: () => table, say });
  const enroute = createEnroute({ desks, say, area: (me) => areaDesk(near(me).country, me) });
  if (start) desks.on(from, start);
  const total = metres(from, to);
  const down = 150000;
  for (let s = 0, t = 0; s < total - 12000; s += 200, t += 1) {
    const k = s / total;
    const toGo = total - s;
    const altFt = Math.max(1500, Math.min(cruiseFt, 300 + t * 60, toGo * 0.18 + 300));
    const me = { lat: from.lat + (to.lat - from.lat) * k, lon: from.lon + (to.lon - from.lon) * k, aglM: altFt * 0.3, altFt, onGround: false };
    enroute.update(1, me, { going: to, towered, way: { toGo, todIn: toGo - down, joinFt: 3300 } });
    desks.update(1, me, { going: to });
    if (desks.due && answers) { const { to: next } = desks.go(); heard.push(`> ${next.name}`); }
  }
  return { heard, desks };
}

const melun = fly(field('EBZW'), field('LFPM'));
console.log(melun.heard.map((l) => `  ${l}`).join('\n'));
const calls = melun.heard.filter((l) => l.startsWith('>'));
assert.equal(calls[0], '> Brussels Control', 'somebody has you after a field without a tower');
assert.ok(calls.some((c) => /Reims|Paris/.test(c)), 'and somebody else over the border');
assert.equal(calls.at(-1), '> Melun Approach');
assert.ok(calls.length <= 5, 'not a call a minute');
const descend = melun.heard.findIndex((l) => /when ready descend flight level 100/.test(l));
assert.ok(descend > 0 && descend < melun.heard.indexOf('> Melun Approach'), 'told to go down, and before the approach');
assert.equal(melun.heard.filter((l) => /descend/.test(l)).length, 1);

const fromTower = fly(field('EBBR'), field('LFPM'), { start: 'departure' });
assert.match(fromTower.heard[0], /^Brussels Departure: PILATUS 24, contact \w+ Control, good day|^Brussels Departure: PILATUS 24, contact \w+ Control/);
const strip = fly(field('EBCI'), field('EBZW'), { start: 'tower', towered: false, cruiseFt: 9000 });
assert.match(strip.heard.at(-1), /frequency change approved/, 'a field without a tower: let go');
assert.equal(strip.desks.desk, null);
const deaf = fly(field('EBZW'), field('LFPM'), { answers: false });
assert.equal(deaf.desks.due.name, 'Melun Approach', 'who never answers still has the last call on the button');

assert.equal(heightWords(27020), 'flight level 270');
assert.equal(heightWords(3340), '3300 feet');
assert.equal(spoken('descend 3400 feet'), 'descend tree thousand four hundred feet');
assert.equal(spoken('descend 10000 feet'), 'descend one zero thousand feet');
assert.equal(areaDesk(null, { lat: 0, lon: 0 }).name, 'Control');
assert.equal(areaDesk('DE', { lat: 48, lon: 11 }).name, 'München Radar');
console.log('enroute: ok');
