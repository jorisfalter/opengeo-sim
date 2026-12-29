// Your own landing light: when it is on, and where on the runway it lands.
//
// What it looks like is a photograph and a pair of eyes. What is checked
// here is the arithmetic that decides it: the pool is on the touchdown zone
// in a normal approach, it covers the runway and not the countryside, it
// is nothing at all by day, and the pass is switched off when it adds
// nothing. The shader is written from the same constants (landinglight.js).
import { Cartesian3, Matrix4, Transforms } from 'cesium';

import {
  AIM_DEG, FALLOFF_M, INNER_DEG, OUTER_DEG, REACH_M, TAXI,
  axisENU, beam, boost, ceiling, falloff, limited, litFactor, switchedOn,
} from '../src/fly/landingbeam.js';
import { FS, createLandingLight } from '../src/fly/landinglight.js';
import { bodyFrame } from '../src/fly/aircraft.js';

let bad = 0;
const ok = (what, detail = '') => console.log(`  ok  ${what}${detail ? ` — ${detail}` : ''}`);
const fail = (what, detail) => {
  bad += 1;
  console.log(`  XX  ${what}${detail ? ` — ${detail}` : ''}`);
};
const check = (cond, what, detail = '') => (cond ? ok(what, detail) : fail(what, detail));
const DEG = Math.PI / 180;
const KT = 0.514444;
const FT = 0.3048;
const f2 = (x) => x.toFixed(2);

// A night, as sky.js has it: the photograph at 6 % (1 - 0.94).
const NIGHT = { night: 1, gloom: 0.06 };

console.log('Aan en uit');
check(switchedOn({ onGround: true, groundSpeed: 0 }) === TAXI, 'stilstaand op de grond: taxilicht', `${TAXI}`);
check(switchedOn({ onGround: true, groundSpeed: 40 * KT }) === 1, 'startrol (40 kt): vol');
{
  const mid = switchedOn({ onGround: true, groundSpeed: 20 * KT });
  check(mid > TAXI && mid < 1, 'tussen 10 en 30 kt loopt het op', f2(mid));
}
check(switchedOn({ onGround: false, gear: true, agl: 300 }) === 1, 'in de lucht, wielen uit, laag: aan');
check(switchedOn({ onGround: false, gear: false, agl: 300 }) === 0, 'wielen in: uit');
check(switchedOn({ onGround: false, gear: true, agl: 1200 }) === 0, 'hoger dan de bundel reikt: uit, kost niets');
check(switchedOn({ onGround: false, gear: true, agl: 300, alt: 4400 }) === 1,
  'El Alto: telt boven de grond, niet boven zee');
check(switchedOn(null) === 0, 'geen toestel: uit');

console.log('Dag en nacht');
check(boost(0, 1) === 0, 'overdag niets');
check(boost(0, 0.6) === 0, 'onder een dek op de middag niets');
check(boost(0.01, 0.9) === 0, 'een zweem van schemering: nog niets (de pas blijft uit)');
{
  const dusk = boost(0.5, 0.53);
  const night = boost(NIGHT.night, NIGHT.gloom);
  check(dusk > 0 && dusk < night, 'schemering zwakker dan nacht', `${f2(dusk)} < ${f2(night)}`);
  // At the heart of the beam the photograph comes back to LIT of daylight.
  check(Math.abs((1 + night) * NIGHT.gloom - (NIGHT.gloom + 0.5)) < 1e-9,
    'in het hart: de helft van de daglichtfoto terug', f2((1 + night) * NIGHT.gloom));
}

console.log('De bundel');
check(beam(1) === 1, 'op de as vol');
check(beam(Math.cos((INNER_DEG - 0.1) * DEG)) === 1, `binnen ${INNER_DEG}° vol`);
check(beam(Math.cos((OUTER_DEG + 0.1) * DEG)) === 0, `buiten ${OUTER_DEG}° niets`);
{
  let last = 2;
  let down = true;
  for (let deg = 0; deg <= 30; deg += 0.5) {
    const b = beam(Math.cos(deg * DEG));
    if (b > last + 1e-12) down = false;
    last = b;
  }
  check(down, 'neemt af met de hoek, zonder sprong terug');
}
check(Math.abs(falloff(FALLOFF_M) - 0.5) < 1e-9, `op ${FALLOFF_M} m de helft`);
check(falloff(REACH_M) === 0, `op ${REACH_M} m niets`);
check(falloff(0) === 1, 'bij de lamp zelf geen pool, één');

// The whole picture, with the aeroplane facing north along the runway, the
// lamp at the origin, the ground at -h.
const runway = (h, pitchDeg, lamp, light = NIGHT) => {
  const axis = axisENU(0, pitchDeg * DEG, 0);
  return (ahead, side = 0) => litFactor([side, ahead, -h], axis, lamp, light.night, light.gloom);
};

console.log('Lampen op de grond houden hun kleur');
{
  // Asphalt at night (albedo 0.3 at 6 %), a white stripe (0.85), and the
  // brightest channel of a blue taxiway lamp and a red stop bar.
  const full = boost(NIGHT.night, NIGHT.gloom);
  const out = (b, gloom = NIGHT.gloom, gain = full) => b * (1 + limited(gain, b, gloom));
  check(limited(full, 0.3 * NIGHT.gloom, NIGHT.gloom) === full, 'asfalt krijgt al het licht');
  check(limited(full, 0.85 * NIGHT.gloom, NIGHT.gloom) === full, 'een witte streep ook');
  check(out(1) === 1 && out(0.6) === 0.6, 'een lamp niets: hij wordt niet wit');
  const dusk = boost(0.5, 0.5);
  check(limited(dusk, 0.85 * 0.5, 0.5) === dusk, 'in de schemering is een lichte foto geen lamp');
  // The soft edge of a lamp must not end up brighter than its middle.
  let rising = true;
  for (const gain of [0.5, 2, 4, full]) {
    for (let b = 0.01; b <= 1; b += 0.01) if (out(b, NIGHT.gloom, gain) < out(b - 0.01, NIGHT.gloom, gain) - 1e-9) rising = false;
  }
  check(rising, 'geen donkere ring om een lamp: feller blijft feller');
  check(out(0.15) <= ceiling(NIGHT.gloom) + 1e-9, 'de gloed om een lamp loopt niet naar wit', f2(out(0.15)));
}

console.log('Korte finale, nacht (A320, 50 ft, neus 2,5° op)');
{
  // The centre of gravity is 3.5 m over the wheels on the A320.
  const at = runway(50 * FT + 3.5, 2.5, 1);
  let best = { d: 0, f: 1 };
  const row = [];
  for (let d = 50; d <= 900; d += 50) {
    const f = at(d);
    if (f > best.f) best = { d, f };
    row.push(`${d} m ×${f2(f)}`);
  }
  console.log(`      hartlijn: ${row.join(', ')}`);
  // At fifty feet on a 3° path the threshold is under you and the
  // touchdown zone markings are the next 150 to 900 m: the pool has to be
  // on its first part, not under the nose and not out at the far end.
  check(best.d >= 75 && best.d <= 300, 'het felste stuk ligt op het begin van de landingszone', `${best.d} m, ×${f2(best.f)}`);
  check(at(150) >= 2 && at(250) >= 1.5, 'en het licht reikt over de eerste streepparen', `150 m ×${f2(at(150))}, 250 m ×${f2(at(250))}`);
  check(best.f >= 2, 'en is daar zichtbaar lichter (minstens ×2)', f2(best.f));
  const edge = at(best.d, 22.5);
  check(edge >= 1 + 0.5 * (best.f - 1), 'de baanrand (22,5 m opzij) krijgt minstens de helft', `×${f2(edge)}`);
  const grass = at(best.d, 150);
  check(grass < 1.05, 'het gras 150 m opzij blijft donker', `×${f2(grass)}`);
  check(at(950) === 1, `voorbij ${REACH_M} m niets`);
}

console.log('Hoger op de finale (500 ft)');
{
  const at = runway(500 * FT + 3.5, 2.5, 1);
  let best = 1;
  for (let d = 50; d <= 900; d += 25) best = Math.max(best, at(d));
  check(best < 1.6, 'nog geen pool op de grond: een lamp reikt niet zo ver', `hoogstens ×${f2(best)}`);
}

console.log('Taxiën, nacht (A320 op de grond)');
{
  const at = runway(3.5, 0, TAXI);
  const near = at(30);
  check(near >= 1.8, 'een pool voor de neus', `30 m ×${f2(near)}`);
  check(at(30) < runway(3.5, 0, 1)(30), 'het taxilicht is zwakker dan het landingslicht');
  check(at(0.5) < 1.2, 'niet onder de neus zelf', `0,5 m vooruit ×${f2(at(0.5))}`);
}

console.log('Overdag op dezelfde finale');
{
  const at = runway(50 * FT + 3.5, 2.5, 1, { night: 0, gloom: 1 });
  let same = true;
  for (let d = 0; d <= 900; d += 10) if (at(d) !== 1 || at(d, 20) !== 1) same = false;
  check(same, 'overal precies ×1');
}

console.log('De as');
{
  const level = axisENU(0, 0, 0);
  check(Math.abs(Math.hypot(...level) - 1) < 1e-12, 'eenheidsvector');
  check(Math.abs(Math.asin(-level[2]) / DEG - AIM_DEG) < 1e-9, `${AIM_DEG}° onder de neus`);
  const east = axisENU(90 * DEG, AIM_DEG * DEG, 0);
  check(east[0] > 0.999999 && Math.abs(east[2]) < 1e-9, 'koers 90, neus 6° op: recht naar het oosten');
  const banked = axisENU(0, 0, 30 * DEG);
  // Aimed below the nose, so in a right bank it swings with the floor of
  // the aeroplane, which faces down and to the left.
  check(Math.abs(Math.hypot(...banked) - 1) < 1e-12 && banked[0] < 0 && banked[2] < 0,
    'rechts gekanteld: de bundel volgt de vloer, naar links omlaag', `oost ${banked[0].toFixed(3)}`);
}

{
  // The same attitude the aeroplane is drawn in (aircraft.js bodyFrame):
  // the nose AIM_DEG down in its own frame, back into east-north-up.
  const where = Cartesian3.fromDegrees(11.35, 47.26, 600);
  const enuInv = Matrix4.inverseTransformation(Transforms.eastNorthUpToFixedFrame(where), new Matrix4());
  let worst = 0;
  for (const [h, p, b] of [[0, 0, 0], [37, 4, -12], [212, -3, 25], [300, 9, 40]]) {
    const frame = bodyFrame(where, h * DEG, p * DEG, b * DEG, new Matrix4());
    const local = Matrix4.multiplyByPointAsVector(frame, new Cartesian3(0, Math.cos(AIM_DEG * DEG), -Math.sin(AIM_DEG * DEG)), new Cartesian3());
    const back = Matrix4.multiplyByPointAsVector(enuInv, local, new Cartesian3());
    const mine = axisENU(h * DEG, p * DEG, b * DEG);
    worst = Math.max(worst, Math.abs(back.x - mine[0]), Math.abs(back.y - mine[1]), Math.abs(back.z - mine[2]));
  }
  check(worst < 1e-9, 'dezelfde as als het getekende toestel (bodyFrame)', `grootste verschil ${worst.toExponential(1)}`);
}

console.log('De pas');
{
  check(FS.includes('COS_INNER') && FS.includes(Math.cos(INNER_DEG * DEG).toFixed(6)),
    'de shader rekent met dezelfde hoek');
  check(!/depthTexture\b/.test(FS.replace(/groundDepth/g, '')), 'leest de diepte van de globe, niet depthTexture');
  const added = [];
  const camera = { positionWC: Cartesian3.fromDegrees(4.76, 52.3, 120) };
  const viewer = {
    scene: {
      context: { uniformState: {}, defaultTexture: {} },
      camera,
      postProcessStages: { add: (stage) => (added.push(stage), stage), remove() {} },
    },
  };
  const light = createLandingLight(viewer);
  const stage = added[0];
  const position = Cartesian3.fromDegrees(4.76, 52.3, 100);
  check(stage && stage.enabled === false, 'bij het maken uit');
  light.update({ position, heading: 0, pitch: 0, lamp: 1, night: 0, gloom: 1 });
  check(stage.enabled === false, 'overdag uit: kost niets');
  light.update({ position, heading: 0, pitch: 0, lamp: 0, ...NIGHT });
  check(stage.enabled === false, "'s nachts maar niet uit de cockpit of wielen in: uit");
  light.update({ position, heading: 0, pitch: 0, lamp: 1, ...NIGHT });
  check(stage.enabled === true, "'s nachts in de cockpit: aan", `sterkte ${light.state.strength}`);
  const lamp = stage.uniforms.lamp();
  check(Math.abs(lamp.z - Cartesian3.subtract(position, camera.positionWC, new Cartesian3()).z) < 1e-9
    && Cartesian3.magnitude(lamp) > 19 && Cartesian3.magnitude(lamp) < 21,
    'de lamp ten opzichte van de camera, klein getal', `${f2(Cartesian3.magnitude(lamp))} m`);
  // The axis in world axes, back into east-north-up, is the one tested above.
  const axis = stage.uniforms.axis();
  const enu = Transforms.eastNorthUpToFixedFrame(position);
  const back = Matrix4.multiplyByPointAsVector(Matrix4.inverseTransformation(enu, new Matrix4()), axis, new Cartesian3());
  const want = axisENU(0, 0, 0);
  check(Math.abs(back.x - want[0]) + Math.abs(back.y - want[1]) + Math.abs(back.z - want[2]) < 1e-9,
    'de as in wereldassen is dezelfde as');
  light.toggle(false);
  check(stage.enabled === false && stage.uniforms.strength() === 0, '?landinglight=0: uit');
}

if (bad) {
  console.log(`\n${bad} fout`);
  process.exit(1);
}
console.log('\nalles goed');
