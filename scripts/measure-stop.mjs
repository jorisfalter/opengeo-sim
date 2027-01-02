#!/usr/bin/env node
// How hard each aeroplane pulls away and how hard it stops: what V1 is made of.
//
//   node scripts/measure-stop.mjs      every type at three weights, no network
//
// Flown in the browser's own flight model. The numbers are ROLL in
// src/fly/takeoff.js, and V2 there is the speed seen here at 35 ft less ten
// knots: with every engine running an aeroplane climbs out at V2 + 10.
import { readFile } from 'node:fs/promises';
import { JSBSimSdk } from '@0x62/jsbsim-wasm';
import { wasmBinaryUrl, wasmModuleUrl } from '@0x62/jsbsim-wasm/wasm';
import { FLEET } from '../src/fly/fleet.js';
import { wrapFdm } from '../src/fly/jsbsim.js';

const DT = 1 / 60;
const KT = 0.514444;
const FT = 0.3048;
const DEG = Math.PI / 180;

async function make(type, share) {
  const sdk = await JSBSimSdk.create({ moduleUrl: wasmModuleUrl, wasmUrl: wasmBinaryUrl, log: { console: false } });
  for (const path of type.files) sdk.writeDataFile(path, await readFile(new URL(`../public/fdm/${path}`, import.meta.url), 'utf8'));
  sdk.configurePaths({ rootDir: '/runtime', aircraftPath: 'aircraft', enginePath: 'engine', systemsPath: 'systems' });
  if (!sdk.loadModel(type.model)) throw new Error(`JSBSim refused the ${type.name}`);
  sdk.setDt(1 / 120);
  const fdm = wrapFdm(sdk, type, {
    lat: 50, lon: 5, alt: type.parkedCg, groundHeight: 0, heading: 90, speed: 0, onGround: true, gear: true, flaps: 1, throttle: 0,
  });
  fdm.loadFuel(fdm.aircraft.fuelCapacityKg * share);
  fdm.setBrakes(false);
  return fdm;
}

/** Full power to VR and then either away or stopped, metres for each part. */
async function run(type, share, stop) {
  const fdm = await make(type, share);
  const a = fdm.aircraft;
  const vr = type.rotateKias;
  let [go, halt, at] = [0, 0, null];
  for (let t = 0; t < 200; t += DT) {
    if (at === null && a.kias >= vr) { at = a.groundSpeed; if (stop) fdm.setBrakes(true); }
    const pitch = at === null || stop ? 0 : Math.max(-1, Math.min(1, (11 - a.pitch / DEG) * 0.3));
    fdm.step({ law: 'assist', pitch, roll: 0, yaw: 0, trim: 0, throttle: at !== null && stop ? 0 : 1 }, DT, 0);
    if (at === null) go += a.groundSpeed * DT; else halt += a.groundSpeed * DT;
    if (stop && at !== null && a.groundSpeed < 0.5) return { accel: at ** 2 / 2 / go, brake: at ** 2 / 2 / halt };
    if (!stop && a.agl - type.parkedCg > 35 * FT) return { kias: a.kias };
  }
  return {};
}

for (const type of Object.values(FLEET)) {
  for (const share of [0.1, 0.5, 1]) {
    const s = await run(type, share, true);
    const g = await run(type, share, false);
    const v = type.rotateKias * KT;
    const need = s.accel ? v * v / 2 / s.accel + 2 * v + v * v / 2 / s.brake : NaN;
    console.log(`${type.name.padEnd(9)} ${String(share * 100).padStart(3)}% fuel: accel ${s.accel?.toFixed(2)}  brake ${s.brake?.toFixed(2)} m/s2, go-and-stop from VR ${Math.round(need)} m, ${g.kias?.toFixed(0)} kt at 35 ft`);
  }
}
process.exit(0);
