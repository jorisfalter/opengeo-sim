#!/usr/bin/env node
// The route planner: beacons on the way, runway and fuel, and whether what it
// promises is what the flight model then does.
//
//   node scripts/test-routeplan.mjs
import { readFileSync } from 'node:fs';
import { JSBSimSdk } from '@0x62/jsbsim-wasm';
import { wasmBinaryUrl, wasmModuleUrl } from '@0x62/jsbsim-wasm/wasm';
import { FLEET } from '../src/fly/fleet.js';
import { wrapFdm } from '../src/fly/jsbsim.js';
import { distanceBetween } from '../src/fly/plan.js';
import {
  TAKEOFF_MARGIN, cruiseFor, dispatch, mostFuelFor, routeAlong, routeLength, runwayNeeded, tripNeeds,
} from '../src/fly/routeplan.js';

let failed = 0;
const check = (ok, text) => { console.log(`  ${ok ? 'ok ' : 'NOT'} ${text}`); if (!ok) failed += 1; };
const json = (path) => JSON.parse(readFileSync(new URL(`../public/${path}`, import.meta.url), 'utf8'));
const beacons = json('airports/navaids.json').navaids.map(([ident, name, lat, lon, mhz]) => ({ ident, name, lat, lon, mhz }));
const { types } = json('fly/performance.json');
const F = {
  EBZW: [51.0154, 5.52647], LFPM: [48.6047, 2.67112], EGLL: [51.47, -0.46], LIRF: [41.8, 12.24],
  GCRR: [28.945, -13.605], GCFV: [28.45, -13.86], NZAA: [-37, 174.8], NFFN: [-17.75, 177.44], PHNL: [21.32, -157.92],
};
const at = (id) => ({ lat: F[id][0], lon: F[id][1] });
const route = (a, b) => {
  const via = routeAlong(at(a), at(b), beacons);
  const points = [at(a), ...via, at(b)];
  return { via, points, ratio: routeLength(points) / distanceBetween(at(a), at(b)) };
};

console.log('The way');
const genk = route('EBZW', 'LFPM');
check(genk.via.length >= 2 && genk.ratio < 1.08, `Zwartberg to Melun by ${genk.via.map((b) => b.ident).join(' ')}, ${((genk.ratio - 1) * 100).toFixed(1)} % further than straight`);
const rome = route('EGLL', 'LIRF');
check(rome.via.length >= 6 && rome.ratio < 1.05, `Heathrow to Rome by ${rome.via.map((b) => b.ident).join(' ')}`);
check(route('GCRR', 'GCFV').via.length === 0, 'Lanzarote to Fuerteventura is too short for a beacon');
check(route('NZAA', 'PHNL').via.length === 0, 'no beacons across an ocean, and no error either');
for (const { points } of [genk, rome]) {
  const to = points.at(-1);
  check(points.every((p, i) => !i || distanceBetween(p, to) < distanceBetween(points[i - 1], to)), 'every beacon is nearer than the last one');
}

console.log('Runway and fuel');
const pc24 = types.pc24;
const field = (metres, more = {}) => ({ ident: 'TEST', runway: '03', metres, elevM: 0, soft: false, headKt: 0, tempC: 15, ...more });
const need = (more = {}) => runwayNeeded(pc24, 'takeoff', { kg: 7000, refKt: 95, ...more });
check(need({ elevM: 1700 }) > need() * 1.2, 'thin air wants more runway');
check(need({ tempC: 35 }) > need({ tempC: 0 }), 'so does a hot day');
check(need({ headKt: 20 }) < need() && need({ headKt: -10 }) > need(), 'a headwind helps and a tailwind hurts');
const most = mostFuelFor(pc24, 700, { refKt: 95 });
check(most > 0 && most < pc24.tankKg && Math.abs(runwayNeeded(pc24, 'takeoff', { kg: pc24.zeroFuelKg + most, refKt: 95 }) - 700) < 2, `700 m allows ${Math.round(most)} kg`);
check(mostFuelFor(pc24, 300, { refKt: 95 }) === null, '300 m allows none');
const short = tripNeeds(pc24, 300000, 6000);
const long = tripNeeds(pc24, 1500000, 12000);
check(short.block < long.block && long.block > long.trip, `300 km takes ${Math.round(short.trip)} kg and ${Math.round(short.seconds / 60)} min, 1,500 km ${Math.round(long.trip)} kg`);
check(cruiseFor(pc24, 200000) < cruiseFor(pc24, 1500000), 'a short hop is flown lower');
const ask = (from, to, metres, fuel = null) => dispatch(pc24, FLEET.pc24, { from, to, metres, altM: cruiseFor(pc24, metres), fuel });
check(ask(field(2000), field(2000), 350000).go === 'yes', 'two long runways: go');
check(ask(field(500), field(2000), 350000).go === 'no', 'a 500 m strip: no');
check(ask(field(2000), field(2000), 350000, 50).go === 'no', '50 kg on board: no');
check(ask(field(2000), field(2000), 9000000).go === 'no', '9,000 km without a stop: no');
for (const [id, perf] of Object.entries(types)) {
  const metres = id === 'pc24' ? 800000 : 2000000;
  const answer = dispatch(perf, FLEET[id], { from: field(3800), to: field(3800), metres, altM: cruiseFor(perf, metres) });
  check(answer.go === 'yes' && Number.isFinite(answer.block) && Number.isFinite(answer.seconds), `${id}: ${metres / 1000} km from 3,800 m, ${Math.round(answer.block)} kg, ${Math.round(answer.seconds / 60)} min`);
}

console.log('And flown');
const sdk = await JSBSimSdk.create({ moduleUrl: wasmModuleUrl, wasmUrl: wasmBinaryUrl, log: { console: false } });
for (const path of FLEET.pc24.files) sdk.writeDataFile(path, readFileSync(new URL(`../public/fdm/${path}`, import.meta.url), 'utf8'));
sdk.configurePaths({ rootDir: '/runtime', aircraftPath: 'aircraft', enginePath: 'engine', systemsPath: 'systems' });
sdk.loadModel('pc24');
sdk.setDt(1 / 120);
const elevM = 900;
const fdm = wrapFdm(sdk, FLEET.pc24, { lat: 50, lon: 5, heading: 90, alt: elevM + 1.6, groundHeight: elevM, onGround: true, gear: true, flaps: 1 });
check(Math.abs(fdm.loadFuel(1300) - 1300) < 1 && Math.abs(fdm.aircraft.fuelKg - 1300) < 1, 'the tanker puts in what was asked');
check(fdm.loadFuel(99999) <= pc24.tankKg + 1, 'and never more than the tanks hold');
fdm.loadFuel(1300);
fdm.setBrakes(false);
const a = fdm.aircraft;
const rest = a.agl;
let along = 0;
for (let t = 0; t < 90 && a.agl - rest < 35 * 0.3048; t += 1 / 60) {
  const pitch = a.kias < 95 ? 0 : Math.max(-1, Math.min(1, (11 - (a.pitch * 180) / Math.PI) * 0.3));
  fdm.step({ law: 'assist', roll: 0, yaw: 0, trim: 0, throttle: 1, pitch }, 1 / 60, elevM);
  along += a.groundSpeed / 60;
}
const said = runwayNeeded(pc24, 'takeoff', { kg: pc24.zeroFuelKg + 1300, elevM, refKt: 95 }) / TAKEOFF_MARGIN;
check(Math.abs(said / along - 1) < 0.05, `off a field at 900 m with 1,300 kg: said ${Math.round(said)} m, flown ${Math.round(along)} m`);
fdm.reset({ lat: 50, lon: 5, heading: 90, alt: 1.6, groundHeight: 0, onGround: true, gear: true, flaps: 1 });
check(Math.abs(fdm.aircraft.fuelFraction - 0.692) < 0.01, 'the next flight starts with the usual load again');

console.log(failed ? `\n${failed} failed` : '\nall good');
process.exit(failed ? 1 : 0);
