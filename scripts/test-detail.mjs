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
import { wrapOrigin, COARSE_M, FINE_M, REACH_M } from '../src/fly/detail.js';

let bad = 0;
const ok = (what, detail = '') => console.log(`  ok  ${what}${detail ? ` — ${detail}` : ''}`);
const fail = (what, detail) => {
  bad += 1;
  console.log(`  XX  ${what}${detail ? ` — ${detail}` : ''}`);
};
const check = (cond, what, detail = '') => (cond ? ok(what, detail) : fail(what, detail));

const period = FINE_M * COARSE_M;

console.log('De omwikkeling');
{
  // Where the earth actually is: a point on the surface is six and a half
  // million metres from its centre, and a float stops being able to tell
  // centimetres apart long before that. The wrap is why the shader never
  // forms that number.
  const schiphol = { x: 3899225.2, y: 316566.4, z: 5033447.1 };
  const wrapped = wrapOrigin(schiphol);
  check(wrapped.every((v) => v >= 0 && v < period),
    'alles valt binnen een periode', `0 tot ${period} m`);
  check(wrapped.every((v) => Number.isFinite(v)), 'en het zijn getallen');

  // The whole point: the wrap must leave the noise coordinate unchanged.
  // A step of exactly one period has to come back to the same place.
  const same = wrapOrigin({ x: schiphol.x + period, y: schiphol.y, z: schiphol.z });
  check(Math.abs(same[0] - wrapped[0]) < 1e-6,
    'een stap van precies een periode verandert niets',
    `${wrapped[0].toFixed(4)} tegen ${same[0].toFixed(4)}`);
  const moved = wrapOrigin({ x: schiphol.x + 1, y: schiphol.y, z: schiphol.z });
  check(Math.abs(moved[0] - wrapped[0] - 1) < 1e-6 || Math.abs(moved[0] - wrapped[0] + period - 1) < 1e-6,
    'en een meter opzij is een meter opzij');
}

console.log('Aan de verkeerde kant van nul');
{
  // Half the planet has negative coordinates, and a remainder in JavaScript
  // keeps the sign of what went in. Left alone, everything west of
  // Greenwich would get a negative noise coordinate.
  const negative = wrapOrigin({ x: -1234567.8, y: -9876543.2, z: -55.5 });
  check(negative.every((v) => v >= 0), 'niets komt er negatief uit', `${negative.map((v) => v.toFixed(1)).join(', ')}`);
  check(negative.every((v) => v < period), 'en niets valt buiten de periode');
  // A metre either side of the origin must be a metre apart, not a period
  // apart: that is the seam the sign bug would leave at the meridian.
  const left = wrapOrigin({ x: -0.5, y: 0, z: 0 })[0];
  const right = wrapOrigin({ x: 0.5, y: 0, z: 0 })[0];
  const gap = Math.min(Math.abs(left - right), period - Math.abs(left - right));
  check(Math.abs(gap - 1) < 1e-9, 'en over nul heen zit er geen naad', `${gap.toFixed(6)} m`);
}

console.log('De maten');
{
  check(FINE_M > 0.5 && FINE_M < 5, 'de fijne korrel is ongeveer een stoeptegel', `${FINE_M} m`);
  check(COARSE_M > FINE_M * 4, 'de grove is veel groter', `${COARSE_M} m`);
  check(REACH_M > 100 && REACH_M < 2000,
    'en voorbij een paar honderd meter is de foto weer scherp genoeg', `${REACH_M} m`);
  check(Math.abs((period / FINE_M) - COARSE_M) < 1e-9 && Math.abs((period / COARSE_M) - FINE_M) < 1e-9,
    'een omwikkeling bedient allebei de lagen');
}

console.log(bad === 0 ? '\nAlles klopt.' : `\n${bad} keer niet goed.`);
process.exit(bad === 0 ? 0 : 1);
