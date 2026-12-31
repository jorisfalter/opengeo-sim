#!/usr/bin/env node
// The first take-off, flown by somebody who does exactly what the coach says.
//
//   node scripts/test-firstclimb.mjs           every type, half a minute
//   node scripts/test-firstclimb.mjs a380      one type
//
// `test-coach.mjs` walks the steps on paper. This flies them in the browser's
// own flight model and reads the red line on the glass (`warningsFor` in
// panel.js) on the way, because the two contradicted each other: the coach
// said "raise the gear", and doing so lit GEAR until 700 ft. The flaps it
// never mentioned at all, until level flight lit FLAP SPEED.
import { readFile } from 'node:fs/promises';
import { JSBSimSdk } from '@0x62/jsbsim-wasm';
import { wasmBinaryUrl, wasmModuleUrl } from '@0x62/jsbsim-wasm/wasm';
import { FLEET } from '../src/fly/fleet.js';
import { wrapFdm } from '../src/fly/jsbsim.js';
import { nextStage } from '../src/fly/coach.js';
import { warningsFor } from '../src/fly/panel.js';

const DEG = 180 / Math.PI;
const FT = 0.3048;
const DT = 1 / 60;
const REACT_S = 2; // reading the line before doing it
const PRESS_S = 0.7; // between two presses of F
const only = process.argv[2];

let failed = 0;
const check = (ok, text) => {
  console.log(`  ${ok ? 'ok ' : 'NOT'} ${text}`);
  if (!ok) failed += 1;
};

console.log('The GEAR warning, on paper');
const low = (fpm, gear = false) =>
  warningsFor({ kias: 120, vs: (fpm * FT) / 60, gear, onGround: false }, { aglFt: 400 }).includes('GEAR');
check(!low(1500), 'silent while climbing away with the wheels up');
check(low(-700), 'lit on an approach with the wheels up');
check(low(0), 'lit in level flight that low with the wheels up');
check(!low(-700, true), 'silent on an approach with the wheels down');

/** The steps from start to end; or with `full`, all the power and only as far as wheels off. */
async function fly(type, { full = false } = {}) {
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
  fdm.setBrakes(true);
  let [brakes, lever, stage, since, pressed] = [true, 0, 'brake', 0, 0];
  const seen = [stage];
  const lit = {};
  let askedAt = null; // height when the flaps were asked for
  let lost = 0;
  let doneAt = null;
  let run = null; // metres from brake release to wheels off
  let t = 0;
  for (; t < 330 && (doneAt === null || t < doneAt + 30); t += DT) {
    const was = stage;
    stage = nextStage(stage, {
      onGround: a.onGround, agl: a.agl, brakes, lever, kias: a.kias, gear: a.gear,
      flaps: a.flaps, flapLimit: type.vfe?.[a.flaps],
    });
    since = stage === was ? since + DT : 0;
    if (stage !== was) seen.push(stage);
    if (stage === 'flaps') askedAt ??= a.agl;
    if (stage === 'done') doneAt ??= t;
    if (askedAt !== null) lost = Math.max(lost, askedAt - a.agl);
    let pitch = 0;
    if (full && stage === 'rotate') lever = Math.min(1, lever + 0.5 * DT);
    if (since > REACT_S) {
      if (stage === 'brake') {
        brakes = false;
        fdm.setBrakes(false);
      }
      if (stage === 'power') lever = Math.min(1, lever + 0.5 * DT);
      if (stage === 'gear') fdm.setGear(false);
      if (stage === 'flaps' && since > REACT_S + pressed * PRESS_S) {
        pressed += 1;
        fdm.setFlaps((a.flaps + 1) % type.flapDeg.length);
      }
    }
    // Nobody climbs for ever: from 1,500 ft on, ease nearly to level
    // (a degree and a half up), which is where the speed comes from.
    if ((stage === 'climb' || stage === 'flaps' || stage === 'done') && a.agl / FT > 1500) {
      const path = Math.asin(Math.max(-1, Math.min(1, a.vs / Math.max(20, a.speed)))) * DEG;
      pitch = Math.max(-0.3, Math.min(0.3, (1.5 - path) / 10));
    }
    if (stage === 'rotate' && a.kias >= type.rotateKias) pitch = 1;
    fdm.step({ law: 'assist', pitch, roll: 0, yaw: 0, trim: 0, throttle: lever, handDt: DT }, DT, 0);
    if (run === null && !a.onGround && a.agl - type.parkedCg > 1) {
      run = (a.lon - 5) * 111320 * Math.cos(52 / DEG);
      if (full) break;
    }
    if (!a.gear && !a.onGround) {
      for (const word of warningsFor(a, { brakes, aglFt: a.agl / FT }, type)) lit[word] = (lit[word] ?? 0) + DT;
    }
  }
  const end = { stage, flaps: a.flaps, kias: a.kias, ft: a.agl / FT };
  fdm.destroy?.();
  return { seen, lit, lost: lost / FT, doneAt, end, run };
}

const types = Object.values(FLEET).filter((type) => !only || type.id === only);
if (!types.length) throw new Error(`no such aeroplane: ${only}`);
for (const type of types) {
  console.log(`\n${type.name}`);
  const { seen, lit, lost, doneAt, end } = await fly(type);
  const { run } = await fly(type, { full: true });
  const red = Object.entries(lit).map(([word, s]) => `${word} ${s.toFixed(1)} s`).join(', ') || 'none';
  console.log(`     ${seen.join(' → ')} at ${doneAt?.toFixed(0)} s; red after gear up: ${red}; ` +
    `${lost.toFixed(0)} ft lost after the flaps line; ends at ${end.kias.toFixed(0)} kt, ${end.ft.toFixed(0)} ft`);
  check(end.stage === 'done', 'doing what it says gets to the end of the steps');
  check(Math.abs(run - type.liftOffM) < type.liftOffM * 0.05,
    `off the ground after ${run?.toFixed(0)} m at full power, where the start menu counts on ${type.liftOffM}`);
  check(end.flaps === 0, 'with the flaps in');
  check(!lit.GEAR, 'and no GEAR warning for having raised the gear');
  check(lost < 500, 'and never half the thousand feet that line waits for lost again');
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall good');
process.exit(failed ? 1 : 0);
