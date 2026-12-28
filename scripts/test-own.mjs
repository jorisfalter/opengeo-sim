#!/usr/bin/env node
// The aeroplane you fly, as it is seen: its wheels on the ground that is
// drawn, and a model with everything in it that moves.
//
//   node scripts/test-own.mjs
import { readFileSync } from 'node:fs';
import { createStance, strutPush } from '../src/fly/aircraft.js';

let failed = 0;
const check = (ok, text) => { console.log(`  ${ok ? 'ok ' : 'NOT'} ${text}`); if (!ok) failed += 1; };
const DEG = Math.PI / 180;
const near = (a, b, e = 0.01) => Math.abs(a - b) < e;

console.log('The struts');
const NOSE = [0, 6.6]; const LEFT = [-1.72, -0.25];
check(near(strutPush(1.9, 0, 0, NOSE, 2.02, 0.3), 0.12), 'standing, a leg is pushed in twelve centimetres');
check(strutPush(5, 0, 0, NOSE, 2.02, 0.3) === 0, 'in the air it hangs out');
const dive = strutPush(1.9, -1 * DEG, 0, NOSE, 2.02, 0.3);
check(near(dive, 0.12 + 6.6 * Math.sin(DEG)), `braking, a degree nose down, pushes the nose leg in to ${(dive * 100).toFixed(0)} cm instead of into the runway`);
check(strutPush(1.9, 3 * DEG, 0, NOSE, 2.02, 0.3) === 0, 'with the nose up the nosewheel is off the ground');
check(strutPush(1.9, 0, -2 * DEG, LEFT, 2.02, 0.3) > strutPush(1.9, 0, 2 * DEG, LEFT, 2.02, 0.3), 'left wing down pushes the left leg');

console.log('On the ground that is drawn');
const here = { lat: 48.96, lon: 2.44, heading: 0 };
const slope = createStance((lat) => 100 + (lat - 48.96) * 111320 * 0.01 - 0.6, () => 100);
slope.update(here, 0, { noseLeg: NOSE, mainL: LEFT }, 0.016);
check(near(slope.lift, -0.6), `the drawn runway is 0.6 m lower: so is the aeroplane (${slope.lift.toFixed(2)})`);
check(near(slope.legs.noseLeg, 0.066, 0.002), `and the nosewheel has the slope under it (${slope.legs.noseLeg.toFixed(3)} m)`);
const uphill = (lat) => 57 + (lat - 48.96) * 111320 * 0.011;
const hill = createStance(uphill, uphill);
hill.update(here, 0, { noseLeg: NOSE }, 0.016);
check(near(hill.legs.noseLeg, 0.073, 0.002) && near(hill.lift, 0), `a runway that climbs 1.1 % lifts the nosewheel ${(hill.legs.noseLeg * 100).toFixed(0)} cm`);
slope.update(here, 40, {}, 10);
check(near(slope.lift, 0), 'high up it is where the flight model says');
const lost = createStance(() => -1096, () => 57);
lost.update(here, 0, { noseLeg: NOSE }, 0.016);
check(lost.lift === 0 && lost.legs.noseLeg === 0, 'a globe that has no fine tile yet is not believed');
const none = createStance(() => undefined, () => 57);
none.update(here, 0, { noseLeg: NOSE }, 0.016);
check(none.lift === 0, 'nor one with no answer');

console.log('The model');
const file = readFileSync('public/fly/own/pc24.glb');
const json = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString());
const names = json.nodes.map((n) => n.name);
for (const name of ['aileronL', 'aileronR', 'flapL', 'flapR', 'elevatorL', 'elevatorR', 'rudder', 'fanL', 'fanR', 'noseLeg', 'mainL', 'mainR', 'noseWheel', 'wheelL', 'wheelR']) if (!names.includes(name)) check(false, `no ${name}`);
const box = [[9e9, 9e9, 9e9], [-9e9, -9e9, -9e9]];
let triangles = 0;
for (const n of json.nodes) for (const p of json.meshes[n.mesh].primitives) {
  const a = json.accessors[p.attributes.POSITION];
  triangles += json.accessors[p.indices].count / 3;
  for (const i of [0, 1, 2, 3, 4, 5, 6, 7]) {
    const v = [0, 1, 2].map((k) => ((i >> k) & 1 ? a.max[k] : a.min[k]));
    const w = [0, 1, 2].map((k) => n.matrix[k] * v[0] + n.matrix[4 + k] * v[1] + n.matrix[8 + k] * v[2] + n.matrix[12 + k]);
    w.forEach((x, k) => { box[0][k] = Math.min(box[0][k], x); box[1][k] = Math.max(box[1][k], x); });
  }
}
const [span, long, high] = [0, 1, 2].map((k) => box[1][k] - box[0][k]);
check(near(span, 17.0, 0.25) && near(long, 16.85, 0.5) && near(high - 0.12, 5.4, 0.3), `it is ${span.toFixed(1)} m across, ${long.toFixed(1)} m long and ${(high - 0.12).toFixed(1)} m high (17.0, 16.85, 5.4)`);
check(triangles < 60000 && file.length < 2e6, `${triangles} triangles in ${(file.length / 1e6).toFixed(1)} MB`);
console.log(failed ? `\n${failed} failed` : '\nall good');
process.exit(failed ? 1 : 0);
