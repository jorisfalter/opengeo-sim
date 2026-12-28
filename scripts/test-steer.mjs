#!/usr/bin/env node
// Steering on the ground with a thumb, flown without a browser.
//
//   node scripts/test-steer.mjs            # every type
//   node scripts/test-steer.mjs a380       # one type
//
// A touch screen has no Q and E and the strip with the rudder buttons is
// hidden there, so nothing steered a phone's aeroplane on the ground. The
// thumb that flies it now also works the nosewheel (`groundSteer` in
// src/fly/controls.js). Two things are checked here, in the browser's own
// flight model (the Fdm class in src/fly/jsbsim.js) run in Node:
//
//  - it steers: at taxi speed a thumb held right turns every type right, a
//    thumb held left turns it left, and letting go stops the turn;
//  - it does not cost a take-off. A thumb goes on the glass at rotation and
//    never goes straight down, and one put down early to wait for rotate
//    speed does not wait in the middle. With the thumb wired to the pedals
//    at every speed, a fifth of the travel sideways during the rotation put
//    the PC-24 49 m off the runway's axis and the A380 84 m; with a tiller
//    that stopped at 50 kt but had a narrow dead band, a thumb 43 px
//    off-centre for the whole roll was 88 m and 97 m. Both thumbs must now
//    leave the take-off where it was before the thumb could steer.
import { readFile } from 'node:fs/promises';
import { JSBSimSdk } from '@0x62/jsbsim-wasm';
import { wasmBinaryUrl, wasmModuleUrl } from '@0x62/jsbsim-wasm/wasm';
import { FLEET } from '../src/fly/fleet.js';
import { wrapFdm } from '../src/fly/jsbsim.js';
import { groundSteer } from '../src/fly/controls.js';

const DEG = Math.PI / 180;
const KT = 0.514444;
const DT = 1 / 60;
const only = process.argv.slice(2).find((arg) => !arg.startsWith('--'));

let failed = 0;
const check = (ok, text) => {
  console.log(`  ${ok ? 'ok ' : 'NOT'} ${text}`);
  if (!ok) failed += 1;
};

console.log('The tiller, on paper');
check(groundSteer(0.1, 0, 10) === 0, 'a thumb resting off centre is no pedal at all (the heading hold stays on)');
check(groundSteer(1, 0, 10) === 1 && groundSteer(-1, 0, 10) === -1, 'full travel is full pedal at 10 kt, either way');
check(groundSteer(1, 0, 25) === 1, 'still all of it at 25 kt');
check(Math.abs(groundSteer(1, 0, 37.5) - 0.5) < 1e-9, 'half of it at 37.5 kt');
check(groundSteer(1, 0, 50) === 0 && groundSteer(1, 0, 140) === 0, 'none from 50 kt on');
check(groundSteer(0.3, 0, 10) > 0 && groundSteer(0.3, 0, 10) < groundSteer(0.6, 0, 10), 'more thumb is more pedal');
check(groundSteer(0.4, 0.3, 10) > 0 && groundSteer(0.4, -0.3, 10) > 0, 'a drag that is mostly sideways steers');
check(groundSteer(0.4, 0.9, 10) === 0 && groundSteer(-0.4, -0.9, 10) === 0, 'a drag that is mostly up or down does not');
check(groundSteer(NaN, 0, 10) === 0 && groundSteer(1, 0, NaN) === 0 && groundSteer(1, NaN, 10) === 0, 'no number in, no pedal out');

async function boot(type, start = {}) {
  const sdk = await JSBSimSdk.create({
    moduleUrl: wasmModuleUrl,
    wasmUrl: wasmBinaryUrl,
    log: { console: false },
  });
  const read = (path) => readFile(new URL(`../public/fdm/${path}`, import.meta.url), 'utf8');
  for (const path of type.files) sdk.writeDataFile(path, await read(path));
  sdk.configurePaths({ rootDir: '/runtime', aircraftPath: 'aircraft', enginePath: 'engine', systemsPath: 'systems' });
  if (!sdk.loadModel(type.model)) throw new Error(`JSBSim refused the ${type.name}`);
  sdk.setDt(1 / 120);
  // On a runway that points east, so metres north are metres off its axis.
  const fdm = wrapFdm(sdk, type, {
    lat: 52.0, lon: 5.0, alt: type.parkedCg, groundHeight: 0, heading: 90,
    speed: 0, onGround: true, gear: true, flaps: 1, throttle: 0, ...start,
  });
  fdm.setBrakes(false);
  return fdm;
}

// What main.js does with the stick every frame: the roll goes to the model
// as roll, and on the ground its tiller's worth goes to the pedals.
// `tiller: false` is the same thumb before the change: pedals at rest.
const frame = (fdm, { roll = 0, pitch = 0, throttle, tiller = true }) => {
  const a = fdm.aircraft;
  const yaw = tiller && a.onGround ? groundSteer(roll, pitch, a.groundSpeed / KT) : 0;
  fdm.step({ law: 'assist', pitch, roll, yaw, trim: 0, throttle }, DT, 0);
};
const turnBetween = (from, to) => (((to - from) / DEG + 540) % 360) - 180;

// Letting go of a full pedal is not the end of the turn at once: an airliner
// swings on (the A320 eighteen degrees), and the heading hold then brings the
// nose back to where it pointed at the moment of letting go. That is what Q
// and E have always done. It is over within about seven seconds, twelve for
// the A380; the last two of these sixteen are the ones measured.
const SETTLE_S = 16;

/**
 * In the air: press a key, let go, and see what the aeroplane does with it.
 * Until 2026-12-28 the wings rolled themselves level the moment the key came
 * up, and the nose swung back through the middle after a boot of rudder.
 */
async function letGo(type, axis, seconds, first = 0) {
  const fdm = await boot(type, {
    alt: 1500, speed: (type.apFloor[0] + 60) * KT, onGround: false, gear: false, flaps: 0, throttle: 0.5,
  });
  const a = fdm.aircraft;
  const run = (s, input = {}) => {
    const trail = [];
    for (let t = 0; t < s; t += DT) {
      fdm.step({ law: 'assist', pitch: 0, roll: 0, yaw: 0, trim: 0, throttle: 0.5, handDt: DT, ...input }, DT, 0);
      trail.push({ bank: a.bank / DEG, beta: fdm.get('aero/beta-rad') / DEG });
    }
    return trail;
  };
  // A bank nobody's hand put there, as the autopilot leaves behind.
  if (first) run(4, { attitude: { pitch: a.pitch, bank: first * DEG } });
  else run(20);
  const held = seconds ? run(seconds, { [axis]: 1 }) : [];
  const after = run(12);
  fdm.destroy?.();
  return { held, after };
}

/** Taxis at about twelve knots, then holds the thumb over for `seconds`. */
async function taxi(type, roll, seconds = 12) {
  const fdm = await boot(type);
  const a = fdm.aircraft;
  let throttle = 0;
  let turned = 0;
  let after = 0;
  let before = a.heading;
  for (let t = 0; t < 20 + seconds + SETTLE_S; t += DT) {
    throttle = Math.max(0, Math.min(0.6, throttle + (12 - a.groundSpeed / KT) * 0.002));
    const held = t >= 20 && t < 20 + seconds;
    frame(fdm, { roll: held ? roll : 0, throttle });
    if (t >= 20) {
      if (held) turned += turnBetween(before, a.heading);
      else if (t >= 20 + seconds + SETTLE_S - 2) after += turnBetween(before, a.heading);
    }
    before = a.heading;
  }
  const knots = a.groundSpeed / KT;
  fdm.destroy?.();
  return { turned, after, knots };
}

/**
 * A take-off with the thumb `roll` off to one side: from ten knots under
 * rotate speed, or (`early`) from the moment the brake comes off. `pull` is
 * how far back the thumb is held while it waits.
 */
async function takeoff(type, roll, { early = false, pull = 0, tiller = true } = {}) {
  const fdm = await boot(type);
  const a = fdm.aircraft;
  let off = 0;
  let t = 0;
  while (t < 150 && (a.onGround || a.agl - type.parkedCg < 3)) {
    const down = early || a.kias > type.rotateKias - 10;
    frame(fdm, { roll: down ? roll : 0, pitch: a.kias > type.rotateKias ? 0.9 : down ? pull : 0, throttle: 1, tiller });
    off = Math.max(off, Math.abs((a.lat - 52.0) * 111320));
    t += DT;
  }
  const flew = !a.onGround;
  fdm.destroy?.();
  return { off, flew };
}

const types = Object.values(FLEET).filter((type) => !only || type.id === only);
if (!types.length) throw new Error(`no such aeroplane: ${only}`);
// The stick's own curve from controls.js: half the travel is a quarter of it.
const expo = (value) => 0.7 * value ** 3 + 0.3 * value;

for (const type of types) {
  console.log(`\n${type.name}`);
  const right = await taxi(type, 1);
  const left = await taxi(type, -1);
  const half = await taxi(type, expo(0.5));
  console.log(`     taxiing at ${right.knots.toFixed(0)} kt, twelve seconds of thumb: full right ${right.turned.toFixed(0)}°, ` +
    `full left ${left.turned.toFixed(0)}°, half right ${half.turned.toFixed(0)}°; fourteen to sixteen seconds after letting go ${right.after.toFixed(1)}°`);
  check(right.turned > 60, `a thumb held right turns it right — ${right.turned.toFixed(0)}° in 12 s`);
  check(left.turned < -60, `a thumb held left turns it left — ${left.turned.toFixed(0)}° in 12 s`);
  check(half.turned > 8 && half.turned < right.turned, `half the travel is a gentler turn — ${half.turned.toFixed(0)}°`);
  check(Math.abs(right.after) < 2, `letting go ends the turn — ${right.after.toFixed(1)}° between fourteen and sixteen seconds later`);

  // Each thumb is flown twice, with the tiller and without, because a thumb
  // costs a little by itself: back stick from the start of the roll lifts
  // the Concorde's nose early and it wanders 4.7 m with the pedals at rest.
  // What is asked of the tiller is that it adds nothing to that.
  const cases = [
    ...[0.6, 0.8, 1].map((x) => [`${Math.round(x * 170)} px sideways while rotating`, expo(x), {}]),
    ['43 px off-centre for the whole roll', expo(0.25), { early: true }],
    ['51 px off-centre for the whole roll', expo(0.3), { early: true }],
    ['pulled back early and 85 px to the side', expo(0.5), { early: true, pull: 0.5 }],
  ];
  for (const [what, roll, how] of cases) {
    const thumb = await takeoff(type, roll, how);
    const before = await takeoff(type, roll, { ...how, tiller: false });
    console.log(`     take-off, thumb ${what}: ${thumb.off.toFixed(1)} m off the axis (${before.off.toFixed(1)} m without the tiller)`);
    check(thumb.flew, `thumb ${what}: it takes off`);
    check(thumb.off < before.off + 0.5, `thumb ${what}: within half a metre of the same take-off without the tiller — ${thumb.off.toFixed(1)} m`);
  }

  const turn = await letGo(type, 'roll', 15 / type.rollRate + 0.5);
  const most = Math.max(...turn.after.map((p) => p.bank));
  const late = turn.after.at(-1).bank;
  console.log(`     roll key let go: bank ${turn.held.at(-1).bank.toFixed(1)}°, at most ${most.toFixed(1)}°, twelve seconds on ${late.toFixed(1)}°`);
  check(late > 5 && most - late < 1.5, 'a turn stays in when the key comes up');
  const steep = await letGo(type, 'roll', 60 / type.rollRate + 1.5);
  check(steep.after.at(-1).bank < 35, `and a steep one comes back to 33° — ${steep.after.at(-1).bank.toFixed(1)}°`);
  const machine = await letGo(type, 'roll', 0, 8);
  check(Math.abs(machine.after.at(-1).bank) < 1, `a bank the autopilot left behind goes level — ${machine.after.at(-1).bank.toFixed(1)}°`);
  const foot = await letGo(type, 'yaw', 1.5);
  const slip = foot.held.at(-1).beta;
  const past = Math.max(...foot.after.map((p) => -Math.sign(slip) * p.beta));
  console.log(`     rudder let go: ${slip.toFixed(1)}° of slip, ${past.toFixed(1)}° out the other side`);
  check(Math.abs(slip) > 1.5, 'the rudder does something');
  check(past < Math.abs(slip) * 0.25, 'and the nose comes back once, not through the middle');
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall good');
process.exit(failed ? 1 : 0);
