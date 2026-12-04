// The one piece of the detail pass that is arithmetic.
//
// Whether grain makes stretched ground read as ground is a photograph and a
// pair of eyes: measured on the threshold at Schiphol with the eye five
// metres up, against a control of two identical frames, the grain moves
// 754,500 pixels where the scene's own variation moves 67,011.
//
// What is checked here is the wrap, and it is worth checking because it is
// the part that cannot be seen going wrong — it would show as noise that
// swims very slowly as the aeroplane crosses the world, which reads as a
// dirty lens and not as a bug.
import { Cartesian3 } from 'cesium';

import { wrapOrigin, COARSE_M, FINE_M, REACH_M, WRAP_CELLS } from '../src/fly/detail.js';

let bad = 0;
const ok = (what, detail = '') => console.log(`  ok  ${what}${detail ? ` — ${detail}` : ''}`);
const fail = (what, detail) => {
  bad += 1;
  console.log(`  XX  ${what}${detail ? ` — ${detail}` : ''}`);
};
const check = (cond, what, detail = '') => (cond ? ok(what, detail) : fail(what, detail));

const period = FINE_M * WRAP_CELLS;

console.log('De omwikkeling');
{
  // Where the earth actually is: a point on the surface is six and a half
  // million metres from its centre, and a float stops being able to tell
  // centimetres apart long before that. The wrap is why the shader never
  // forms that number.
  const schiphol = { x: 3899225.2, y: 316566.4, z: 5033447.1 };
  const wrapped = wrapOrigin(schiphol);
  // What Cesium will do with it, before anything about the arithmetic.
  // UniformFloatVec3.set reads .red and then .x and writes nothing at all
  // when it finds neither; in the shipped bundle that else branch is
  // stripped by the minifier, so an array left the uniform at (0, 0, 0) and
  // the grain rode along with the camera instead of staying on the ground.
  // Found by randomlander in a dev build, where the same thing throws.
  check(wrapped instanceof Cartesian3, 'het is een Cartesian3 en geen array');
  check(typeof wrapped.x === 'number' && typeof wrapped.y === 'number'
    && typeof wrapped.z === 'number', 'en Cesium vindt er x, y en z op');
  check(!Array.isArray(wrapped), 'nadrukkelijk geen array');
  const axes = (c) => [c.x, c.y, c.z];
  check(axes(wrapped).every((v) => v >= 0 && v < period),
    'alles valt binnen een periode', `0 tot ${period} m`);
  check(axes(wrapped).every((v) => Number.isFinite(v)), 'en het zijn getallen');

  // And into a Cartesian3 handed in, which is what the per-frame uniform
  // does so that it does not allocate sixty times a second.
  const reused = new Cartesian3();
  const back = wrapOrigin(schiphol, FINE_M, reused);
  check(back === reused, 'een meegegeven Cartesian3 wordt hergebruikt');
  check(back.x === wrapped.x, 'en geeft hetzelfde antwoord');

  // The whole point: the wrap must leave the noise coordinate unchanged.
  // A step of exactly one period has to come back to the same place.
  const same = wrapOrigin({ x: schiphol.x + period, y: schiphol.y, z: schiphol.z });
  check(Math.abs(same.x - wrapped.x) < 1e-6,
    'een stap van precies een periode verandert niets',
    `${wrapped.x.toFixed(4)} tegen ${same.x.toFixed(4)}`);
  const moved = wrapOrigin({ x: schiphol.x + 1, y: schiphol.y, z: schiphol.z });
  check(Math.abs(moved.x - wrapped.x - 1) < 1e-6 || Math.abs(moved.x - wrapped.x + period - 1) < 1e-6,
    'en een meter opzij is een meter opzij');
}

console.log('Aan de verkeerde kant van nul');
{
  // Half the planet has negative coordinates, and a remainder in JavaScript
  // keeps the sign of what went in. Left alone, everything west of
  // Greenwich would get a negative noise coordinate.
  const negative = wrapOrigin({ x: -1234567.8, y: -9876543.2, z: -55.5 });
  const neg = [negative.x, negative.y, negative.z];
  check(neg.every((v) => v >= 0), 'niets komt er negatief uit', `${neg.map((v) => v.toFixed(1)).join(', ')}`);
  check(neg.every((v) => v < period), 'en niets valt buiten de periode');
  // A metre either side of the origin must be a metre apart, not a period
  // apart: that is the seam the sign bug would leave at the meridian.
  const left = wrapOrigin({ x: -0.5, y: 0, z: 0 }).x;
  const right = wrapOrigin({ x: 0.5, y: 0, z: 0 }).x;
  const gap = Math.min(Math.abs(left - right), period - Math.abs(left - right));
  check(Math.abs(gap - 1) < 1e-9, 'en over nul heen zit er geen naad', `${gap.toFixed(6)} m`);
}

console.log('De maten');
{
  check(FINE_M > 0.5 && FINE_M < 5, 'de fijne korrel is ongeveer een stoeptegel', `${FINE_M} m`);
  check(COARSE_M > FINE_M * 4, 'de grove is veel groter', `${COARSE_M} m`);
  check(REACH_M > 100 && REACH_M < 2000,
    'en voorbij een paar honderd meter is de foto weer scherp genoeg', `${REACH_M} m`);
  // The one that matters, and the one the old version of this check could
  // not fail: the period has to be a whole number of *both* scales. It was
  // not — 2.2 x 19 = 41.8 is nineteen fine cells and 2.2 coarse ones — so
  // the coarse layer jumped to a different part of its own noise every 41.8
  // metres of flying. The old assertion compared period / FINE with COARSE,
  // which is true whatever the numbers are when the period is their
  // product, so it watched nothing. Found by review.
  const whole = (value) => Math.abs(value - Math.round(value)) < 1e-9;
  check(whole(period / FINE_M), 'de periode is een heel aantal fijne cellen',
    `${(period / FINE_M).toFixed(6)}`);
  check(whole(period / COARSE_M), 'en een heel aantal grove',
    `${(period / COARSE_M).toFixed(6)}`);
  check(period > REACH_M / 4, 'en hij is groot genoeg om niet binnen een blik te herhalen',
    `${period.toFixed(1)} m tegen ${REACH_M} m zicht`);
}

console.log(bad === 0 ? '\nAlles klopt.' : `\n${bad} keer niet goed.`);
process.exit(bad === 0 ? 0 : 1);
