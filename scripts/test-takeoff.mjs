#!/usr/bin/env node
// V1, VR and V2, and who calls them when.
//
//   npm run test:takeoff
//
// The speeds on paper, then a take-off of every type in the browser's own
// flight model: the calls in order, at their speeds and not through each other;
// and V1 held to what it promises, by stopping from it.
import { readFile } from 'node:fs/promises';
import { JSBSimSdk } from '@0x62/jsbsim-wasm';
import { wasmBinaryUrl, wasmModuleUrl } from '@0x62/jsbsim-wasm/wasm';
import { FLEET } from '../src/fly/fleet.js';
import { wrapFdm } from '../src/fly/jsbsim.js';
import { createTakeoff, takeoffSpeeds } from '../src/fly/takeoff.js';
import { slotOf } from '../src/fly/callouts.js';

let failed = 0;
const want = (what, ok, got = '') => {
  if (!ok) failed += 1;
  console.log(`${ok ? '  ok ' : 'FOUT '} ${what}${got !== '' ? ` — ${got}` : ''}`);
};
const FT = 0.3048;
const DEG = Math.PI / 180;
const DT = 1 / 60;

const { pc24, a320 } = FLEET;
const v1 = (type, o) => takeoffSpeeds(type, o).v1;
want('long runway: V1 is VR', v1(a320, { leftM: 3600 }) === 140);
want('runway not known: V1 is VR', v1(a320, {}) === 140);
want('1,400 m in an A320: V1 is lower', v1(a320, { leftM: 1400 }) < 138, v1(a320, { leftM: 1400 }));
want('headwind raises it, tailwind lowers it', v1(a320, { leftM: 1400, headKt: 10 }) > v1(a320, { leftM: 1400 }) && v1(a320, { leftM: 1400, headKt: -8 }) < v1(a320, { leftM: 1400 }));
want('fuller tanks and grass lower it', v1(pc24, { leftM: 600, fuel: 1 }) < v1(pc24, { leftM: 600, fuel: 0 }) && v1(pc24, { leftM: 600, soft: true }) < v1(pc24, { leftM: 600 }));
want('never above VR, never silly', v1(pc24, { leftM: 0 }) === 76 && v1(pc24, { leftM: 600, headKt: 60 }) === 95);
for (const type of Object.values(FLEET)) {
  const s = takeoffSpeeds(type, { leftM: 4000 });
  want(`${type.name}: V1 ≤ VR < V2`, s.v1 <= s.vr && s.vr < s.v2, `${s.v1} ${s.vr} ${s.v2}`);
}

async function fly(type, { leftM, stopAt = null, fps = 60, fuel = 1 }) {
  const sdk = await JSBSimSdk.create({ moduleUrl: wasmModuleUrl, wasmUrl: wasmBinaryUrl, log: { console: false } });
  for (const path of type.files) sdk.writeDataFile(path, await readFile(new URL(`../public/fdm/${path}`, import.meta.url), 'utf8'));
  sdk.configurePaths({ rootDir: '/runtime', aircraftPath: 'aircraft', enginePath: 'engine', systemsPath: 'systems' });
  if (!sdk.loadModel(type.model)) throw new Error(`JSBSim refused the ${type.name}`);
  sdk.setDt(1 / 120);
  const fdm = wrapFdm(sdk, type, { lat: 50, lon: 5, alt: type.parkedCg, groundHeight: 0, heading: 90, speed: 0, onGround: true, gear: true, flaps: 1, throttle: 0 });
  fdm.loadFuel(fdm.aircraft.fuelCapacityKg * fuel);
  fdm.setBrakes(false);
  const a = fdm.aircraft;
  const calls = createTakeoff({ kit: type.callouts });
  let [along, stopping, speeds] = [0, null, null];
  for (let t = 0; t < 130; t += DT) {
    if (stopAt && a.kias >= stopAt) stopping ??= t;
    const cut = stopping !== null && t > stopping + 2; // two seconds to think
    if (cut) fdm.setBrakes(true);
    const throttle = cut ? 0 : Math.min(1, t / 2);
    const rotate = !stopAt && a.kias >= type.rotateKias;
    fdm.step({ law: 'assist', pitch: rotate ? Math.max(-1, Math.min(1, (11 - a.pitch / DEG) * 0.3)) : 0, roll: 0, yaw: 0, trim: 0, throttle }, DT, 0);
    along += a.groundSpeed * DT;
    if (Math.floor(t * fps) !== Math.floor((t - DT) * fps)) {
      calls.step({ kias: a.kias, wheelFt: (a.agl - type.parkedCg) / FT, vs: a.vs, onGround: a.onGround, throttle, seconds: t,
        plan: () => takeoffSpeeds(type, { leftM, sigma: a.sigma, fuel }) });
    }
    speeds ??= calls.speeds;
    if (cut && a.groundSpeed < 0.5) break;
    if (a.agl > 150) break;
  }
  return { said: calls.said, along, speeds, after: calls.speeds };
}

for (const type of Object.values(FLEET)) {
  const bus = type.callouts === 'airbus';
  const r = await fly(type, { leftM: 4000 });
  const order = [bus ? 'hundredKnots' : 'eightyKnots', 'v1', 'rotate', bus ? 'positiveClimb' : 'positiveRate'].join();
  const line = r.said.map((s) => `${s.word} ${s.kias}`).join(', ');
  want(`${type.name}: all four calls, in order`, r.said.map((s) => s.word).join() === order, line);
  want(`${type.name}: none cuts off another`, r.said.every((s, i) => !i || s.t - r.said[i - 1].t >= 0.7));
  want(`${type.name}: "rotate" within 4 kt of VR`, Math.abs(r.said.find((s) => s.word === 'rotate')?.kias - type.rotateKias) <= 4);
  want(`${type.name}: the speeds leave the tape once away`, r.after === null);
  want(`${type.name}: every word is in the recording`, r.said.every((s) => slotOf(s.word) !== null));

  // A runway short enough for V1 to be a good deal under VR. Stop from it.
  let leftM = 4000;
  while (v1(type, { leftM, fuel: 1 }) > type.rotateKias * 0.9) leftM -= 10;
  const set = v1(type, { leftM, fuel: 1 });
  const s = await fly(type, { leftM, stopAt: set });
  want(`${type.name}: ${leftM} m, full tanks: stopped from V1 ${set} on the runway`, s.along <= leftM && s.along > leftM * 0.75, `${Math.round(s.along)} m`);
  want(`${type.name}: and nobody said "rotate"`, !s.said.some((x) => x.word === 'rotate') || set + 15 > type.rotateKias, s.said.map((x) => x.word).join());
}
{
  const r = await fly(pc24, { leftM: 4000, fps: 2 });
  want('two frames a second: still in order', r.said.at(-1)?.word === 'positiveRate' && r.said.some((s) => s.word === 'rotate'), r.said.map((s) => s.word).join());
  const c = createTakeoff();
  const plan = () => takeoffSpeeds(pc24, {});
  let said = 0;
  for (let t = 0; t < 20; t += DT) said += c.step({ kias: 110 - 5 * t, wheelFt: 0, onGround: true, throttle: 0, seconds: t, plan }) ? 1 : 0;
  want('rolling out after a landing: silence', said === 0);
  c.reset();
  let left = 850;
  const v = [];
  for (let t = 0; t < 8; t += DT) { const kias = 9 * t; left -= kias * 0.514 * DT; c.step({ kias, wheelFt: 0, onGround: true, throttle: t > 0.5 ? 1 : 0, seconds: t, plan: () => takeoffSpeeds(pc24, { leftM: left - 150, fuel: 1 }) }); v.push(c.speeds?.v1); }
  want('V1 stays what it was when the power went on', v.at(-1) === v[40] && v[40] > 76, `${v[40]} → ${v.at(-1)}`);
  c.reset();
  for (let t = 0; t < 9; t += DT) said += c.step({ kias: 10 * t, wheelFt: 0, onGround: true, throttle: 1, seconds: t, plan: () => null }) ? 1 : 0;
  want('not on a runway: silence', said === 0);
}
console.log(failed ? `\n${failed} mislukt` : '\nalles goed');
process.exit(failed ? 1 : 0);
