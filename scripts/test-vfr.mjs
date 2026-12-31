#!/usr/bin/env node
// Who stays on the ground in what weather: src/fly/vfr.js, on paper, and then
// a grass strip flown through a clear day and a day of fog.
//
//   node scripts/test-vfr.mjs
import assert from 'node:assert/strict';
import { createAerodrome } from '../src/fly/aerodrome.js';
import { fieldTraffic, jetShare, lightShare, localHour, perHour } from '../src/fly/movements.js';
import { sunPosition } from '../src/fly/sun.js';
import { MODEL_VIS_FLOOR_M } from '../src/fly/weather.js';
import { ceilingFt, cleared, flightCategory, hourIn, lightFlying, mayGo, seeingM } from '../src/fly/vfr.js';

let failed = 0;
const check = (what, ok, detail = '') => {
  console.log(`${ok ? '  ok ' : 'FOUT '} ${what}${detail ? ` (${detail})` : ''}`);
  if (!ok) failed += 1;
};
const near = (a, b) => Math.abs(a - b) < 1e-9;

// A report the way weather.js makes one from a METAR: `cloud` as written.
const metar = (cloud, visM, more = {}) => ({
  source: 'metar', windKt: 5, gustKt: null, visM, wx: '',
  cloudsFt: cloud.split(' ').filter(Boolean).map((c) => ({ cover: c.slice(0, 3), baseFt: Number(c.slice(3)) * 100 })),
  ...more,
});

console.log('What the sky is called');
assert.equal(ceilingFt(metar('FEW008 SCT015', 9999)), Infinity);
assert.equal(ceilingFt(metar('FEW008 BKN015 OVC030', 9999)), 1500);
assert.equal(ceilingFt({ cover: 'OVX', cloudsFt: [] }), 100);
assert.equal(ceilingFt(null), Infinity);
assert.equal(seeingM({ source: 'model', visM: MODEL_VIS_FLOOR_M }), Infinity);
assert.equal(seeingM({ source: 'metar', visM: 8000 }), 8000);
for (const [cloud, vis, want] of [
  ['', 9999, 'VFR'], ['FEW010 SCT020', 16093, 'VFR'], ['BKN035', 9999, 'VFR'],
  ['BKN030', 9999, 'MVFR'], ['OVC015', 9999, 'MVFR'], ['', 8000, 'MVFR'], ['', 8047, 'MVFR'], ['', 5000, 'MVFR'], ['BKN010', 9999, 'MVFR'],
  ['BKN009', 9999, 'IFR'], ['OVC005', 9999, 'IFR'], ['', 4000, 'IFR'], ['', 1600, 'IFR'],
  ['OVC004', 9999, 'LIFR'], ['', 800, 'LIFR'], ['OVC002', 300, 'LIFR'],
]) assert.equal(flightCategory(metar(cloud, vis)), want, `${cloud || 'clear'} ${vis} m`);
assert.equal(flightCategory(null), 'VFR');
// A forecast model's eight kilometres is its floor, not a measurement.
assert.equal(flightCategory({ source: 'model', visM: MODEL_VIS_FLOOR_M, cloudsFt: [] }), 'VFR');
assert.equal(flightCategory({ source: 'model', visM: MODEL_VIS_FLOOR_M, cloudsFt: [{ cover: 'OVC', baseFt: 600, band: 'low' }] }), 'IFR');
check('the four categories are where the FAA puts them', true);

console.log('\nWho flies in it');
const runway = (surface, lengthFt, lighted) => ({ surface, lengthFt, lighted });
const grassField = { ident: 'GRAS', runways: [runway('soft', 2000, false)] };
const clubField = { ident: 'CLUB', runways: [runway('hard', 2600, true)] };
const airport = { ident: 'PORT', runways: [runway('hard', 6500, true)] };
const clear = metar('FEW040', 9999);
const marginal = metar('BKN020', 9999);
const low = metar('OVC007', 9999);
const fog = metar('OVC001', 200, { wx: 'FG' });
const mist = metar('BKN004', 1400, { wx: 'BR' });
{
  const f = (r, field, sun) => lightFlying(r, field, sun);
  check('a clear day: everybody', f(clear, grassField).piston === 1 && f(clear, grassField).jet === 1 && f(null, grassField).piston === 1);
  check('marginal: half of the propellers, all of the jets', f(marginal, grassField).piston === 0.5 && f(marginal, airport).jet === 1);
  check('a deck at 700 ft: nobody off the grass, a tenth where there is an approach', f(low, grassField).piston === 0 && f(low, clubField).piston === 0
    && near(f(low, airport).piston, 0.1) && f(low, airport).jet === 1);
  check('under 500 ft or a mile: no propeller anywhere, half of the jets', f(mist, airport).piston === 0 && f(mist, airport).jet === 0.5);
  check('fog: nobody', f(fog, airport).piston === 0 && f(fog, airport).jet === 0, f(fog, airport).category);
  const wind = (kt, gust = null) => f({ ...clear, windKt: kt, gustKt: gust }, grassField).piston;
  check('wind: all of them to 25 kt, none from 35, and it is the gust that counts', wind(25) === 1 && near(wind(30), 0.5) && wind(35) === 0 && wind(40) === 0 && near(wind(12, 30), 0.5),
    `${wind(20)}, ${wind(30)}, ${wind(36)}`);
  check('a thunderstorm at the field keeps them down, one in the vicinity does not',
    f({ ...clear, wx: '+TSRA' }, airport).piston === 0 && f({ ...clear, wx: 'VCTS' }, airport).piston === 1 && f({ ...clear, wx: '-FZRA' }, airport).piston === 0
    && f({ ...clear, wx: '-RA' }, airport).piston === 1);
  check('after dark: nobody where no runway is lit, a quarter where one is', f(clear, grassField, -10).piston === 0 && f(clear, grassField, -10).jet === 0
    && f(clear, clubField, -10).piston === 0.25 && f(clear, airport, -10).jet === 1);
  check('and dusk is the six degrees between', f(clear, grassField, 0).piston === 1 && near(f(clear, grassField, -3).piston, 0.5) && f(clear, grassField, -6).piston === 0
    && near(f(clear, clubField, -3).piston, 0.625));
  let wrong = 0;
  for (const r of [clear, marginal, low, mist, fog]) for (const fld of [grassField, clubField, airport]) for (let sun = -12; sun <= 30; sun += 3) {
    const { piston, jet } = f(r, fld, sun);
    if (!(piston >= 0 && piston <= 1 && jet >= 0 && jet <= 1)) wrong += 1;
  }
  check('always a share between none and all', wrong === 0);
}

console.log('\nWhat is left of an hour');
{
  const all = { piston: 1, jet: 1 };
  const none = { piston: 0, jet: 0 };
  const a = hourIn(20, 0.6, 0.25, all);
  check('good weather changes nothing', near(a.perHour, 20) && near(a.light, 0.6) && near(a.jets, 0.25));
  const b = hourIn(20, 0.6, 0.25, none);
  check('with nobody flying the airliners are what is left', near(b.perHour, 8) && b.light === 0 && b.jets === 0);
  const c = hourIn(20, 0.6, 0.25, { piston: 0, jet: 1 });
  check('with only the jets flying every light aircraft is one', near(c.perHour, 8 + 3) && near(c.light, 3 / 11) && c.jets === 1);
  const d = hourIn(12, 1, 0, none);
  check('a strip of Cessnas in fog has no movements at all', d.perHour === 0 && d.light === 0);
  const e = hourIn(0, 0, 0.3, all);
  check('and an hour with nothing in it stays that', e.perHour === 0 && e.light === 0);
}

// --- Flown ------------------------------------------------------------------
// A grass strip in the Netherlands, the way tower.js opens one: movements.js
// for how many, vfr.js for who of them, aerodrome.js to fly it.
console.log('\nA grass strip, one day in June, from 08:00 to 16:00 by the sun');
const seeded = (n) => { let s = n; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
const strip = { ident: 'EHXX', lat: 52.5, lon: 6, country: 'NL', runways: [runway('soft', 2300, false)] };
const end = { ident: 'EHXX', runway: '09', pair: 0, lat: 52.5, lon: 6, course: 90, lengthM: 700, widthM: 30, elevFt: 0 };
const busy = fieldTraffic(null, strip);
const jets = jetShare(busy, strip);
/** Flies `hours` from this UTC instant under one sky; what took off and landed. */
function fly(sky, startMs, hours, { gate = true, traffic = busy } = {}) {
  let clock = 0;
  const sunAt = (t) => sunPosition(startMs + t * 1000, strip.lat, strip.lon).elevationDeg;
  const hour = (ahead = 0) => {
    const local = localHour(strip.lon, startMs / 1000 + clock + ahead);
    const flying = gate ? lightFlying(sky, strip, sunAt(clock + ahead)) : { piston: 1, jet: 1 };
    return hourIn(perHour(traffic, local), lightShare(traffic, local), jets, flying);
  };
  const heard = {};
  let n = 0;
  let late = 0; // set out after the end of civil twilight
  const made = createAerodrome({
    landing: end, departures: [end], graph: { taxiways: 0 }, apron: { side: 1, airline: false }, perHour: (ahead) => hour(ahead).perHour, parked: 3,
    random: seeded(7), say: (kind) => { heard[kind] = (heard[kind] ?? 0) + 1; },
    name: () => { if (clock > 0 && sunAt(clock) < -6) late += 1; return { sign: `PH-${(n += 1)}`, type: 'CNA' }; },
  });
  const parked = made.crafts.filter((c) => c.phase === 'parked').length;
  let moving = 0;
  for (; clock < hours * 3600; clock += 0.5) {
    made.update(0.5);
    if (made.crafts.some((c) => c.phase !== 'parked')) moving += 0.5;
  }
  return { landed: heard.vacated ?? 0, left: heard.airborne ?? 0, parked, still: made.crafts.filter((c) => c.phase === 'parked').length, moving, late };
}
{
  // 08:00 by the sun at 6° east is 07:36 UTC.
  const june = Date.UTC(2026, 5, 20, 7, 36);
  const said = (r) => `${r.landed} landed, ${r.left} took off, somebody moving ${Math.round(r.moving / 60)} min`;
  const good = fly(clear, june, 8);
  const before = fly(fog, june, 8, { gate: false });
  const foggy = fly(fog, june, 8);
  const lowDeck = fly(low, june, 8);
  const half = fly(marginal, june, 8);
  check('on a clear day it is flown from', good.landed >= 3 && good.left >= 3, said(good));
  check('in fog it was flown from just the same', before.landed === good.landed && before.left === good.left, said(before));
  check('and now nobody moves, and the aeroplanes stand where they stood', foggy.landed === 0 && foggy.left === 0 && foggy.moving === 0 && foggy.parked > 0 && foggy.still === foggy.parked,
    `${said(foggy)}; ${foggy.still} of ${foggy.parked} parked`);
  check('nor under an overcast at 700 ft', lowDeck.landed + lowDeck.left === 0, said(lowDeck));
  check('under a broken deck at 2,000 ft fewer fly', half.landed + half.left > 0 && half.landed + half.left < (good.landed + good.left) * 0.8, said(half));

  // December, and a busy club: 200 movements a day. The sun sets at 15:24 UTC
  // there, civil twilight ends at 16:12, and movements.js flies until eight.
  console.log('\nA busy strip on 30 December, from 14:00 to 20:00 by the sun (dark from 16:36)');
  const club = fieldTraffic(null, strip, [200, 0, 0]);
  const december = Date.UTC(2026, 11, 30, 13, 36);
  const was = fly(clear, december, 6, { gate: false, traffic: club });
  const now = fly(clear, december, 6, { traffic: club });
  check('it was flown from in the dark', was.late >= 5, `${said(was)}; ${was.late} set out after dusk`);
  check('and now nobody sets out after dusk', now.late === 0 && now.landed + now.left > 0 && now.landed + now.left < was.landed + was.left, `${said(now)}; ${now.late}`);
}

// --- Beside airliners ---------------------------------------------------------
// There the hour is never empty, so the departures have to leave the grounded
// ones on their stands.
console.log('\nAn airport with airliners and Cessnas on the stands, four hours');
{
  const long = { ...end, lengthM: 2500, widthM: 45 };
  const mixed = (sky, gate = true) => {
    const flying = lightFlying(sky, airport);
    const left = { CNA: 0, '73H': 0 };
    let n = 0; let starting = true;
    const made = createAerodrome({
      landing: long, departures: [long], graph: { taxiways: 0 }, apron: { side: 1, airline: true }, perHour: () => 8, parked: 12, random: seeded(7),
      say: (kind, c) => { if (kind === 'airborne') left[c.type] += 1; },
      name: () => { n += 1; const ga = starting && n % 2; return { sign: `S${n}`, airline: ga ? 'ga1' : 'KLM', type: ga ? 'CNA' : '73H' }; },
      ...(gate && { goes: (c) => (c.airline === 'ga1' ? mayGo(c.type, flying, 0.5) : 2) }),
    });
    starting = false;
    for (let t = 0; t < 4 * 3600; t += 0.5) made.update(0.5);
    return { ...left, still: made.crafts.filter((c) => c.type === 'CNA' && c.phase === 'parked').length };
  };
  const was = mixed(fog, false); const now = mixed(fog); const good = mixed(clear);
  check('in fog the Cessnas used to leave between the airliners', was.CNA > 0, `${was.CNA} Cessnas, ${was['73H']} airliners`);
  check('and now they stay and the airliners go', now.CNA === 0 && now.still === was.CNA && now['73H'] >= 8, `${now.CNA} Cessnas, ${now['73H']} airliners, ${now.still} Cessnas parked`);
  check('and on a clear day they leave as they did', good.CNA === was.CNA && good['73H'] === was['73H'], `${good.CNA} and ${good['73H']}`);
  check('a jet goes by the share of the jets', mayGo('CNJ', { piston: 0, jet: 1 }, 0.9) === 2 && mayGo('CNA', { piston: 0, jet: 1 }, 0) === 0 && mayGo('CNA', { piston: 0.1, jet: 1 }, 0.5) === 1);
}

console.log('\nWhen a field is started again');
check('fog that lifts, but not half to all, nor by night', cleared(0, 1) && cleared(0.1, 0.5) && !cleared(0.5, 1) && !cleared(0, 0.25) && !cleared(1, 1));

if (failed) { console.error(`\n${failed} FOUT`); process.exit(1); }
console.log('\nAlles klopt.');
