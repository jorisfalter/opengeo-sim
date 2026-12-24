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

import {
  wrapOrigin, COARSE_M, FINE_M, FS, PERIOD_M, REACH_M, WRAP_CELLS,
} from '../src/fly/detail.js';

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
}

console.log('Over een omwikkelvlak heen');
{
  // The wrap keeps the pattern aligned to the ground, but that alone is not
  // enough: crossing a wrap plane drops the origin by a whole period, so the
  // noise is then asked about a lattice index a whole number of cells away.
  // Unless the noise repeats at exactly that period, the cells under the
  // aeroplane get other numbers in one frame. That was the case until
  // 2026-12-24, once every 198 m. Found by review, by the same bug in
  // concrete.js.
  //
  // The GPU cannot be asked from here, so this is the shader's noise written
  // out again in float32, and the checks after it hold the shader text to
  // the same construction.
  const f = Math.fround;
  const fract = (x) => f(x - Math.floor(x));
  const hash = ([x, y, z]) => {
    let px = f(fract(f(f(x * f(0.3183099)) + f(0.71))) * 17);
    let py = f(fract(f(f(y * f(0.3183099)) + f(0.113))) * 17);
    let pz = f(fract(f(f(z * f(0.3183099)) + f(0.419))) * 17);
    return fract(f(f(f(px * py) * pz) * f(f(px + py) + pz)));
  };
  const mix = (a, b, t) => f(a + f(f(b - a) * t));
  const mod = (x, y) => f(x - f(y * Math.floor(f(x / y))));
  // cells === null is the noise as it was: the index straight into the hash.
  const noise = (p, cells) => {
    const i = p.map((v) => Math.floor(v));
    const t = p.map((v, k) => { const r = f(v - i[k]); return f(r * f(r * f(3 - 2 * r))); });
    const wrap = (v) => (cells === null ? v : Math.floor(mod(f(v + 0.5), cells)));
    const a = i.map(wrap);
    const b = i.map((v) => wrap(v + 1));
    const h = (x, y, z) => hash([x ? b[0] : a[0], y ? b[1] : a[1], z ? b[2] : a[2]]);
    return mix(
      mix(mix(h(0, 0, 0), h(1, 0, 0), t[0]), mix(h(0, 1, 0), h(1, 1, 0), t[0]), t[1]),
      mix(mix(h(0, 0, 1), h(1, 0, 1), t[0]), mix(h(0, 1, 1), h(1, 1, 1), t[0]), t[1]),
      t[2],
    );
  };
  // What the shader does with one ground point seen from one camera:
  // at = origin + toPoint, in float32, and both layers of grain.
  const grainAt = (ground, camera, period, wrapped) => {
    const at = ['x', 'y', 'z'].map((k) => {
      const rest = camera[k] % period;
      const origin = rest < 0 ? rest + period : rest;
      return f(f(origin) + f(ground[k] - camera[k]));
    });
    const cellsFine = wrapped ? Math.round(period / FINE_M) : null;
    const cellsCoarse = wrapped ? Math.round(period / COARSE_M) : null;
    return f(noise(at.map((v) => f(v / f(FINE_M))), cellsFine) - 0.5)
      + f(noise(at.map((v) => f(v / f(COARSE_M))), cellsCoarse) - 0.5) * 1.3;
  };

  // Schiphol again, with the camera put two centimetres either side of a
  // wrap plane in x and the same ground points looked at from both.
  const near = { x: 3899225.2, y: 316566.4, z: 5033447.1 };
  const crossing = (period) => {
    const plane = Math.ceil(near.x / period) * period;
    return [
      { ...near, x: plane - 0.02 },
      { ...near, x: plane + 0.02 },
    ];
  };
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const points = Array.from({ length: 2000 }, () => {
    const r = REACH_M * Math.sqrt(random());
    const a = random() * 2 * Math.PI;
    const up = (random() - 0.5) * 20;
    return { dx: r * Math.cos(a), dy: r * Math.sin(a), dz: up };
  });
  const jumps = (period, wrapped) => {
    const [before, after] = crossing(period);
    let moved = 0;
    let worst = 0;
    for (const { dx, dy, dz } of points) {
      const ground = { x: before.x + dx, y: before.y + dy, z: before.z + dz };
      const d = Math.abs(grainAt(ground, before, period, wrapped) - grainAt(ground, after, period, wrapped));
      worst = Math.max(worst, d);
      if (d > 0.01) moved += 1;
    }
    return { moved, worst };
  };

  const old = jumps(198, false);
  check(old.moved > points.length / 2,
    'zo was het: de oude ruis springt bij het passeren van een vlak (controle van de meting)',
    `${old.moved} van ${points.length} punten, tot ${old.worst.toFixed(3)}`);
  const now = jumps(PERIOD_M, true);
  check(now.moved === 0 && now.worst < 1e-3,
    'en de omwikkelde ruis springt nergens',
    `${now.moved} van ${points.length} punten, hoogstens ${now.worst.toExponential(1)}`);

  // Held to the shader text, so that the copy above cannot be right while
  // the shader is not.
  check(/vec3 a = wrapCell\(i, cells\);/.test(FS) && /vec3 b = wrapCell\(i \+ 1\.0, cells\);/.test(FS)
    && /floor\(mod\(i \+ 0\.5, cells\)\)/.test(FS),
    'de shader omwikkelt de roosterindex, op dezelfde manier');
  check(!/hash\(i \+/.test(FS), 'en geeft de kale index nergens meer aan de hash');
  const fineCells = Number(FS.match(/const float FINE_CELLS = ([\d.]+);/)?.[1]);
  const coarseCells = Number(FS.match(/const float COARSE_CELLS = ([\d.]+);/)?.[1]);
  check(Math.abs(fineCells * FINE_M - PERIOD_M) < 1e-9 && Math.abs(coarseCells * COARSE_M - PERIOD_M) < 1e-9,
    'met per laag precies de cellen van een periode', `${fineCells} fijn, ${coarseCells} grof`);
  check(/noise\(at \/ fine, FINE_CELLS\)/.test(FS) && /noise\(at \/ coarse, COARSE_CELLS\)/.test(FS),
    'en elke laag krijgt zijn eigen aantal');
  check(Math.abs(wrapOrigin({ x: PERIOD_M * 3 + 1, y: 0, z: 0 }).x - 1) < 1e-6,
    'en de oorsprong wordt naar diezelfde periode omgewikkeld');
  // Now that the noise repeats, the repeat must not be visible: the grain
  // covers a disc of twice the reach, and the period has to be longer.
  check(PERIOD_M > 2 * REACH_M, 'de herhaling past niet binnen het stuk grond met korrel',
    `${PERIOD_M.toFixed(0)} m tegen ${2 * REACH_M} m`);
}

console.log(bad === 0 ? '\nAlles klopt.' : `\n${bad} keer niet goed.`);
process.exit(bad === 0 ? 0 : 1);
