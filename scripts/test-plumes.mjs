#!/usr/bin/env node
// Does a cooling tower steam as the day's air makes it, and do the right
// towers steam?
//
//   npm run test:plumes
//
// No network and no browser: the mixing arithmetic against figures worked by
// hand, the shape of the cloud in six kinds of weather, and the baked file
// against stations known to be running and known to be closed.
import { readFile } from 'node:fs/promises';
import { PLUMES } from '../src/fly/air.js';
import { groundsUnder } from '../src/fly/plumelayer.js';
import { overWater } from '../src/fly/contrails.js';
import { turned } from '../src/fly/tanktiles.js';
import {
  CALM_MS, FOOT_M, KINDS, LONGEST_M, REACH_KM, TOP_M, kindOf, mouthOf, nearest, piecesOf, plumeShape, rimOf, running, thinnest, towards, towerProfile, towersOf,
} from '../src/fly/plumes.js';

const fails = [];
const check = (what, good, detail = '') => {
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}${detail ? `: ${detail}` : ''}`);
  if (!good) fails.push(what);
};
const near = (a, b, by) => Math.abs(a - b) <= by;

// ---- 1. when the mixture is clear ------------------------------------------
check('saturated air never clears it', thinnest(5, 5) === 0 && thinnest(5, 7) === 0);
// 2 °C with a dew point of 0: 6.11 hPa round it, 26.4 in the tower at 22 °C.
// A tenth of tower air: 8.14 hPa at 4 °C, where air holds 8.13.
const cold = thinnest(2, 0);
check('a cold damp day: clear at one part in ten', near(cold, 0.1, 0.015), cold.toFixed(3));
{
  const vapour = cold * overWater(22) + (1 - cold) * overWater(0);
  check('and at that share the mixture is just saturated', near(vapour, overWater(2 + cold * 20), 0.01), `${vapour.toFixed(2)} hPa`);
}
// 20 °C with a dew point of 8: half and half is 42.2 hPa at 30 °C, which holds 42.4.
check('a dry spring day: clear at one part in two', near(thinnest(20, 8), 0.51, 0.03), thinnest(20, 8).toFixed(3));
check('a hot dry afternoon shows next to nothing', thinnest(38, 2) > 0.9, thinnest(38, 2).toFixed(3));
check('damper air keeps it longer, all the way',
  [-8, -4, 0, 4, 8, 11.9].map((dew) => thinnest(12, dew)).every((v, i, all) => !i || v < all[i - 1]));
check('colder air keeps it longer at the same humidity',
  [30, 20, 10, 0, -10].map((t) => thinnest(t, t - 6)).every((v, i, all) => !i || v < all[i - 1]));

// ---- 2. the cloud over one tower -------------------------------------------
// Doel's two large towers as the file has them, and one small one.
const big = { mouthM: 55, rimM: 170 };
const small = { mouthM: 14, rimM: 60 };
const days = {
  'winter morning, 2/0 °C, 8 kt': { tempC: 2, dewC: 0, windMs: 4 },
  'grey day, 10/6 °C, 10 kt': { tempC: 10, dewC: 6, windMs: 5 },
  'spring, 20/8 °C, 10 kt': { tempC: 20, dewC: 8, windMs: 5 },
  'summer, 30/12 °C, 8 kt': { tempC: 30, dewC: 12, windMs: 4 },
  'desert, 40/0 °C, 10 kt': { tempC: 40, dewC: 0, windMs: 5 },
  'calm frost, -5/-6 °C': { tempC: -5, dewC: -6, windMs: 0 },
};
const shapes = {};
for (const [name, air] of Object.entries(days)) {
  shapes[name] = plumeShape(big, air);
  const s = shapes[name];
  console.log(`      ${name}: ${s ? `${s.lengthM} m long, ${Math.round(s.riseM)} m up, ${Math.round(s.widestM)} m across at its widest${s.cloud ? ', into cloud' : ''}` : 'nothing'}`);
}
const [winter, grey, spring, summer, desert, frost] = Object.values(shapes);
check('a winter morning: over a kilometre long and half a kilometre up, and it ends', winter && winter.lengthM > 1000 && winter.lengthM < LONGEST_M && winter.riseM > 500 && !winter.cloud,
  `${winter?.lengthM} m`);
check('a grey day: kilometres too, and it ends', grey && grey.lengthM > 1000 && grey.lengthM < LONGEST_M && !grey.cloud, `${grey?.lengthM} m`);
check('a dry spring day: a small cloud over the rim', spring && spring.lengthM >= 100 && spring.lengthM < 600 && spring.riseM < 400, `${spring?.lengthM} m`);
check('a hot summer day: a puff', summer && summer.lengthM < 200 && summer.riseM < 200, `${summer?.lengthM} m`);
check('each drier day it clears lower', winter.riseM > grey.riseM && grey.riseM > spring.riseM && spring.riseM > summer.riseM,
  [winter, grey, spring, summer].map((s) => Math.round(s.riseM)).join(' > '));
check('in the desert there is none', desert === null);
check('in still frost it stands up: higher than it is long', frost && frost.riseM > frost.lengthM && frost.riseM <= TOP_M + 1, `${Math.round(frost?.riseM)} m up over ${frost?.lengthM} m`);
{
  const light = plumeShape(big, { tempC: 2, dewC: 0, windMs: 2 });
  const strong = plumeShape(big, { tempC: 2, dewC: 0, windMs: 12 });
  const up = (s) => s.points.find((p) => p.x > 0);
  check('a stronger wind lays it flatter', up(strong).z / up(strong).x < 0.5 * (up(light).z / up(light).x) && strong.riseM < light.riseM,
    `${Math.round(light.riseM)} m up in 4 kt, ${Math.round(strong.riseM)} m in 23 kt`);
  check('no wind at all is the same as almost none', JSON.stringify(plumeShape(big, { tempC: 2, dewC: 0, windMs: 0 }))
    === JSON.stringify(plumeShape(big, { tempC: 2, dewC: 0, windMs: CALM_MS / 1.3 })));
  const lidded = plumeShape(big, { tempC: 2, dewC: 0, windMs: 4, ceilingM: 470 });
  check('under a deck at 470 m it stops at the deck and runs along it', near(lidded.riseM, 300, 1) && lidded.riseM < winter.riseM && lidded.cloud && lidded.lengthM === LONGEST_M,
    `${Math.round(lidded.riseM)} m above the rim, ${lidded.lengthM} m long`);
  const fog = plumeShape(big, { tempC: 2, dewC: 2, windMs: 4, ceilingM: 60 });
  check('a deck below the rim: it does not climb, and nothing is not a number', fog.riseM === 0 && fog.points.every((p) => [p.x, p.z, p.r, p.a].every(Number.isFinite)));
  const little = plumeShape(small, days['grey day, 10/6 °C, 10 kt']);
  check('a small tower has a small cloud', little && little.lengthM < grey.lengthM / 2 && little.riseM < grey.riseM / 2, `${little?.lengthM} m`);
  check('no dew point reported: five degrees is assumed', JSON.stringify(plumeShape(big, { tempC: 10, windMs: 5 })) === JSON.stringify(plumeShape(big, { tempC: 10, dewC: 5, windMs: 5 })));
  check('no temperature: no cloud, and no exception', plumeShape(big, { tempC: null }) === null && plumeShape(big, { tempC: NaN }) === null);
}
for (const [name, s] of Object.entries(shapes)) {
  if (!s) continue;
  const p = s.points;
  const widest = p.findIndex((q) => q.r * 2 === s.widestM);
  const good = p.length >= 2 && p.length - 1 <= 5 && p[0].x === 0 && p[0].z === 0 && near(p[0].r, big.mouthM, 1e-9)
    && p.every((q, i) => !i || (q.x > p[i - 1].x && q.z >= p[i - 1].z && q.r > 0 && Number.isFinite(q.r)))
    // Wider up to its widest and narrower from there; under a deck it never narrows.
    && p.every((q, i) => !i || (i <= widest ? q.r >= p[i - 1].r : q.r < p[i - 1].r))
    && (s.cloud ? widest === p.length - 1 : p.at(-1).r < 0.5 * p[widest].r)
    && p.at(-1).a === 0 && p.slice(0, -1).every((q) => q.a === 1) && near(p.at(-1).x, s.lengthM, 1e-9);
  check(`${name}: from the mouth outwards, widening and then coming to a point`, good, `${p.length - 1} pieces`);
}
check('four plumes fit the shader', 4 * 5 <= PLUMES);
{
  // How far the straight pieces leave the curve they stand for: two-thirds
  // power up to where it stops climbing, level from there.
  const off = (s) => {
    const first = s.points[1];
    const level = s.points.find((p) => p.z >= s.riseM - 1e-9).x;
    let worst = 0;
    for (let i = 1; i < s.points.length; i += 1) {
      const a = s.points[i - 1]; const b = s.points[i];
      for (let k = 1; k < 10; k += 1) {
        const x = a.x + ((b.x - a.x) * k) / 10;
        const curve = (first.z / first.x ** (2 / 3)) * Math.min(x, level) ** (2 / 3);
        worst = Math.max(worst, Math.abs(curve - (a.z + ((b.z - a.z) * k) / 10)) / s.riseM);
      }
    }
    return worst;
  };
  const lidded = plumeShape(big, { tempC: 2, dewC: 0, windMs: 4, ceilingM: 470 });
  check('the pieces keep within a twentieth of the rise of the curve', off(winter) < 0.05 && off(lidded) < 0.05 && off(frost) < 0.05,
    `${(off(winter) * 100).toFixed(1)} %, ${(off(lidded) * 100).toFixed(1)} % under a deck`);
}

// ---- 3. in the world ---------------------------------------------------------
{
  const tower = { lat: 51.325, lon: 4.26, groundM: 48, rimM: 170 };
  const pieces = piecesOf(tower, grey.points, towards(270, [51.325, 4.26]), 0.5);
  const end = pieces.at(-1).to;
  check('a west wind carries it east', end.lon > tower.lon + 0.001 && near(end.lat, tower.lat, 1e-6));
  check('it starts at the rim and ends higher', near(pieces[0].from.alt, 218, 1e-9) && near(end.alt, 218 + grey.riseM, 1e-6));
  check('the pieces join', pieces.every((p, i) => !i || (p.from.lat === pieces[i - 1].to.lat && p.from.alt === pieces[i - 1].to.alt && p.from.r === pieces[i - 1].to.r)));
  check('half in reach is half as solid', pieces[0].from.a === 0.5 && end.a === 0);
  const east = (end.lon - tower.lon) * 111320 * Math.cos(tower.lat * Math.PI / 180);
  check('as far as it is long', near(east, grey.lengthM, 0.5), `${east.toFixed(1)} m`);
  check('still air: each tower leans its own way, the same every time',
    towards(null, [51.325, 4.26]) === towards(undefined, [51.325, 4.26]) && towards(null, [51.325, 4.26]) !== towards(null, [50.942, 4.427])
    && [[51.325, 4.26], [-33.9, 18.5], [35, -120.5]].every((r) => towards(null, r) >= 0 && towards(null, r) < 360));
}
{
  const row = [51.325, 4.26, 55, 170, 0];
  check('today is today for everybody', running(row, 20817) === running([...row], 20817));
  for (const [kind, { name, duty }] of KINDS.entries()) {
    let on = 0;
    for (let day = 20000; day < 23000; day += 1) on += running([51.325, 4.26, 55, 170, kind], day) ? 1 : 0;
    check(`a ${name} station runs ${Math.round(duty * 100)} days in a hundred`, near(on / 3000, duty, 0.03), `${(on / 30).toFixed(1)}`);
  }
  check('what it burns', kindOf('nuclear') === 0 && kindOf('coal;gas') === 1 && kindOf('lignite') === 1 && kindOf('gas;oil') === 2 && kindOf('biomass') === 3 && kindOf(undefined) === 3);
  check('a tower from its foot', near(mouthOf(138), 38.6, 0.1) && rimOf(138) === 172.5 && rimOf(138, 170) === 170 && rimOf(138, 3) === 172.5 && rimOf(400) === 200);
}

// ---- the ground they stand on -------------------------------------------------
{
  const two = [{ lat: -26.09, lon: 28.97 }, { lat: -26.091, lon: 28.971 }];
  const says = (...heights) => async (terrain, level, points) => { heights.forEach((h, i) => { if (h !== null) points[i].height = h; }); };
  const refused = (sample) => groundsUnder({}, two, sample).then(() => false, () => true);
  check('the ground as the terrain has it', JSON.stringify(await groundsUnder({}, two, says(1600, 1605))) === '[1600,1605]');
  check('one without an answer stands as high as its neighbour', JSON.stringify(await groundsUnder({}, two, says(null, 1605))) === '[1605,1605]');
  check('no answer at all is not sea level', await refused(says(null, null)) && await refused(says(undefined, undefined)));
  // Cesium's own sampler, with a terrain whose tile does not arrive.
  const { GeographicTilingScheme } = await import('cesium');
  const broken = { tilingScheme: new GeographicTilingScheme(), requestTileGeometry: () => Promise.reject(new Error('502')) };
  check('nor is a tile that did not arrive', await groundsUnder(broken, two).then(() => false, () => true));
}

// ---- 4. the file --------------------------------------------------------------
const file = JSON.parse(await readFile(new URL('../public/fly/plumes.json', import.meta.url), 'utf8'));
const rows = file.plumes;
const bytes = JSON.stringify(file).length;
check('the file: over a thousand plumes in under 100 kB, with its credit', rows.length > 1000 && bytes < 100000 && /OpenStreetMap/.test(file.credit), `${rows.length} in ${(bytes / 1024).toFixed(0)} kB`);
check('every row is a place, a mouth, a rim and a kind', rows.every(([lat, lon, mouth, rim, kind]) =>
  Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && mouth >= Math.floor(mouthOf(FOOT_M)) && mouth < 200 && rim >= 20 && rim <= 220 && KINDS[kind]));
const towers = rows.flatMap(towersOf);
check('every tower is a foot and a rim a tower can have', rows.every((r) => (r.length - 6) % 4 === 0) && towers.length > 3000
  && towers.every((t) => t.foot >= FOOT_M / 2 && t.foot <= 130 && t.rim >= 20 && t.rim <= 220), `${towers.length} towers`);
{
  // Doel's two large towers are 172 m apart and one cloud. It hung between them.
  const doel = rows.find((r) => Math.hypot(r[0] - 51.3256, r[1] - 4.2616) < 0.002 && r[3] === 170);
  const [first, second, ...more] = towersOf(doel);
  const apart = Math.hypot((first.lat - second.lat) * 111320, (first.lon - second.lon) * 111320 * Math.cos(first.lat * Math.PI / 180));
  check('Doel: the steam starts on one of its two towers, the other stands where it is', near(apart, 200, 12) && !more.length
    && [[51.32476, 4.26196], [51.32651, 4.26122]].every(([lat, lon]) => [first, second].some((t) => near(t.lat, lat, 2e-5) && near(t.lon, lon, 3e-5))), `${apart.toFixed(0)} m apart`);
  const from = plumeShape({ mouthM: doel[2], rimM: doel[3], startM: mouthOf(2 * doel[5]) }, { tempC: 2, dewC: 0, windMs: 4 });
  const whole = plumeShape({ mouthM: doel[2], rimM: doel[3] }, { tempC: 2, dewC: 0, windMs: 4 });
  const profile = towerProfile(first);
  const rim = profile.find(([, z]) => z === first.rim);
  check('it leaves as wide as that tower, within its wall, and is the cloud of both further on',
    from.points[0].r < rim[0] && from.points[0].r > 0.9 * rim[0] && JSON.stringify(from.points.slice(1)) === JSON.stringify(whole.points.slice(1)),
    `${from.points[0].r.toFixed(1)} m in a rim of ${rim[0].toFixed(1)}`);
  const waist = Math.min(...profile.slice(0, 12).map(([r]) => r));
  check('a tower is widest at the foot, has a waist, and goes on into the ground', near(profile[1][0], first.foot, 0.01) && waist < 0.6 * first.foot && rim[0] > waist && profile[0][1] < -10);
  const mesh = turned(profile, (_, shade) => [shade, shade, shade]);
  check('and is a mesh', mesh.position.every(Number.isFinite) && mesh.normal.every(Number.isFinite) && mesh.position.length === mesh.colour.length
    && Math.max(...mesh.index) < mesh.position.length / 3 && mesh.position.length / 3 < 1000, `${mesh.position.length / 3} corners`);
}
const around = (lat, lon, km) => nearest(rows, lat, lon, { most: 99, all: true, reachKm: km });
// Stations that run, each with its towers within two kilometres.
for (const [name, lat, lon] of [
  ['Doel', 51.325, 4.26], ['Tihange', 50.534, 5.272], ['Bugey', 45.8, 5.27], ['Cattenom', 49.415, 6.218], ['Drax', 53.735, -0.996],
  ['Bełchatów', 51.266, 19.33], ['Temelín', 49.18, 14.376], ['Vilvoorde', 50.942, 4.427],
]) check(`${name} steams`, around(lat, lon, 2).length > 0, `${around(lat, lon, 2).length}`);
// Stations whose towers stand (or stood) and that have closed: retagged in
// OpenStreetMap, and so not in the file.
for (const [name, lat, lon] of [
  ['Ratcliffe-on-Soar', 52.865, -1.255], ['West Burton', 53.36, -0.81], ['Isar', 48.605, 12.293], ['Grohnde', 52.035, 9.41], ['Gundremmingen', 48.515, 10.4],
]) check(`${name} does not`, around(lat, lon, 2).length === 0, `${around(lat, lon, 2).length}`);
{
  // From Brussels airport: Vilvoorde is six kilometres off.
  const all = nearest(rows, 50.9, 4.48, { most: 4, all: true });
  check('from Brussels: four, nearest first, the first at about six kilometres', all.length === 4 && all.every((p, i) => !i || p.km >= all[i - 1].km) && near(all[0].km, 6, 1.5),
    all.map((p) => p.km.toFixed(0)).join(', '));
  check('one in the middle of reach is whole, one at the edge is nothing',
    all[0].weight === 1 && nearest([[50.9 + (REACH_KM - 0.05) / 111.32, 4.48, 30, 100, 0]], 50.9, 4.48, { all: true })[0].weight < 0.01
    && nearest([[50.9 + (REACH_KM + 0.05) / 111.32, 4.48, 30, 100, 0]], 50.9, 4.48, { all: true }).length === 0);
  const days = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => nearest(rows, 50.9, 4.48, { most: 99, day: 20800 + d }).length);
  const every = nearest(rows, 50.9, 4.48, { most: 99, all: true }).length;
  check('on a given day some of them are off', days.every((n) => n <= every) && days.some((n) => n < every) && days.some((n) => n > 0), `${days.join(' ')} of ${every}`);
  check('across the date line', nearest([[-17, -179.9, 30, 100, 1]], -17, 179.9, { all: true }).length === 1);
  // The quickest of a hundred: what else the machine is doing only adds to it.
  const quickest = (n, work) => Math.min(...Array.from({ length: n }, (_, i) => { const t = performance.now(); work(i); return performance.now() - t; }));
  const each = quickest(100, (i) => nearest(rows, 50.9 + i * 0.01, 4.48, { day: 20800 }));
  check('finding them is no work', each < 2, `${each.toFixed(3)} ms`);
  const shaped = quickest(20, (i) => plumeShape(big, { tempC: 2 + i * 0.1, dewC: 0, windMs: 4 }));
  check('nor is shaping one', shaped < 20, `${shaped.toFixed(2)} ms`);
}

if (fails.length) { console.error(`\n${fails.length} mislukt: ${fails.join('; ')}`); process.exit(1); }
console.log('\nDe pluimen staan boven de koeltorens.');
