#!/usr/bin/env node
// Do the lines on the glass that say how the aeroplane is set stay clear of
// what stands beside them?
//
//   node scripts/test-glass.mjs
//
// They did not. "gear · flaps 1 · ground · brake" is what every flight opens
// with, and it ended 27 units past the place where the wind readout begins on
// the same row: "brake" printed through "347/02" on the first screen a
// visitor sees, and "ground · spoilers" through it on every landing roll.
// The line is now two (`configLines` in panel.js), and this holds the longest
// each can become, for every aeroplane in the fleet, against the room it has.
// On paper, by counting letters; `npm run test:sky` measures the drawn text.
import { FLEET } from '../src/fly/fleet.js';
import { configLines, flightPathMarker, GLASS_TEXT } from '../src/fly/panel.js';

let failed = 0;
const check = (ok, text) => {
  console.log(`  ${ok ? 'ok ' : 'NOT'} ${text}`);
  if (!ok) failed += 1;
};
const endOf = (line) => GLASS_TEXT.left + line.length * GLASS_TEXT.charPx;
const GAP = GLASS_TEXT.charPx; // one letter of air

console.log('Flight path marker relative to the nose');
const rad = Math.PI / 180;
const approach = {
  heading: 357 * rad, groundTrack: 3 * rad, pitch: 2 * rad, bank: 0,
  speed: 80, groundSpeed: 60, vs: -60 * Math.tan(3 * rad),
};
const near = (a, b) => Math.abs(a - b) < 1e-6;
const right = flightPathMarker(approach);
check(near(right.x, 54) && near(right.y, 45),
  `across north, six degrees right and five below the nose: ${right.x.toFixed(1)}, ${right.y.toFixed(1)}`);
const left = flightPathMarker({ ...approach, heading: 3 * rad, groundTrack: 357 * rad });
check(near(left.x, -54), 'the opposite crab puts the marker to the left');
const banked = flightPathMarker({ ...approach, bank: 30 * rad });
// Distance down the rotated ladder, measured from its horizon.
const below = banked.x * 0.5 + banked.y * Math.cos(30 * rad) - 2 * 9;
check(near(below, 27), `in a 30° bank with a headwind, on the GP line: ${below.toFixed(1)} below the horizon`);
const strong = flightPathMarker({ ...approach, groundTrack: 13 * rad, bank: 30 * rad });
check(near(strong.x * 0.5 + strong.y * Math.cos(30 * rad), 45)
  && near(strong.x * Math.cos(30 * rad) - strong.y * 0.5, 108),
  'drift stops at twelve degrees along the tilted GP line');
const stationary = flightPathMarker({ ...approach, groundSpeed: 0, vs: 0, groundTrack: Math.PI });
check(stationary.x === 0, 'no sideways jump from an arbitrary track at rest');
const simple = flightPathMarker({ heading: 1, pitch: 0, bank: 0, speed: 60, vs: approach.vs });
check(simple.x === 0 && near(simple.y, 27), 'without a ground track, follow the heading');

console.log('What the lines say');
const start = configLines({ gear: true, flaps: 1, flapLabel: '1', onGround: true }, { brakes: true });
check(start.config === 'gear · flaps 1' && start.state === 'ground · brake',
  `on the runway before the start: "${start.config}" / "${start.state}"`);
const climb = configLines({ gear: false, flaps: 0, flapLabel: '0', onGround: false });
check(climb.config === 'clean · flaps 0' && climb.state === '', `climbing away: "${climb.config}" / "${climb.state}"`);
const descent = configLines({ gear: false, flaps: 0, onGround: false }, { speedbrake: true });
check(descent.state === 'speedbrake', `speedbrake out in the air: "${descent.state}"`);
const roll = configLines({ gear: true, flaps: 3, onGround: true, groundSpoilers: true }, { brakes: true, speedbrake: true });
check(roll.state === 'ground · brake · spoilers', `landing roll: "${roll.state}"`);
const parked = configLines({ gear: true, flaps: 0, onGround: true }, { brakes: true, speedbrake: true });
check(parked.state === 'ground · brake · spoilers', `parked with the lever pulled: "${parked.state}"`);

console.log('The room they have (glass units, 1000 wide)');
// The line as it was, to show the check would have caught it.
const old = 'gear · flaps 1 · ground · brake';
check(endOf(old) + GAP > GLASS_TEXT.windX,
  `the old single line ended at ${endOf(old).toFixed(0)}, the wind begins at ${GLASS_TEXT.windX}`);
for (const type of Object.values(FLEET)) {
  const names = type.flapNames ?? ['0'];
  let longest = { config: '', state: '' };
  for (const [flaps, flapLabel] of names.entries()) {
    for (const gear of [true, false]) {
      for (const onGround of [true, false]) {
        for (const brakes of [true, false]) {
          for (const speedbrake of [true, false]) {
            for (const groundSpoilers of [true, false]) {
              const lines = configLines({ gear, flaps, flapLabel, onGround, groundSpoilers }, { brakes, speedbrake });
              if (lines.config.length > longest.config.length) longest = { ...longest, config: lines.config };
              if (lines.state.length > longest.state.length) longest = { ...longest, state: lines.state };
            }
          }
        }
      }
    }
  }
  check(endOf(longest.config) + GAP <= GLASS_TEXT.windX,
    `${type.label}: "${longest.config}" ends at ${endOf(longest.config).toFixed(0)}, before the wind at ${GLASS_TEXT.windX}`);
  check(endOf(longest.state) + GAP <= GLASS_TEXT.tapeX,
    `${type.label}: "${longest.state}" ends at ${endOf(longest.state).toFixed(0)}, before the heading tape at ${GLASS_TEXT.tapeX}`);
}

console.log(failed ? `\n${failed} failed` : '\nAll good');
process.exit(failed ? 1 : 0);
