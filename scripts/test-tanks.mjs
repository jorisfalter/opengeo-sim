#!/usr/bin/env node
// Water towers, storage tanks and silos: read right, sized right, closed meshes.
//
//   npm run test:tanks                    # no network: a tile made here
//   npm run test:tanks -- --live [icao…]  # real tiles round real fields
//
// The live half prints what stands round each field, which is what
// docs/tanks.md quotes.
import { readFileSync } from 'node:fs';
import { plan } from '../src/fly/buildingtiles.js';
import { createPylonLoader } from '../src/fly/pylontiles.js';
import { KIND, TOWER_M, paintOf, profileOf, readTanks, siloHeight, tankHeight, tankMesh } from '../src/fly/tanktiles.js';
import { tileBounds } from '../src/fly/vectortile.js';

let failed = 0;
const check = (what, good, got = '') => {
  if (!good) failed += 1;
  console.log(`${good ? '  ok ' : '  NO '} ${what}${got === '' ? '' : `  (${got})`}`);
};

// ---- a tile, written the way a tile is written

const varint = (n) => { const out = []; while (n > 127) { out.push((n % 128) | 128); n = Math.floor(n / 128); } return [...out, n]; };
const field = (no, wire, body) => [...varint(no * 8 + wire), ...body];
const bytes = (no, body) => field(no, 2, [...varint(body.length), ...body]);
const text = (no, s) => bytes(no, [...new TextEncoder().encode(s)]);
const zig = (n) => varint(n < 0 ? -2 * n - 1 : 2 * n);
function tileOf(features) {
  const keys = []; const values = [];
  const indexOf = (list, v) => { const i = list.indexOf(v); return i < 0 ? list.push(v) - 1 : i; };
  const rows = features.map(({ type, points, props }) => {
    const tags = Object.entries(props).flatMap(([k, v]) => [...varint(indexOf(keys, k)), ...varint(indexOf(values, v))]);
    let [x, y] = [0, 0];
    const steps = points.map(([a, b]) => { const s = [...zig(a - x), ...zig(b - y)]; [x, y] = [a, b]; return s; });
    const shape = [...varint(9), ...steps[0], ...(type === 1 ? [] : [...varint(((steps.length - 1) << 3) | 2), ...steps.slice(1).flat(), 15])];
    return bytes(2, [...bytes(2, tags), ...field(3, 0, varint(type)), ...bytes(4, shape)]);
  });
  const layer = [...text(1, 'infrastructure'), ...rows.flat(), ...keys.flatMap((k) => text(3, k)),
    ...values.flatMap((v) => bytes(4, typeof v === 'number' ? field(4, 0, varint(v)) : text(1, v))), ...field(5, 0, varint(4096)), ...field(15, 0, [2])];
  return new Uint8Array(bytes(3, layer));
}
const Z = 13; const X = 4230; const Y = 2900;
const [south, , north] = tileBounds(Z, X, Y);
const UNIT = (40075016.686 * Math.cos((((south + north) / 2) * Math.PI) / 180)) / 2 ** Z / 4096; // metres in a tile unit
const tagged = (kind, tags = {}, more = {}) => ({ class: kind, source_tags: JSON.stringify({ man_made: kind, ...tags }), ...more });
const point = (x, y, props) => ({ type: 1, points: [[x, y]], props });
// Clockwise on the screen, which is how a tile writes an outer ring.
const round = (x, y, metres, props, sides = 16) => ({
  type: 3, props,
  points: Array.from({ length: sides }, (_, k) => [
    Math.round(x + (metres / UNIT) * Math.cos((k / sides) * 2 * Math.PI)), Math.round(y + (metres / UNIT) * Math.sin((k / sides) * 2 * Math.PI)),
  ]),
});
const box = (x, y, w, h, props) => ({ type: 3, props, points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] });

const tile = tileOf([
  round(1000, 1000, 20, tagged('storage_tank', { content: 'oil' })),
  round(1200, 1000, 20, tagged('storage_tank', { building: 'yes' })),
  round(1400, 1000, 15, tagged('storage_tank', { content: 'sewage' })),
  round(1600, 1000, 12, tagged('storage_tank', {}, { height: 9 })),
  box(1800, 1000, 120, 8, tagged('storage_tank')),
  round(2000, 1000, 20, tagged('storage_tank', { location: 'underground' })),
  round(4090, 1000, 20, tagged('storage_tank')), // its middle is in this tile
  round(4110, 1200, 20, tagged('storage_tank')), // and this one's is the neighbour's
  round(1000, 2000, 4, tagged('silo')),
  point(1200, 2000, tagged('silo', { height: '18' })),
  point(1400, 2000, tagged('storage_tank', { content: 'water' })),
  point(2000, 3000, tagged('water_tower')),
  point(2200, 3000, tagged('water_tower', { height: '41,5' })),
  point(2400, 3000, tagged('water_tower', { height: '3.3' })),
  point(2600, 3000, tagged('water_tower', { building: 'yes' })),
  point(3400, 3000, tagged('water_tower', { height: '100 ft' })),
  round(2800, 3000, 6, tagged('water_tower')),
  point(-20, 3000, tagged('water_tower')),
  point(2003, 3004, tagged('water_tower')), // the same one again, 6 m off
  point(1002, 1001, tagged('storage_tank')), // and a point in a tank that has an outline
  point(3000, 3000, { class: 'bench' }),
]);
const all = readTanks(tile, Z, X, Y);
const of = (kind) => all.filter((t) => t.kind === kind);
const near = (list, r) => list.find((t) => Math.abs(t.r - r) < 0.6);

console.log('Reading a tile');
check('six tanks, two silos, four water towers', of(KIND.tank).length === 6 && of(KIND.silo).length === 2 && of(KIND.tower).length === 4,
  [KIND.tank, KIND.silo, KIND.tower].map((k) => of(k).length).join('/'));
const oil = of(KIND.tank).filter((t) => Math.abs(t.r - 20) < 0.6);
const [, west, , east] = tileBounds(Z, X, Y);
const across = (t) => (t.lon - west) / (east - west);
check('a tank is as wide as it was drawn', oil.length > 0 && oil.every((t) => Math.abs(t.r - 20) < 0.6), of(KIND.tank).map((t) => t.r.toFixed(1)).join(' '));
check('one that is a building is the building stream\'s, one under the ground nobody\'s',
  !of(KIND.tank).some((t) => t.r > 5 && (Math.abs(across(t) - 1200 / 4096) < 0.01 || Math.abs(across(t) - 2000 / 4096) < 0.01)));
check('one over the tile\'s edge stands in the tile its middle is in, and only there',
  oil.length === 2 && oil.filter((t) => across(t) > 0.99 && across(t) < 1).length === 1, oil.map((t) => across(t).toFixed(3)).join(' '));
check('an oil tank of 40 m is 19 m high at most', oil.every((t) => t.h === tankHeight(20) && t.h <= 19 && t.h >= 12), oil[0]?.h);
const sewage = near(of(KIND.tank), 15);
check('sewage is a low wall and has no roof', sewage?.open === true && sewage.h <= 4, sewage?.h);
check('a measured height is the height', near(of(KIND.tank), 12)?.h === 9);
check('a long thin outline is not a round tank', !all.some((t) => t.r > 25));
check('a point is a small tank', of(KIND.tank).some((t) => t.r === 3.5 && t.h === 4));
check('a silo is tall for its width', near(of(KIND.silo), 4)?.h === siloHeight(near(of(KIND.silo), 4).r) && near(of(KIND.silo), 4).h > 20, near(of(KIND.silo), 4)?.h);
check('and 18 m where a mapper said so', of(KIND.silo).some((t) => t.h === 18));
const towers = of(KIND.tower);
check('one of 100 ft is 30.5 m', towers.some((t) => Math.abs(t.h - 30.48) < 1e-6));
check('a water tower nobody measured is 17 to 30 m', towers.filter((t) => t.h >= TOWER_M[0] && t.h <= TOWER_M[1]).length === 2, towers.map((t) => t.h.toFixed(1)).join(' '));
check('a measured one is as tall as measured, comma and all', towers.some((t) => t.h === 41.5));
check('a "water tower" of 3.3 m is a tank on the ground', of(KIND.tank).some((t) => t.h === 3.3 && t.r === 4));
check('one mapped twice stands once', towers.length === 4 && of(KIND.tank).filter((t) => t.r === 3.5).length === 1);
check('the largest first, for the cap', all[0].r > 19 && all[all.length - 1].h * Math.max(4, all[all.length - 1].r) <= all[0].h * all[0].r);
check('the same on the next visit', JSON.stringify(readTanks(tile, Z, X, Y)) === JSON.stringify(all));
check('an empty tile has none', readTanks(tileOf([point(5, 5, { class: 'bench' })]), Z, X, Y).length === 0);

console.log('Shapes');
const examples = [
  ['an oil tank', { kind: KIND.tank, r: 20, h: 16, seed: 0.3 }],
  ['a sewage basin', { kind: KIND.tank, r: 15, h: 3, seed: 0.3, open: true }],
  ['a farm tank', { kind: KIND.tank, r: 3.5, h: 4, seed: 0.9 }],
  ['a silo', { kind: KIND.silo, r: 4, h: 24, seed: 0.6 }],
  ['a ball on a stalk, 20 m', { kind: KIND.tower, r: 0, h: 20, seed: 0.2 }],
  ['a ball on a stalk, 50 m', { kind: KIND.tower, r: 0, h: 50, seed: 0.2 }],
  ['a drum on a shaft, 17 m', { kind: KIND.tower, r: 0, h: 17, seed: 0.7 }],
  ['a drum on a shaft, 45 m', { kind: KIND.tower, r: 0, h: 45, seed: 0.7 }],
];
for (const [name, thing] of examples) {
  const mesh = tankMesh(thing);
  const n = mesh.position.length / 3;
  const zs = mesh.position.filter((_, i) => i % 3 === 2);
  const wide = Math.max(...mesh.position.map((v, i) => (i % 3 === 2 ? 0 : Math.abs(v))));
  const profile = profileOf(thing);
  const top = Math.max(...zs);
  const tall = thing.kind === KIND.tank && !thing.open ? top <= thing.h + 2.5 && top >= thing.h : Math.abs(top - thing.h) < 1e-9;
  check(`${name}: ${thing.h} m high, ${(wide * 2).toFixed(1)} m wide, ${n} corners`, tall && Math.min(...zs) < -2 && n <= 400, top.toFixed(1));
  const unit = mesh.normal.every((_, i) => i % 3 || Math.abs(Math.hypot(mesh.normal[i], mesh.normal[i + 1], mesh.normal[i + 2]) - 1) < 1e-6);
  check('  every corner has a face to light, a colour and a place in a triangle',
    unit && mesh.colour.length === mesh.position.length && mesh.colour.every((c) => c > 0.2 && c <= 1) && mesh.index.every((i) => i < n) && mesh.index.length % 3 === 0);
  // Outward: away from the axis, or upward where it is flat. A basin's inner wall faces in.
  let inward = 0;
  for (let i = 0; i < n; i += 1) {
    const [x, y] = [mesh.position[i * 3], mesh.position[i * 3 + 1]];
    if (mesh.normal[i * 3] * x + mesh.normal[i * 3 + 1] * y < -1e-6) inward += 1;
  }
  check('  and its foot stays in the ground on a slope of one in four', Math.min(...zs) <= -2 - 0.25 * profile[0][0]);
  check('  and faces outward', thing.open ? inward > 0 && inward < n / 3 : inward === 0, inward);
  check('  it ends on its own axis: closed on top', profile[profile.length - 1][0] === 0 && profile.every(([r]) => r >= 0));
  if (thing.kind === KIND.tower) {
    const stem = Math.min(...profile.filter(([r, z]) => r > 0 && z < thing.h * 0.62).map(([r]) => r));
    const bowl = Math.max(...profile.filter(([, z]) => z > thing.h * 0.5).map(([r]) => r));
    check('  a bowl at least twice as wide as what carries it, in the upper half', bowl >= 2 * stem && bowl >= 3.8 && bowl <= 10, `${stem.toFixed(1)} and ${bowl.toFixed(1)} m`);
  }
}
check('two shapes of water tower', profileOf({ kind: KIND.tower, r: 0, h: 30, seed: 0.2 }).length !== profileOf({ kind: KIND.tower, r: 0, h: 30, seed: 0.7 }).length);
check('and the same paint every time', paintOf({ kind: KIND.tower, seed: 0.4 }) === paintOf({ kind: KIND.tower, seed: 0.4 }));

console.log('The tile the pylons read');
let asked = 0;
const archive = { header: async () => ({}), tile: async () => { asked += 1; return tile; } };
const loader = createPylonLoader({ archives: ['x'], open: () => archive });
const [pylons, tanks, parks] = [await loader.load({ x: X, y: Y }), await loader.load({ x: X, y: Y, tanks: true }), await loader.load({ x: X, y: Y, parks: true })];
check('is read once for the pylons, the car parks and these', asked === 1 && tanks.length === all.length && Array.isArray(parks) && pylons.towers.length === 0, asked);
check('where there is no tile there are none', (await createPylonLoader({ archives: ['x'], open: () => ({ header: async () => ({}), tile: async () => null }) })
  .load({ x: X, y: Y, tanks: true })).length === 0);

if (process.argv.includes('--live')) {
  const wanted = process.argv.slice(process.argv.indexOf('--live') + 1);
  const index = JSON.parse(readFileSync(new URL('../public/airports/index.json', import.meta.url))).airports;
  const idents = wanted.length ? wanted : ['FTTJ', 'HLLM', 'VA1P', 'USTR', 'SACO', 'KCTZ', 'KBOS', 'LFPK', 'ESKK', 'LPPD', 'YSWL', 'NWWL'];
  const live = createPylonLoader({ keep: 9999 });
  const M = 111320;
  console.log('\nfield\twater towers\ttanks\tsilos\ttallest\twidest\tcorners');
  for (const ident of idents) {
    const [, , lat, lon] = index.find((f) => f[0] === ident);
    const cells = plan(lat, lon, { near: 4500, far: 4500, maxCells: 20 });
    const found = (await Promise.all(cells.map((c) => live.load({ ...c, tanks: true })))).flat()
      .filter((t) => Math.hypot((t.lat - lat) * M, (t.lon - lon) * M * Math.cos((lat * Math.PI) / 180)) <= 4500);
    const count = (kind) => found.filter((t) => t.kind === kind).length;
    console.log([ident, count(KIND.tower), count(KIND.tank), count(KIND.silo),
      found.length ? `${Math.max(...found.map((t) => t.h)).toFixed(0)} m` : '-', found.some((t) => t.r) ? `${(2 * Math.max(...found.map((t) => t.r))).toFixed(0)} m` : '-',
      found.reduce((sum, t) => sum + tankMesh(t).position.length / 3, 0)].join('\t'));
  }
}
console.log(failed ? `\n${failed} fout` : '\nAlles goed');
process.exit(failed ? 1 : 0);
