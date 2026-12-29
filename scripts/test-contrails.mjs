#!/usr/bin/env node
// Does an aeroplane leave a trail when a real one would, and where it flew?
//
//   npm run test:contrails
//
// No network and no browser: the criterion against published figures, the
// forecast's answer for four places on 2026-12-28 as Open-Meteo gave it, and
// the real route table for where the trails lie and how many there are.
import { readFile } from 'node:fs/promises';
import { profileFrom } from '../src/fly/aloft.js';
import { TRAILS } from '../src/fly/air.js';
import {
  HIGH_FT, MOST, MOST_LIFE_S, MOST_TOUCH, airAt, criticalC, lifeS, overIce, overWater, pressureAt, trailAir, trailOf, weights,
} from '../src/fly/contrails.js';
import { distanceKm, flightState, flightsOn, routeSchedule } from '../src/fly/movements.js';

const fails = [];
const check = (what, good, detail = '') => {
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}${detail ? `: ${detail}` : ''}`);
  if (!good) fails.push(what);
};
const near = (a, b, by) => Math.abs(a - b) <= by;

// ---- 1. when -------------------------------------------------------------
// Water and ice at -40 °C: 0.189 and 0.128 hPa (the WMO tables).
check('saturation at -40 °C', near(overWater(-40), 0.189, 0.004) && near(overIce(-40), 0.128, 0.003),
  `${overWater(-40).toFixed(3)} and ${overIce(-40).toFixed(3)} hPa`);
check('the pressure at 36,000 ft', near(pressureAt(36000 * 0.3048), 227.3, 1), `${pressureAt(36000 * 0.3048).toFixed(1)} hPa`);
const wet = criticalC(250, 1); const dry = criticalC(250, 0);
check('at 250 hPa between about -51 °C in dry air and -41 °C in wet', near(wet, -41.3, 0.7) && near(dry, -51, 1.5), `${dry.toFixed(1)} and ${wet.toFixed(1)} °C`);
check('damper air may be warmer, all the way', [0, 0.2, 0.4, 0.6, 0.8, 1].map((u) => criticalC(250, u)).every((t, i, all) => !i || t > all[i - 1]));
check('higher up it has to be colder', criticalC(200, 0.5) < criticalC(300, 0.5));
check('dry air: half a minute; saturated: the longest', lifeS(0) < 30 && lifeS(1) === MOST_LIFE_S && lifeS(1.4) === MOST_LIFE_S && lifeS(0.5) < lifeS(0.8));

// Temperature and humidity at 400, 300, 250, 200 and 150 hPa. The 300, 250
// and 200 are the service's answer; the outer two are filled in from those.
const day = (rows) => {
  const current = {};
  [400, 300, 250, 200, 150].forEach((hpa, i) => {
    Object.assign(current, {
      [`wind_speed_${hpa}hPa`]: 50, [`wind_direction_${hpa}hPa`]: 270,
      [`temperature_${hpa}hPa`]: rows[i][0], [`relative_humidity_${hpa}hPa`]: rows[i][1],
    });
  });
  return trailAir(profileFrom({ current }));
};
const PLACES = {
  Amsterdam: day([[-32, 60], [-46, 60], [-53.5, 80], [-58.5, 30], [-58, 5]]),
  'New York': day([[-28, 10], [-40, 6], [-44.5, 4], [-47, 3], [-52, 3]]),
  Singapore: day([[-14, 60], [-28.5, 60], [-37.5, 62], [-50.5, 48], [-66, 40]]),
  Helsinki: day([[-40, 40], [-52, 22], [-51.5, 9], [-50.5, 3], [-51, 3]]),
};
const FL = (n) => n * 100 * 0.3048;
for (const [name, lives] of Object.entries(PLACES)) {
  console.log(`      ${name.padEnd(10)} ${[260, 300, 340, 380, 410].map((n) => `FL${n} ${Math.round(lives(FL(n)))} s`).join('  ')}`);
}
check('Amsterdam that night, damp at 250 hPa: the longest at FL340', PLACES.Amsterdam(FL(340)) === MOST_LIFE_S);
check('New York, dry and mild: none at any level', [260, 300, 340, 380].every((n) => PLACES['New York'](FL(n)) === 0));
check('Singapore: too warm for one below FL380', [260, 300, 340, 370].every((n) => PLACES.Singapore(FL(n)) === 0));
check('Helsinki, cold and dry: a short one', PLACES.Helsinki(FL(320)) > 15 && PLACES.Helsinki(FL(320)) < 60);
const none = trailAir(null);
check('no forecast: the standard atmosphere, a short one at FL360 and none at FL200', none(FL(360)) > 20 && none(FL(360)) < 120 && none(FL(200)) === 0, `${Math.round(none(FL(360)))} s`);
check('a forecast without temperatures is no forecast', airAt(profileFrom({ current: {
  wind_speed_300hPa: 50, wind_direction_300hPa: 270, wind_speed_250hPa: 50, wind_direction_250hPa: 270,
} }), 11000).tempC === -56.5);
check('never one near the ground', none(0) === 0 && none(-50) === 0 && PLACES.Amsterdam(3000) === 0);

// ---- 2. where ------------------------------------------------------------
const table = JSON.parse(await readFile(new URL('../public/airports/routes.json', import.meta.url)));
const entries = [];
for (let i = 0; i < table.routes.length; i += 5) entries.push(routeSchedule(table, i));
const seconds = Date.UTC(2026, 11, 28, 10) / 1000;
const lives = PLACES.Amsterdam;
let count = 0; let gap = 0; let long = 0; let low = Infinity; let bad = 0; let climbing = 0; let down = 0; let jump = 0; let drift = 0;
for (const entry of entries) {
  if (entry.km < 300) continue;
  for (const flight of flightsOn(table, entry, seconds)) {
    const now = flightState(table, flight);
    const trail = trailOf(table, flight, seconds, lives);
    if (!trail) {
      if (lives(now.alt)) bad += 1;
      continue;
    }
    count += 1;
    const { head, tail } = trail;
    if (![head.lat, head.lon, head.alt, head.age, tail.lat, tail.lon, tail.alt, tail.age, trail.phase, trail.life].every(Number.isFinite) || tail.age <= head.age) bad += 1;
    if (lives(now.alt)) gap = Math.max(gap, distanceKm(now.lat, now.lon, head.lat, head.lon) * 1000);
    else down += 1;
    long = Math.max(long, distanceKm(head.lat, head.lon, tail.lat, tail.lon));
    low = Math.min(low, head.alt, tail.alt);
    if (now.vsFt > 300 && tail.age < trail.life - 1) climbing += 1;
    // A frame later it has hardly changed, and its pattern stands still.
    const next = trailOf(table, flight, seconds + 1 / 60, lives);
    if (next && next.life === trail.life) {
      jump = Math.max(jump, distanceKm(tail.lat, tail.lon, next.tail.lat, next.tail.lon) * 1000);
      drift = Math.max(drift, Math.abs((next.phase - trail.phase) - distanceKm(head.lat, head.lon, next.head.lat, next.head.lon) * 1000));
    }
  }
}
check('trails over a fifth of the route table at 10:00 UTC, all of them whole', count > 500 && bad === 0, `${count}, ${bad} bad`);
check('each begins just behind its aeroplane', gap > 30 && gap < 80, `at most ${gap.toFixed(0)} m`);
check('and is at most a hundred kilometres or so', long > 60 && long < 115, `${long.toFixed(0)} km`);
check('none lower than where the air is cold enough', low > 7000, `${low.toFixed(0)} m`);
check('one still climbing begins where the cold air does', climbing > 0, `${climbing}`);
check('one that came down out of it leaves it behind', down > 0, `${down}`);
check('its far end moves on with it and does not jump', jump < 60, `${jump.toFixed(1)} m in a frame`);
check('the pattern along it stands still in the air', drift < 1, `${drift.toFixed(2)} m`);

// ---- 3. how many ---------------------------------------------------------
check('the shader has room for the most there are', MOST <= TRAILS && MOST_TOUCH < MOST);
check('nobody up there: nothing', weights([], MOST, 130).length === 0);
const w = weights([5, 20, 60, 100, 129], 16, 130);
check('fading towards the edge of what the traffic knows', w[0] === 1 && w[1] === 1 && w[4] < 0.05 && w[3] < 1, w.map((v) => v.toFixed(2)).join(' '));
const crowd = Array.from({ length: 17 }, (_, i) => 10 + i * 5);
check('and towards the first one there is no room for', weights(crowd, 16, 130).length === 16 && weights(crowd, 16, 130)[15] < 0.3 && weights(crowd, 16, 130)[0] === 1);
let steepest = 0;
for (let d = 60; d < 130; d += 0.1) steepest = Math.max(steepest, Math.abs(weights([d], 16, 130)[0] - weights([d + 0.1], 16, 130)[0]));
check('without a step', steepest < 0.01);
const all = [];
const over = (lat, lon, utc) => {
  let n = 0;
  for (let i = 0; i < table.routes.length; i += 1) {
    if (table.routes[i][4] < 300) continue;
    all[i] ??= routeSchedule(table, i);
    for (const f of flightsOn(table, all[i], utc)) {
      const s = flightState(table, f);
      if (s.ft > HIGH_FT && distanceKm(lat, lon, s.lat, s.lon) < 130) n += 1;
    }
  }
  return n;
};
const seen = { Chambery: over(45.64, 5.88, seconds), Schiphol: over(52.31, 4.76, seconds), Herning: over(56.18, 9.04, seconds) };
check('there is somebody up there over western Europe in the morning', Object.values(seen).every((n) => n > 0), JSON.stringify(seen));

if (fails.length) { console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`); process.exit(1); }
console.log('\nDe strepen staan waar ze horen.');
