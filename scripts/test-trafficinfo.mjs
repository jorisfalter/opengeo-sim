#!/usr/bin/env node
// "Traffic, two o'clock, four miles": src/fly/trafficinfo.js, on paper and
// then flown through an hour of a busy field's own aeroplanes.
//
//   node scripts/test-trafficinfo.mjs
import assert from 'node:assert/strict';
import { createAerodrome, offset } from '../src/fly/aerodrome.js';
import { phrase, spoken } from '../src/fly/radio.js';
import {
  AGAIN_S, GAP_S, LEVELS_FT, RANGE_M, clockOf, createTrafficInfo, seenFrom, trafficWords, typeName,
} from '../src/fly/trafficinfo.js';

const FT = 0.3048;
const NM = 1852;
const DEG = Math.PI / 180;
const M = 111320;
/** A point `north` and `east` metres from another. */
const from = (p, north, east) => ({ lat: p.lat + north / M, lon: p.lon + east / (M * Math.cos(p.lat * DEG)) });
const home = { lat: 50, lon: 5 };

// Where to look.
assert.equal(clockOf(0), 12);
assert.equal(clockOf(-10), 12);
assert.equal(clockOf(58), 2);
assert.equal(clockOf(-90), 9);
assert.equal(clockOf(180), 6);
assert.equal(clockOf(350), 12);

// What it is called.
for (const [code, name] of [['320', 'Airbus A320'], ['32S', 'Airbus A320'], ['319', 'Airbus A319'], ['333', 'Airbus A330'], ['388', 'Airbus A380'],
  ['738', 'Boeing 737'], ['73H', 'Boeing 737'], ['77W', 'Boeing 777'], ['788', 'Boeing 787'], ['717', 'Boeing 717'], ['E90', 'Embraer'], ['ER4', 'Embraer'],
  ['CR9', 'CRJ'], ['AT7', 'ATR'], ['DH4', 'Dash 8'], ['M83', 'MD-80'], ['CNA', 'Cessna'], ['PA2', 'Piper'], ['BE1', 'Beechcraft'], ['100', 'Fokker'], ['SF3', 'Saab 340'],
  ['313', 'Airbus A310'], ['318', 'Airbus A318'], ['321', 'Airbus A321'], ['ATR', 'ATR'], ['ATP', ''], ['DHT', ''], ['M11', ''], ['YK2', ''], ['', ''], [undefined, '']]) assert.equal(typeName(code), name, `type ${code}`);

// One aeroplane from another: heading north at 3,000 ft.
const me = { ...home, altFt: 3000, heading: 0, aglM: 900, onGround: false };
{
  const right = seenFrom(me, { ...from(home, 4 * NM * Math.cos(60 * DEG), 4 * NM * Math.sin(60 * DEG)), ft: 4000, heading: 270, type: '738' }, 0);
  assert.equal(trafficWords(right), "traffic, 2 o'clock, 4 miles, crossing right to left, 1000 feet above, Boeing 737");
  const head = seenFrom(me, { ...from(home, 3 * NM, 0), ft: 2450, heading: 180, type: '320' }, -900);
  assert.equal(trafficWords(head), "traffic, 12 o'clock, 3 miles, opposite direction, 600 feet below, descending, Airbus A320");
  const left = seenFrom(me, { ...from(home, 900, -1560), ft: 3100, heading: 80, type: 'YK2' }, 1200);
  assert.equal(trafficWords(left), "traffic, 10 o'clock, 1 mile, crossing left to right, same level, climbing");
  const same = seenFrom({ ...me, heading: 90 }, { ...from(home, 0, 5000), ft: 3000, heading: 95 }, 0);
  assert.match(trafficWords(same), /^traffic, 12 o'clock, 3 miles, same direction, same level$/);
  // And as it is read out: a place on the clock is not spelt, a height and a type are.
  const said = spoken(phrase('instruct', { sign: 'PILATUS 24', text: trafficWords(head), back: 'Looking out' })[0].text);
  assert.equal(said, "PILATUS two four, traffic, 12 o'clock, tree miles, opposite direction, six hundred feet below, descending, Airbus A320");
  assert.match(spoken(trafficWords(right)), /2 o'clock, four miles, crossing right to left, one thousand feet above, Boeing seven tree seven/);
}

/** Flies `me(t)` past `others(t)` and returns what was said, with the second it was said in. */
function listen(seconds, meAt, othersAt, listening = () => true) {
  const heard = [];
  let t = 0;
  const info = createTrafficInfo({ say: (text, back) => heard.push({ t, text, back }) });
  for (; t < seconds; t += 0.5) info.update(0.5, meAt(t), () => othersAt(t), listening(t));
  return heard;
}
const north = (speed) => (t) => ({ ...from(home, speed * t, 0), altFt: 3000, heading: 0, aglM: 900, onGround: false });

// Head on from 20 km: said once, as it comes inside five miles, and not again.
{
  const other = (t) => [{ id: 'a', ...from(home, 20000 - 100 * t, 300), ft: 4000, heading: 180, type: '738' }];
  const heard = listen(200, north(100), other);
  assert.equal(heard.length, 1, 'one aeroplane, one call');
  assert.match(heard[0].text, /^traffic, 12 o'clock, 5 miles, opposite direction, 1000 feet above, Boeing 737$/);
  assert.equal(heard[0].back, 'Looking out');
  // The same aeroplane with nobody on the frequency: nothing, and nothing saved up for later.
  assert.equal(listen(200, north(100), other, () => false).length, 0);
  // Out of your levels, behind you, going away, on the ground: not yours to look for.
  assert.equal(listen(200, north(100), (t) => [{ ...other(t)[0], ft: 3000 + LEVELS_FT + 100 }]).length, 0, 'well above');
  assert.equal(listen(200, north(100), (t) => [{ id: 'b', ...from(home, -9000 + 130 * t, 0), ft: 3000, heading: 0 }]).filter((h) => h.t < 60).length, 0, 'overtaking from behind');
  assert.equal(listen(200, north(100), (t) => [{ id: 'c', ...from(home, 3000 + 140 * t, 0), ft: 3000, heading: 0 }]).length, 0, 'ahead and pulling away');
  assert.equal(listen(200, north(100), (t) => [{ ...other(t)[0], ft: 2100, aglM: 0 }]).length, 0, 'on the ground');
  // Nor to an aeroplane that is itself on the ground or in the flare.
  assert.equal(listen(200, (t) => ({ ...north(100)(t), aglM: 40 }), other).length, 0, 'in the flare');
  assert.equal(listen(200, (t) => ({ ...north(100)(t), onGround: true, aglM: 0 }), other).length, 0, 'on the ground yourself');
}
// A sky full of them: the nearest first, and never two calls on top of each other.
{
  const many = (t) => Array.from({ length: 8 }, (_, i) => ({ id: i, ...from(home, 14000 + i * 2500 - 60 * t, (i % 2 ? 1 : -1) * 1500), ft: 3000 + (i - 4) * 200, heading: 180, type: '320' }));
  const heard = listen(400, north(80), many);
  assert.ok(heard.length >= 3, `several are said (${heard.length})`);
  for (let i = 1; i < heard.length; i += 1) assert.ok(heard[i].t - heard[i - 1].t >= GAP_S - 2.5, `room between calls (${heard[i].t - heard[i - 1].t} s)`);
  assert.equal(new Set(heard.map((h) => h.text)).size, heard.length);
}
// Round and round the same aeroplane: once in AGAIN_S.
{
  const circle = (t) => ({ ...from(home, 3000 * Math.sin(t / 40), 3000 * Math.cos(t / 40)), altFt: 3000, heading: (-t / 40 / DEG) % 360, aglM: 900, onGround: false });
  const heard = listen(AGAIN_S - 10, circle, () => [{ id: 'still', ...from(home, 0, 9000), ft: 3200, heading: 0, type: 'CNA' }]);
  assert.ok(heard.length <= 1, `said once (${heard.length})`);
}

// And a field as tower.js runs it: thirty movements an hour on one runway,
// you down the approach from 25 km and then out again on the runway heading.
function seeded(n) { let s = n; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const end = { ident: 'TEST', runway: '09', pair: 0, lat: 50, lon: 5, course: 90, lengthM: 3200, widthM: 45, elevFt: 0 };
const TYPES = ['320', '738', '319', 'E90', '77W', 'AT7'];
function hour(seed) {
  const random = seeded(seed);
  let n = 0;
  const sim = createAerodrome({ landing: end, perHour: 30, random, name: () => ({ sign: `TST ${n += 1}`, airline: 'TS', type: TYPES[n % TYPES.length] }) });
  sim.lead(900);
  const heard = [];
  let t = 0;
  let near = new Set();
  const info = createTrafficInfo({ say: (text, back) => heard.push({ t, text, back }) });
  const others = () => sim.crafts.filter((c) => Number.isFinite(c.lat)).map((c) => ({ id: c.id, lat: c.lat, lon: c.lon, ft: c.alt / FT, heading: c.heading, type: c.type, aglM: c.alt }));
  let airborne = 0;
  const step = (me) => {
    sim.update(0.5, me);
    info.update(0.5, me, others);
    airborne += 0.5;
    for (const o of others()) {
      if (o.aglM > 60 && Math.hypot((o.lat - me.lat) * M, (o.lon - me.lon) * M * Math.cos(50 * DEG)) < RANGE_M && Math.abs(o.ft - me.altFt) < LEVELS_FT) near.add(o.id);
    }
    t += 0.5;
  };
  // Three times: in on a 3° path at 70 m/s and round again from 150 m, then out at 90 m/s and 12 m/s up.
  for (let lap = 0; lap < 3; lap += 1) {
    for (let out = 25000; out > 2800; out -= 35) {
      const alt = Math.min(900, out * Math.tan(3 * DEG));
      step({ ...offset(end, -out), altFt: alt / FT, heading: 90, aglM: alt, onGround: false, speed: 70 });
    }
    for (let s = 0; s < 400; s += 0.5) {
      const alt = Math.min(1500, 150 + s * 12);
      step({ ...offset(end, -2800 + s * 90), altFt: alt / FT, heading: 90, aglM: alt, onGround: false, speed: 90 });
    }
  }
  return { heard, near: near.size, minutes: airborne / 60 };
}
let calls = 0; let nearby = 0; let minutes = 0;
for (const seed of [1, 2, 3, 4]) {
  const { heard, near, minutes: m } = hour(seed);
  if (seed === 1) console.log(heard.map((h) => `  ${String(Math.round(h.t)).padStart(5)} s  ${h.text}  /  ${h.back}`).join('\n'));
  for (let i = 1; i < heard.length; i += 1) assert.ok(heard[i].t - heard[i - 1].t >= GAP_S - 0.5);
  for (const h of heard) assert.match(h.text, /^traffic, (9|1[0-2]|[1-3]) o'clock, [1-5] miles?, ((same|opposite) direction|crossing (left to right|right to left)), /);
  calls += heard.length; nearby += near; minutes += m;
}
console.log(`four fields, ${minutes.toFixed(0)} min in the air: ${nearby} aeroplanes came within 5 NM and ${LEVELS_FT} ft, ${calls} were pointed out (${(calls / minutes * 10).toFixed(1)} per 10 min); before this, 0`);
assert.ok(calls >= 8, 'a busy field has somebody to point out');
assert.ok(calls <= nearby, 'and nobody is pointed out who is not there');
assert.ok(calls / minutes < 0.3, 'without talking all the time');
console.log('ok');
