// The pixels a slow machine gives up, flown on machines that do not exist.
//
//   npm run test:pixels
//
// A machine is what a frame costs it: so many ms of script, whatever is drawn,
// and so many ms of drawing at full width, which goes with the square of the
// share. A screen shows a frame on its own beat, so 34 ms of work on a 60 Hz
// screen is a frame of 50.
import assert from 'node:assert/strict';
import { createPixelGovernor, floorFor } from '../src/fly/pixels.js';

const beat = (ms, hz) => Math.ceil(ms / (1000 / hz) - 0.01) * (1000 / hz);

/** Fly `minutes` on it; what it settled on, and everything it did on the way. */
function fly({ script, draw, hz = 60, ratio = 2, kept, minutes = 10, spent = true, change = null, loading = null }) {
  const governor = createPixelGovernor({ floor: floorFor(ratio), kept });
  const moves = [];
  let share = governor.share;
  let ms = 0;
  let slow = 0;
  let seed = 1;
  for (let t = 0; t < minutes * 60; t += ms / 1000) {
    const now = change && t > change.at ? { script, draw, ...change } : { script, draw };
    seed = (seed * 16807) % 2147483647;
    // One frame in twenty hitches: a town arrives, a tile is unpacked.
    const hitch = seed % 20 === 0 ? 120 : 0;
    ms = beat(now.script + now.draw * share * share + hitch + (loading ? loading.ms * Math.exp(-t / loading.s) : 0), hz);
    if (t > 60 && ms > 40 && !hitch) slow += ms / 1000;
    const next = governor.step(ms / 1000, spent);
    if (next !== share) moves.push([Math.round(t), Number(next.toFixed(2))]);
    share = next;
  }
  return { share, moves, found: governor.found, ms: beat(script + draw * share * share, hz), slow };
}
const say = (what, r) => console.log(`  ok  ${what} — ${Math.round(r.ms)} ms, share ${r.share.toFixed(2)}, ${JSON.stringify(r.moves)}`);

let r = fly({ script: 6, draw: 38 });
assert.ok(r.ms <= 34, `still ${r.ms} ms`);
assert.ok(r.moves[0][0] < 30, 'helped within half a minute');
assert.ok(r.moves.length <= 6, 'and not for ever hopping');
assert.ok(r.slow < 15, `${r.slow} s still slow after the first minute`);
say('too many pixels, 50 ms a frame: fewer, and it flies', r);

r = fly({ script: 6, draw: 60, ratio: 1 });
assert.ok(r.share >= 0.75 && r.ms < 60);
say('a tablet at one pixel per pixel goes no lower than three quarters', r);

r = fly({ script: 46, draw: 3 });
assert.equal(r.share, 1);
assert.ok(r.moves.length <= 6);
say('script is what holds it up: the sharpness comes back', r);

for (const [name, machine] of [['60 Hz, kept up with', { script: 5, draw: 8 }], ['30 Hz screen', { script: 5, draw: 8, hz: 30 }], ['a steady 33 ms', { script: 5, draw: 25 }]]) {
  r = fly(machine);
  assert.equal(r.moves.length, 0, name);
  say(`${name}: nothing is touched`, r);
}

r = fly({ script: 6, draw: 38, spent: false });
assert.equal(r.moves.length, 0);
say('the clouds still have something to give: they go first', r);

r = fly({ script: 5, draw: 40, minutes: 12, change: { at: 90, draw: 6 } });
assert.equal(r.share, 1);
say('slow for a while and then not: full width again', r);

// A place that finishes loading during the trial makes the frames faster by
// itself. That is not the pixels, and must not leave a machine soft for good.
let fooled = 0;
let again = 0;
let loads = 0;
for (let script = 12; script <= 46; script += 2) for (const s of [10, 15, 20, 30, 40, 60, 80]) for (const ms of [20, 30, 45, 60, 90]) {
  // Where the last 2 ms of drawing just miss a beat, fewer pixels really help.
  if (beat(script + 3 * 0.25, 60) < beat(script + 3, 60)) continue;
  const machine = { script, draw: 3, loading: { ms, s } };
  loads += 1;
  r = fly(machine);
  if (r.share === 1) continue;
  fooled += 1;
  // Fooled once, by chance. The next flights must find out.
  for (let i = 0; i < 2 && (r.found ?? 1) < 1; i += 1) r = fly({ ...machine, loading: null, kept: r.found });
  if ((r.found ?? 1) < 1) again += 1;
}
assert.ok(fooled <= loads * 0.05, `${fooled} of ${loads} left soft by their own loading`);
assert.equal(again, 0, 'and it was remembered for good');
console.log(`  ok  slow while loading, not from pixels: ${fooled} of ${loads} flights end soft, none is remembered for good`);

r = fly({ script: 5, draw: 6, kept: 0.5 });
assert.equal(r.share, 1);
say('one bad flight is not for ever', r);

for (const ratio of [0.5, 0.75, 1, 1.25, 1.5, 2, 3]) {
  const floor = floorFor(ratio);
  assert.ok(floor <= 1 && floor >= 0.5 && (ratio < 0.75 || ratio * floor >= 0.75 - 1e-9), `${ratio}`);
}
// Whatever the machine, it never ends up slower or hopping.
let worst = 0;
for (let script = 2; script <= 60; script += 7) for (let draw = 2; draw <= 90; draw += 8) for (const kept of [1, 0.707, 0.5]) for (const hz of [60, 120]) {
  r = fly({ script, draw, kept, hz, minutes: 8 });
  worst = Math.max(worst, r.moves.length);
  assert.ok(r.ms <= beat(script + draw, hz) + 1e-9);
}
assert.ok(worst <= 10, `${worst} changes in eight minutes`);
console.log(`  ok  648 machines: never slower, at most ${worst} changes in 8 minutes`);
console.log('Alles goed.');
