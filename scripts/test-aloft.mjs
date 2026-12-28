#!/usr/bin/env node
// Is the wind at height the forecast's, and the wind on the runway still the
// station's?
//
//   node scripts/test-aloft.mjs
//
// No network: the forecast's answer below is the one Open-Meteo gave for
// Schiphol on 2026-12-28 at 02:00 UTC, with the station reading 274° 17 kt.
// Four things are checked:
//
//   1. the answer becomes a profile, and a height between two levels gets
//      the wind between them (350° and 010° meet at north, not at south);
//   2. weather.js mixes it in above the boundary layer only: at 200 m over
//      the ground and below, the wind is to the last decimal what it was
//      before this existed;
//   3. it is asked for gently: once, then again after half an hour or eighty
//      kilometres, and never twice in a minute when the service is down;
//   4. an aeroplane can fly in it: the PC-24 on autopilot climbs downwind
//      through the whole change without losing its speed, and at the top the
//      ground speed is the airspeed plus the wind.
import { readFile } from 'node:fs/promises';
import { JSBSimSdk } from '@0x62/jsbsim-wasm';
import { wasmBinaryUrl, wasmModuleUrl } from '@0x62/jsbsim-wasm/wasm';
import { ALOFT_LEVELS, aloftUrl, createAloft, createEase, profileFrom, windAt } from '../src/fly/aloft.js';
import { FLEET, floorFor } from '../src/fly/fleet.js';
import { holdAutopilot, wrapFdm } from '../src/fly/jsbsim.js';
import { FREE_FROM_M, FREE_FULL_M, createWeather, freeShare } from '../src/fly/weather.js';

const FT = 0.3048;
const KT = 0.514444;
const DEG = Math.PI / 180;
const DT = 1 / 60;

const SCHIPHOL = {
  latitude: 52.312, longitude: 4.756, elevation: 11,
  current: {
    time: '2026-12-28T02:00',
    wind_speed_925hPa: 42.2, wind_direction_925hPa: 296,
    wind_speed_850hPa: 42.4, wind_direction_850hPa: 303,
    wind_speed_700hPa: 50.9, wind_direction_700hPa: 288,
    wind_speed_600hPa: 66.0, wind_direction_600hPa: 295,
    wind_speed_500hPa: 82.6, wind_direction_500hPa: 301,
    wind_speed_400hPa: 85.1, wind_direction_400hPa: 307,
    wind_speed_300hPa: 109.3, wind_direction_300hPa: 301,
    wind_speed_250hPa: 116.4, wind_direction_250hPa: 300,
    wind_speed_200hPa: 114.8, wind_direction_200hPa: 303,
    wind_speed_150hPa: 80.0, wind_direction_150hPa: 300,
    wind_speed_100hPa: 45.0, wind_direction_100hPa: 290,
  },
};
const METAR_ROW = {
  icaoId: 'EHAM', name: 'Amsterdam/Schiphol', lat: 52.31, lon: 4.76, elev: -3,
  reportTime: '2026-12-28T01:55:00.000Z', wdir: 274, wspd: 17, altim: 1012,
  temp: 7, dewp: 5, visib: '10+', clouds: [{ cover: 'SCT', base: 2500 }],
};

const fails = [];
const check = (what, good, detail = '') => {
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}${detail ? `: ${detail}` : ''}`);
  if (!good) fails.push(what);
};
const near = (a, b, by) => Math.abs(a - b) <= by;
const ok = (body) => ({ ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body });

// ---- 1. the profile ------------------------------------------------------
const profile = profileFrom(SCHIPHOL);
check('every level asked for is in the profile', profile?.length === ALOFT_LEVELS.length, `${profile?.length}`);
const at300 = windAt(profile, 9164);
check('on a level it is that level', near(at300.kt, 109.3, 0.01) && near(at300.deg, 301, 0.01), `${at300.deg.toFixed(0)}° ${at300.kt.toFixed(1)} kt`);
const between = windAt(profile, (5574 + 7185) / 2);
check('between two levels it is between them', between.kt > 82 && between.kt < 86 && between.deg > 301 && between.deg < 307,
  `${between.deg.toFixed(0)}° ${between.kt.toFixed(1)} kt`);
check('below the lowest level it is the lowest', near(windAt(profile, 0).kt, 42.2, 0.01));
check('above the highest it is the highest', near(windAt(profile, 30000).kt, 45, 0.01));
const wrap = profileFrom({ current: {
  wind_speed_925hPa: 20, wind_direction_925hPa: 350, wind_speed_850hPa: 20, wind_direction_850hPa: 10,
} });
const mid = windAt(wrap, (762 + 1457) / 2);
check('350° and 010° meet at north', near(Math.cos(mid.deg * DEG), 1, 0.001) && mid.kt > 19, `${mid.deg.toFixed(1)}° ${mid.kt.toFixed(1)} kt`);
check('a wind from the west blows the air east', windAt(profileFrom({ current: {
  wind_speed_925hPa: 30, wind_direction_925hPa: 270, wind_speed_850hPa: 30, wind_direction_850hPa: 270,
} }), 1000).east > 29.9);
check('one level is not a profile', profileFrom({ current: { wind_speed_925hPa: 20, wind_direction_925hPa: 350 } }) === null);
check('no answer is no profile', profileFrom(null) === null && windAt(null, 3000) === null);
check('levels without a figure are left out', profileFrom({ current: {
  ...SCHIPHOL.current, wind_speed_500hPa: null,
} }).length === ALOFT_LEVELS.length - 1);
const url = aloftUrl(52.3123, 4.7561);
check('the question names every level, in knots',
  ALOFT_LEVELS.every(([hpa]) => url.includes(`wind_speed_${hpa}hPa`) && url.includes(`wind_direction_${hpa}hPa`)) &&
  url.includes('wind_speed_unit=kn') && url.includes('latitude=52.31&longitude=4.76'));

// ---- 2. the mix ----------------------------------------------------------
let asked = [];
let down = false;
globalThis.fetch = async (address) => {
  const where = String(address).startsWith('/metar') ? 'metar' : 'model';
  asked.push(where);
  if (down) throw new Error('network is gone');
  return where === 'metar' ? ok([METAR_ROW]) : ok(SCHIPHOL);
};
const weather = createWeather({});
await weather.refresh(52.31, 4.76, { force: true });
check('the station is the report', weather.report?.station === 'EHAM');
const steady = { gusts: false, turbulence: false };
const wind = (aglM, mslM = aglM) => weather.vector(aglM, 0, { ...steady, aloft: windAt(profile, mslM) });
const before = (aglM) => weather.vector(aglM, 0, steady);
for (const aglM of [0, 3, 30, 150, FREE_FROM_M]) {
  const a = wind(aglM);
  const b = before(aglM);
  check(`at ${aglM} m over the ground nothing has changed`, a.north === b.north && a.east === b.east && a.kt === b.kt && a.deg === b.deg,
    `${a.deg.toFixed(0)}° ${a.kt.toFixed(1)} kt`);
}
const half = wind(600);
check('at 600 m it is between the station\'s and the forecast\'s', half.kt > before(600).kt + 1 && half.kt < 42.2,
  `${half.deg.toFixed(0)}° ${half.kt.toFixed(1)} kt (was ${before(600).kt.toFixed(1)})`);
for (const [aglM, kt, deg] of [[FREE_FULL_M, 42.3, 298], [3012, 50.9, 288], [10363, 116.4, 300]]) {
  const a = wind(aglM);
  check(`at ${aglM} m it is the forecast's`, near(a.kt, kt, 0.6) && near(a.deg, deg, 1.5),
    `${a.deg.toFixed(0)}° ${a.kt.toFixed(1)} kt (was ${before(aglM).deg.toFixed(0)}° ${before(aglM).kt.toFixed(1)} kt)`);
}
check('the share rises without a step', [0, 200, 400, 600, 800, 1000, 5000].map(freeShare).every((v, i, all) => i === 0 || v >= all[i - 1]) &&
  freeShare(200) === 0 && freeShare(1000) === 1 && near(freeShare(600), 0.5, 1e-9));
// A ridge at cruise height: the ground comes up from 1,200 m under the
// aeroplane to 150 m in four seconds, stays for three and falls away again.
// The wind must not fall to the valley's and come back.
const ridge = (t) => (t < 4 ? 1200 - 1050 * (t / 4) : t < 7 ? 150 : Math.min(1200, 150 + 1050 * ((t - 7) / 4)));
for (let t = 0; t < 60; t += DT) weather.vector(1200, t, { ...steady, dt: DT, aloft: windAt(profile, 3012) });
let least = Infinity;
for (let t = 0; t < 11; t += DT) least = Math.min(least, weather.vector(ridge(t), t, { ...steady, dt: DT, aloft: windAt(profile, 3012) }).kt);
const unlagged = weather.vector(150, 0, { ...steady, aloft: windAt(profile, 3012) }).kt;
check('a ridge passing under takes a third of it at most', least > 50.9 * 0.67, `${least.toFixed(1)} of 50.9 kt (without the lag ${unlagged.toFixed(1)})`);
// Put on a runway from cruise, or on a final from cruise: no lag, the wind
// there is the station's at once.
const cruise = () => { for (let t = 0; t < 60; t += DT) weather.vector(9000, t, { ...steady, dt: DT, aloft: windAt(profile, 9164) }); };
cruise();
const parked = weather.vector(2, 0, { ...steady, dt: DT, aloft: windAt(profile, 2) });
check('from cruise onto a runway: the windsock\'s wind at once', parked.kt === before(2).kt, `${parked.kt.toFixed(1)} kt`);
cruise();
const final = weather.vector(180, 0, { ...steady, dt: DT, aloft: windAt(profile, 180) });
check('from cruise onto a final: the station\'s wind at once', final.kt === before(180).kt, `${final.kt.toFixed(1)} kt`);
// A descent at 700 ft/min from 1,000 m arrives at 200 m with the forecast gone.
let h = 1000;
let last = null;
for (let t = 0; h > 200; t += DT) { h -= 3.5 * DT; last = weather.vector(h, 0, { ...steady, dt: DT, aloft: windAt(profile, h) }); }
check('a descent arrives at 200 m with the station\'s wind', near(last.kt, before(200).kt, 0.3), `${last.kt.toFixed(2)} against ${before(200).kt.toFixed(2)} kt`);
check('without a forecast it is the old wind at any height', before(5000).kt === before(700).kt && near(before(5000).kt, 17 * (60 ** 0.143), 0.01),
  `${before(5000).kt.toFixed(1)} kt`);
const gusty = weather.vector(5000, 11, { turbulence: false, aloft: windAt(profile, 5574) });
check('the station\'s gusts do not reach the free air', near(gusty.kt, 82.6, 0.01));

// ---- 3. asked for gently -------------------------------------------------
let now = Date.parse('2026-12-28T02:00:00Z');
const realNow = Date.now;
Date.now = () => now;
process.on('exit', () => { Date.now = realNow; });
const quiet = console.warn;
console.warn = () => {};
const aloft = createAloft();
asked = [];
check('nothing before the first answer', aloft.at(3000) === null);
await aloft.refresh(52.31, 4.76);
check('one request', asked.length === 1 && near(aloft.at(9164).kt, 109.3, 0.01), `${asked.length}`);
for (let tick = 0; tick < 120; tick += 1) { now += 5000; await aloft.refresh(52.31, 4.76); }
check('ten minutes on the spot: no more', asked.length === 1, `${asked.length}`);
now += 21 * 60 * 1000;
await aloft.refresh(52.31, 4.76);
check('after half an hour: one more', asked.length === 2, `${asked.length}`);
now += 2 * 60 * 1000;
await aloft.refresh(52.31, 5.5);
check('fifty kilometres on: none', asked.length === 2, `${asked.length}`);
await aloft.refresh(52.31, 6.1);
check('ninety kilometres on: one more', asked.length === 3, `${asked.length}`);
down = true;
asked = [];
now += 31 * 60 * 1000;
for (let tick = 0; tick < 24; tick += 1) { await aloft.refresh(52.31, 6.1); now += 5000; }
check('two minutes with the service down: two attempts', asked.length === 2, `${asked.length}`);
check('and the wind it had is still there', near(aloft.at(9164)?.kt ?? 0, 109.3, 0.01));
down = false;
aloft.moved(52.4, 6.2);
check('put down next door: the profile stays', aloft.at(9164) !== null);
aloft.moved(-33.9, 151.2);
check('put down on another continent: it goes', aloft.at(9164) === null);
asked = [];
const late = aloft.refresh(-33.9, 151.2);
check('and the next tick asks, the minute notwithstanding', asked.length === 1);
aloft.moved(40.6, -73.8);
await late;
check('an answer for a place you have left is not used', aloft.at(9164) === null);
await aloft.refresh(0, 179.9);
now += 2 * 60 * 1000;
asked = [];
await aloft.refresh(0, -179.9);
check('the date line is not a continent away', asked.length === 0);
console.warn = quiet;
Date.now = realNow;

// ---- 4. flown ------------------------------------------------------------
const type = FLEET.pc24;
const sdk = await JSBSimSdk.create({ moduleUrl: wasmModuleUrl, wasmUrl: wasmBinaryUrl, log: { console: false } });
const read = (path) => readFile(new URL(`../public/fdm/${path}`, import.meta.url), 'utf8');
for (const path of type.files) sdk.writeDataFile(path, await read(path));
sdk.configurePaths({ rootDir: '/runtime', aircraftPath: 'aircraft', enginePath: 'engine', systemsPath: 'systems' });
if (!sdk.loadModel(type.model)) throw new Error(`JSBSim refused the ${type.name}`);
sdk.setDt(1 / 120);
const clean = floorFor(type, 0, false);
// Downwind, so that every metre climbed is more tailwind and less airspeed:
// 31 kt behind at the start, 51 kt at the top.
const course = 115;
const fdm = wrapFdm(sdk, type, {
  lat: 52.31, lon: 4.76, alt: 150, groundHeight: 0, heading: course,
  speed: clean + 40, onGround: false, gear: false, flaps: 0, throttle: 0.7,
});
const a = fdm.aircraft;
const target = { heading: course * DEG, alt: 3012, speed: Math.round(clean + 40), free: true };
let slowest = Infinity;
let steepest = 0;
let top = null;
const fresh = createWeather({});
await fresh.refresh(52.31, 4.76, { force: true });
for (let t = 0; t < 420; t += DT) {
  fdm.setWind(fresh.vector(a.agl, t, { ...steady, dt: DT, aloft: windAt(profile, a.alt) }));
  const auto = holdAutopilot(fdm, target, DT);
  fdm.step({
    law: 'assist', pitch: 0, roll: 0, yaw: 0, trim: 0,
    attitude: auto.attitude, throttle: auto.throttle ?? 1, handThrottle: auto.throttle == null,
  }, DT, 0);
  if (!Number.isFinite(a.alt)) throw new Error('the model stopped answering');
  if (t > 5) {
    slowest = Math.min(slowest, a.kias);
    steepest = Math.max(steepest, Math.abs(a.bank) / DEG);
  }
  if (t > 400) top = { alt: a.alt, tas: a.speed / KT, gs: a.groundSpeed / KT, kias: a.kias };
}
fdm.destroy?.();
check('it reaches the height', near(top.alt, 3012, 60), `${(top.alt / FT).toFixed(0)} ft`);
check('the climb through the change never costs the speed', slowest > clean + 25, `slowest ${slowest.toFixed(0)} kt, asked ${clean + 40}, clean minimum ${clean}`);
check('wings near level throughout', steepest < 10, `${steepest.toFixed(1)}°`);
const tail = -50.9 * Math.cos((288 - course) * DEG);
check('at the top the ground speed is the airspeed plus the wind', near(top.gs - top.tas, tail, 3),
  `TAS ${top.tas.toFixed(0)} kt, over the ground ${top.gs.toFixed(0)} kt, wind behind ${tail.toFixed(0)} kt`);

// ---- 5. never all at once ------------------------------------------------
// An A320 at 30,000 ft with nobody touching the speed, and the forecast's
// 109 kt from behind arriving a few seconds in; then Wind off.
const jet = FLEET.a320;
const jetSdk = await JSBSimSdk.create({ moduleUrl: wasmModuleUrl, wasmUrl: wasmBinaryUrl, log: { console: false } });
for (const path of jet.files) jetSdk.writeDataFile(path, await read(path));
jetSdk.configurePaths({ rootDir: '/runtime', aircraftPath: 'aircraft', enginePath: 'engine', systemsPath: 'systems' });
if (!jetSdk.loadModel(jet.model)) throw new Error(`JSBSim refused the ${jet.name}`);
jetSdk.setDt(1 / 120);
const floor = floorFor(jet, 0, false);
const arriving = (eased, seconds = 200) => {
  const plane = wrapFdm(jetSdk, jet, {
    lat: 52.31, lon: 4.76, alt: 9164, groundHeight: 0, heading: 121,
    speed: 270, onGround: false, gear: false, flaps: 0, throttle: 0.7,
  });
  const ease = createEase();
  const hold = { heading: 121 * DEG, alt: 9164, speed: 270, free: true };
  let low = Infinity;
  let high = 0;
  let there = 0;
  for (let t = 0; t < seconds; t += DT) {
    const on = t > 5 && t < 110;
    const raw = on ? fresh.vector(9164, t, { ...steady, dt: DT, aloft: windAt(profile, 9164) }) : null;
    const given = eased ? ease.apply(raw, DT) : raw;
    plane.setWind(given ?? {});
    if (t < 109) there = given?.kt ?? 0;
    const auto = holdAutopilot(plane, hold, DT);
    plane.step({
      law: 'assist', pitch: 0, roll: 0, yaw: 0, trim: 0,
      attitude: auto.attitude, throttle: auto.throttle ?? 1, handThrottle: auto.throttle == null,
    }, DT, 0);
    low = Math.min(low, plane.aircraft.kias);
    high = Math.max(high, plane.aircraft.kias);
  }
  return { low, high, there, left: ease.apply(null, 0)?.kt ?? 0 };
};
const eased = arriving(true);
const slammed = arriving(false, 20);
check('109 kt of tailwind arriving at cruise does not take the wing away', eased.low > floor + 10,
  `slowest ${eased.low.toFixed(0)} kt, clean minimum ${floor}; all at once it was ${slammed.low.toFixed(0)}`);
check('nor does switching it off overspeed it', eased.high < jet.vmo, `fastest ${eased.high.toFixed(0)} kt, limit ${jet.vmo}`);
check('it is all there in the end, and all gone after', near(eased.there, 109.3, 0.1) && eased.left === 0, `${eased.there.toFixed(1)} kt, then ${eased.left}`);
const still = createEase();
const ground = fresh.vector(2, 0, steady);
check('on the ground the wind is there at once', still.apply(ground, DT, true) === ground);

if (fails.length) {
  console.error(`\n${fails.length} van de controles faalde.`);
  process.exit(1);
}
console.log('\nAlles goed.');
