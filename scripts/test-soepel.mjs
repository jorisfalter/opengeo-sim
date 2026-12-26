// Does a steady aeroplane move steadily, whatever the frames do?
//   node scripts/test-soepel.mjs
import assert from 'node:assert/strict';
import { createPace } from '../src/fly/pace.js';
import { smoothness } from '../src/fly/recorder.js';

const DT = 1 / 120;
const a = { lat: 0, lon: 0, alt: 0, agl: 0, heading: Math.PI * 2 - 0.05, pitch: 0, bank: 0 };
const model = { x: 0, h: a.heading };
const once = () => {
  model.x += 8 * DT;
  model.h = (model.h + 0.1 * DT) % (Math.PI * 2);
  a.lat = model.x;
  a.heading = model.h;
  return true;
};
const pace = createPace(DT, 160);
let last = 0; let turned = a.heading; let worst = 0; let spin = 0; let clock = 0;
for (let i = 0; i < 4000; i += 1) {
  // Between 18 and 35 ms, never the same twice; a few shorter than a step.
  const dt = i % 50 === 0 ? 0.004 : 0.018 + 0.017 * Math.abs(Math.sin(i * 12.9898));
  clock += dt;
  pace.run(a, dt, once);
  if (i > 5) {
    worst = Math.max(worst, Math.abs((a.lat - last) / dt / 8 - 1));
    const d = a.heading - turned;
    spin = Math.max(spin, Math.abs(Math.atan2(Math.sin(d), Math.cos(d)) / dt / 0.1 - 1));
  }
  last = a.lat; turned = a.heading;
}
assert.ok(worst < 0.005, `speed on the screen off by ${(worst * 100).toFixed(1)} %`);
assert.ok(spin < 0.005, `and the turn by ${(spin * 100).toFixed(1)} %, through north as well`);
assert.ok(Math.abs(last - clock * 8) < 0.01, 'no time lost');

// Put down somewhere else: no flying on from the old place.
a.lat = 500; model.x = 500;
pace.settle();
pace.run(a, 0.004, once);
assert.equal(a.lat, 500);

const s = smoothness([...Array(95).fill(30), 200, 210, 220, 90, 31], 0.2);
assert.equal(s.ms, 30);
assert.equal(s.hitches, 4);
assert.equal(s.msMax, 220);
console.log('Alles goed.');
