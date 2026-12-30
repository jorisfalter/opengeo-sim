// Electrical substations: what a map tile says of them, what is laid out
// inside the fence, and the mesh that makes.
//
//   npm run test:substations                       # no network
//   npm run test:substations -- --live [icao…]     # real tiles round real fields
//
// The live half prints what stands round each field, which is what
// docs/substations.md quotes.
import { readFileSync } from 'node:fs';
import { plan } from '../src/fly/buildingtiles.js';
import { createPylonLoader } from '../src/fly/pylontiles.js';
import { MOST_BOXES, gearOf, layYard, readSubstations, voltsIn, yardMesh } from '../src/fly/substationtiles.js';
import { tileBounds } from '../src/fly/vectortile.js';

let failed = 0;
const check = (what, good, got = '') => {
  if (!good) failed += 1;
  console.log(`${good ? '  ok ' : '  NO '} ${what}${got === '' ? '' : `  (${got})`}`);
};

// ---- a tile, written the way a tile is written (as scripts/test-tanks.mjs)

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
    ...values.flatMap((v) => bytes(4, text(1, v))), ...field(5, 0, varint(4096)), ...field(15, 0, [2])];
  return new Uint8Array(bytes(3, layer));
}
const Z = 13; const X = 4230; const Y = 2900;
const [south, west, north, east] = tileBounds(Z, X, Y);
const UNIT = (40075016.686 * Math.cos((((south + north) / 2) * Math.PI) / 180)) / 2 ** Z / 4096; // metres in a tile unit
const station = (tags = {}) => ({ class: 'substation', source_tags: JSON.stringify({ power: 'substation', ...tags }) });
// Clockwise on the screen, which is how a tile writes an outer ring; sizes in metres.
const box = (x, y, w, h, props) => {
  const [du, dv] = [Math.round(w / UNIT), Math.round(h / UNIT)];
  return { type: 3, props, points: [[x, y], [x + du, y], [x + du, y + dv], [x, y + dv]] };
};

const tile = tileOf([
  box(1000, 1000, 70, 60, station({ voltage: '110000;15000' })),
  box(1400, 1000, 70, 60, station({ voltage: '110000', building: 'yes' })),
  box(1800, 1000, 70, 60, station({ location: 'indoor' })),
  box(2200, 1000, 5, 5, station()), // a kiosk
  box(2600, 1000, 12, 9, station({ voltage: '20000' })), // a transformer behind a fence
  box(4050, 2000, 120, 80, station({ voltage: '220000' })), // over the east edge
  box(1000, 3000, 300, 200, station({ voltage: '400000' })),
  box(3000, 3000, 40, 30, station()),
  { type: 3, props: { class: 'parking' }, points: [[10, 10], [200, 10], [200, 200], [10, 200]] },
]);
const all = readSubstations(tile, Z, X, Y);
const across = (s) => (s.lon - west) / (east - west);
const at = (u) => all.find((s) => Math.abs(across(s) - u / 4096) < 0.004);

console.log('Reading a tile');
check('five substations: not the one in a building, the indoor one or the kiosk', all.length === 5, all.length);
check('the largest first, for the cap', all.every((s, i) => !i || s.area <= all[i - 1].area) && all[0].area > 55000, all.map((s) => Math.round(s.area)).join(' '));
const town = at(1000 + 35 / UNIT);
check('as large as it was drawn', Math.abs(town?.area - 4200) < 150, town?.area.toFixed(0));
check('the highest voltage of a list is the voltage', town?.volts === 110000 && voltsIn('69000;12470') === 69000 && voltsIn(undefined) === 0 && voltsIn('medium') === 0);
const cutOff = all.find((s) => across(s) > 0.98);
const lons = cutOff ? cutOff.ring.filter((_, i) => i % 2 === 0) : [];
check('one over the tile\'s edge is cut at the edge: this tile has its own part', cutOff && Math.max(...lons) <= east + 1e-9 && cutOff.area < 9600 * 0.5 && cutOff.area > 500,
  cutOff?.area.toFixed(0));
check('the fence comes along, in degrees, inside the tile', all.every((s) => s.ring.length >= 8 && s.ring.every((v, i) => (i % 2 ? v >= south - 1e-9 && v <= north + 1e-9 : v >= west - 1e-9 && v <= east + 1e-9))));
check('the same on the next visit', JSON.stringify(readSubstations(tile, Z, X, Y)) === JSON.stringify(all));
check('an empty tile has none', readSubstations(tileOf([{ type: 1, points: [[5, 5]], props: { class: 'bench' } }]), Z, X, Y).length === 0);

console.log('What stands in a yard');
const rect = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
const inside = (ring, [x, y]) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [[xi, yi], [xj, yj]] = [ring[i], ring[j]];
    if ((yi > y) !== (yj > y) && x < xi + ((xj - xi) * (y - yi)) / (yj - yi)) hit = !hit;
  }
  return hit;
};
const transformers = (yard) => yard.blocks.filter((b) => b[5] === 1);
const rowsOf = (yard) => yard.legs.length - yard.beams.length; // a row of n legs has n - 1 beams
const yard110 = layYard(rect(70, 60), 110000, 0.3);
check('110 kV on 70 by 60 m: two rows of 13 m gantries, switchgear between them, transformers at one end',
  rowsOf(yard110) === 2 && yard110.legs.length >= 8 && yard110.tall === 13 && transformers(yard110).length >= 1 && yard110.blocks.some((b) => b[5] === 0),
  `${yard110.legs.length} legs in ${rowsOf(yard110)} rows, ${transformers(yard110).length} transformers, ${yard110.blocks.filter((b) => b[5] === 0).length} bays of switchgear`);
check('all of it inside the fence', yard110.feet.every((f) => inside(rect(70, 60), f)));
check('a leg at least 4 m from it', yard110.legs.every(([f]) => Math.abs(yard110.feet[f][0]) <= 31 + 1e-9 && Math.abs(yard110.feet[f][1]) <= 26 + 1e-9));
const sideOf = (yard, list) => list.map(([f]) => yard.feet[f][0]);
check('the transformers at one end and the gantries at the other', Math.min(...sideOf(yard110, transformers(yard110))) > Math.max(...sideOf(yard110, yard110.legs)),
  `${Math.max(...sideOf(yard110, yard110.legs)).toFixed(0)} and ${Math.min(...sideOf(yard110, transformers(yard110))).toFixed(0)} m`);
const other = layYard(rect(70, 60), 110000, 0.8);
check('which end goes by the place, the same every visit', Math.max(...sideOf(other, transformers(other))) < Math.min(...sideOf(other, other.legs))
  && JSON.stringify(layYard(rect(70, 60), 110000, 0.3)) === JSON.stringify(yard110));
const yard400 = layYard(rect(300, 200), 400000, 0.3);
const yard20 = layYard(rect(40, 30), 20000, 0.3);
check('400 kV stands taller and wider apart than 20 kV', yard400.tall === 24 && yard20.tall === 7.5 && gearOf(400000, 0).bay > 3 * gearOf(20000, 0).bay,
  `${yard400.tall} and ${yard20.tall} m`);
check('a yard nobody gave a voltage is judged by its size', gearOf(0, 20000).tall === gearOf(220000, 0).tall && gearOf(0, 3000).tall === gearOf(110000, 0).tall
  && gearOf(0, 300).tall < gearOf(0, 900).tall);
const small = layYard(rect(12, 9), 20000, 0.3);
check('a transformer behind a fence is a transformer and nothing else', small.legs.length === 0 && transformers(small).length === 1 && small.blocks.length <= 2, small.blocks.length);
const strip = layYard(rect(90, 14), 220000, 0.3);
check('a yard too narrow for its voltage gets the steel that fits', strip.legs.length >= 2 && strip.tall < 19, `${strip.legs.length} legs of ${strip.tall} m`);
// An L: 100 by 100 m with the north-east quarter cut out.
const ell = [[-50, -50], [50, -50], [50, 0], [0, 0], [0, 50], [-50, 50]];
const yardL = layYard(ell, 110000, 0.3);
check('in a yard with a corner cut out nothing stands in the corner', yardL.legs.length >= 6 && yardL.feet.every((f) => inside(ell, f)), yardL.legs.length);
const turned = rect(70, 60).map(([x, y]) => [x * Math.cos(0.5) - y * Math.sin(0.5), x * Math.sin(0.5) + y * Math.cos(0.5)]);
const yardT = layYard(turned, 110000, 0.3);
check('the rows run along the fence, whichever way it lies', yardT.legs.length === yard110.legs.length && yardT.feet.every((f) => inside(turned, f)), yardT.legs.length);
const huge = layYard(rect(480, 480), 110000, 0.3);
const boxes = (yard) => yard.legs.length + yard.beams.length + yard.blocks.length;
check(`never more than ${MOST_BOXES} pieces, also on 23 hectares`, boxes(huge) <= MOST_BOXES && boxes(huge) > MOST_BOXES / 2, boxes(huge));
for (const [w, h, volts] of [[480, 480, 110000], [260, 200, 110000], [450, 300, 0], [500, 60, 20000]]) {
  const yard = layYard(rect(w, h), volts, 0.3);
  const along = yard.legs.map(([f]) => yard.feet[f][0]).sort((a, b) => a - b);
  const bare = Math.max(...along.slice(1).map((v, i) => v - along[i]), Math.min(...sideOf(yard, transformers(yard))) - along.at(-1));
  check(`${w} by ${h} m is filled from end to end, not up to the limit and bare beyond it`, boxes(yard) <= MOST_BOXES && along[0] < -w / 2 + 10 && bare < w * 0.25,
    `${boxes(yard)} pieces, at most ${bare.toFixed(0)} m between rows`);
}

console.log('The mesh');
for (const [name, yard] of [['110 kV', yard110], ['400 kV', yard400], ['a transformer', small], ['the L', yardL]]) {
  const mesh = yardMesh(yard);
  const n = mesh.position.length / 3;
  const zs = mesh.position.filter((_, i) => i % 3 === 2);
  const unit = mesh.normal.every((_, i) => i % 3 || Math.abs(Math.hypot(mesh.normal[i], mesh.normal[i + 1], mesh.normal[i + 2]) - 1) < 1e-6);
  const top = yard.legs.length ? yard.tall : Math.max(...yard.blocks.map((b) => b[3])) * 1.22;
  check(`${name}: ${n} corners, ${Math.max(...zs).toFixed(1)} m high`, Math.abs(Math.max(...zs) - top) < 1e-6 && Math.min(...zs) <= -2 && n <= MOST_BOXES * 24);
  check('  every corner has a face to light, a colour and a place in a triangle',
    unit && mesh.colour.length === mesh.position.length && mesh.colour.every((c) => c > 0.2 && c <= 1) && mesh.index.every((i) => i < n) && mesh.index.length % 3 === 0);
  // Outward: every face looks away from the middle of its own box (five faces of four corners).
  let inward = 0;
  for (let b = 0; b < n; b += 20) {
    const mid = [0, 1, 2].map((k) => { let sum = 0; for (let i = b; i < b + 20; i += 1) sum += mesh.position[i * 3 + k]; return sum / 20; });
    for (let i = b; i < b + 20; i += 4) {
      const centre = [0, 1, 2].map((k) => (mesh.position[i * 3 + k] + mesh.position[(i + 2) * 3 + k]) / 2);
      if ([0, 1, 2].reduce((dot, k) => dot + mesh.normal[i * 3 + k] * (centre[k] - mid[k]), 0) <= 0) inward += 1;
    }
  }
  check('  and every face looks outward', inward === 0, inward);
}
// On a slope: the ground under each foot, one metre higher every ten metres east.
const slope = yard110.feet.map(([x]) => x / 10);
const sloped = yardMesh(yard110, slope);
const flat = yardMesh(yard110);
check('on a slope every leg stands on its own ground, and the beam goes from the top of one to the top of the next',
  // (a corner is at most half a transformer from its foot: 3.5 m, a third of a metre of slope)
  sloped.position.every((v, i) => i % 3 !== 2 || Math.abs(v - flat.position[i] - sloped.position[i - 2] / 10) < 0.4)
  && Math.max(...sloped.position.filter((_, i) => i % 3 === 2)) > 13 + 1.5);

console.log('The tile the pylons read');
let asked = 0;
const archive = { header: async () => ({}), tile: async () => { asked += 1; return tile; } };
const loader = createPylonLoader({ archives: ['x'], open: () => archive });
const [pylons, found, tanks] = [await loader.load({ x: X, y: Y }), await loader.load({ x: X, y: Y, substations: true }), await loader.load({ x: X, y: Y, tanks: true })];
check('is read once for the pylons, the tanks and these', asked === 1 && found.length === all.length && tanks.length === 0 && pylons.towers.length === 0, asked);
check('where there is no tile there are none', (await createPylonLoader({ archives: ['x'], open: () => ({ header: async () => ({}), tile: async () => null }) })
  .load({ x: X, y: Y, substations: true })).length === 0);

// ---- real tiles

if (process.argv.includes('--live')) {
  const wanted = process.argv.slice(process.argv.indexOf('--live') + 1);
  const index = JSON.parse(readFileSync(new URL('../public/airports/index.json', import.meta.url))).airports;
  const idents = wanted.length ? wanted : ['KDAY', 'KT65', 'VTSR', 'VIST', 'UNLL', 'FZAB', 'HSGN', 'SEBZ', 'SARE', 'SBBE', 'EDAD', 'EPKW'];
  const live = createPylonLoader({ keep: 9999 });
  const M = 111320;
  console.log('\nfield\tsubstations\tgantry legs\ttransformers\tlargest\ttallest\tcorners');
  for (const ident of idents) {
    const [, , lat, lon] = index.find((f) => f[0] === ident);
    const cells = plan(lat, lon, { near: 4500, far: 4500, maxCells: 20 });
    const near = (await Promise.all(cells.map((c) => live.load({ ...c, substations: true })))).flat()
      .filter((s) => Math.hypot((s.lat - lat) * M, (s.lon - lon) * M * Math.cos((lat * Math.PI) / 180)) <= 4500);
    console.log([ident, near.length, near.reduce((sum, s) => sum + s.yard.legs.length, 0), near.reduce((sum, s) => sum + transformers(s.yard).length, 0),
      near.length ? `${Math.round(Math.max(...near.map((s) => s.area)))} m²` : '-', near.length ? `${Math.max(...near.map((s) => s.yard.tall))} m` : '-',
      near.reduce((sum, s) => sum + yardMesh(s.yard).position.length / 3, 0)].join('\t'));
  }
}
console.log(failed ? `\n${failed} fout` : '\nAlles goed');
process.exit(failed ? 1 : 0);
