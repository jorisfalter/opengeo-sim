#!/usr/bin/env node
// What a take-off costs when the nose is lifted late.
//
//   node scripts/measure-rotate.mjs      every type, half a minute, no network
//
// The coach used to say "at 95 kt, hold ↓" and leave the visitor to find 95 kt
// on the glass. This flies the roll in the browser's own flight model with
// somebody who pulls 0, 2, 5 and 10 seconds after that speed, and somebody
// who never does, and prints where the wheels leave the ground — to hold
// against the shortest runway each type is offered (`minRunwayFt` in
// fleet.js). The numbers are in docs/flight-view.md; they are why the coach
// now watches the speed itself (`rollProgress` in src/fly/coach.js).
import { readFile } from 'node:fs/promises';
import { JSBSimSdk } from '@0x62/jsbsim-wasm';
import { wasmBinaryUrl, wasmModuleUrl } from '@0x62/jsbsim-wasm/wasm';
import { FLEET } from '../src/fly/fleet.js';
import { wrapFdm } from '../src/fly/jsbsim.js';

const DT = 1 / 60;
const FT = 0.3048;
const LATE_S = [0, 2, 5, 10, Infinity];

async function roll(type, lateS) {
  const sdk = await JSBSimSdk.create({ moduleUrl: wasmModuleUrl, wasmUrl: wasmBinaryUrl, log: { console: false } });
  for (const path of type.files) {
    sdk.writeDataFile(path, await readFile(new URL(`../public/fdm/${path}`, import.meta.url), 'utf8'));
  }
  sdk.configurePaths({ rootDir: '/runtime', aircraftPath: 'aircraft', enginePath: 'engine', systemsPath: 'systems' });
  if (!sdk.loadModel(type.model)) throw new Error(`JSBSim refused the ${type.name}`);
  sdk.setDt(1 / 120);
  const fdm = wrapFdm(sdk, type, {
    lat: 52.0, lon: 5.0, alt: type.parkedCg, groundHeight: 0, heading: 90,
    speed: 0, onGround: true, gear: true, flaps: 1, throttle: 0,
  });
  const a = fdm.aircraft;
  fdm.setBrakes(false);
  let [lever, metres, fullAt, vrAt, offAt, offM] = [0, 0, null, null, null, null];
  for (let t = 0; t < 150 && offAt === null; t += DT) {
    lever = Math.min(1, lever + 0.5 * DT);
    if (lever >= 1) fullAt ??= t;
    if (a.kias >= type.rotateKias) vrAt ??= t;
    const pitch = vrAt !== null && t >= vrAt + lateS ? 1 : 0;
    fdm.step({ law: 'assist', pitch, roll: 0, yaw: 0, trim: 0, throttle: lever, handDt: DT }, DT, 0);
    metres += (a.groundSpeed ?? a.speed) * DT;
    if (!a.onGround && a.agl > 3) [offAt, offM] = [t, metres];
  }
  fdm.destroy?.();
  return { waitS: vrAt - fullAt, offM };
}

for (const type of Object.values(FLEET)) {
  const shortest = Math.round(type.minRunwayFt * FT);
  console.log(`\n${type.name}: lift the nose at ${type.rotateKias} kt, shortest runway offered ${shortest} m`);
  for (const late of LATE_S) {
    const { waitS, offM } = await roll(type, late);
    const who = Number.isFinite(late) ? `${late} s late` : 'never pulls';
    const where = offM === null ? 'still on the ground after 150 s' : `off the ground after ${Math.round(offM)} m`;
    const fits = offM !== null && offM <= shortest ? '' : '  <- past the end of the shortest runway';
    console.log(`  ${who.padEnd(11)} ${where}${fits}   (${waitS.toFixed(0)} s from full power to ${type.rotateKias} kt)`);
  }
}
process.exit(0);
