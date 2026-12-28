#!/usr/bin/env node
// Pylons, wires, wind turbines and masts: read right, hung right, light enough.
//
//   npm run test:pylons                    # no network: a tile made here
//   npm run test:pylons -- --live [icao…]  # real tiles round real fields
//
// The live half prints what stands round each field and how much of the line
// is hung between its pylons, which is what docs/pylons.md quotes.
import { readFileSync } from 'node:fs';
import { plan } from '../src/fly/buildingtiles.js';
import { KIND, hooks, mast, pairsOf, pylon, sagOf, shapeOf, turbine } from '../src/fly/pylonmesh.js';
import { createPylonLoader, joined, pylonHeight, readPylons, turbineSize } from '../src/fly/pylontiles.js';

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
    const shape = [...varint(9), ...steps[0], ...(type === 2 ? [...varint(((steps.length - 1) << 3) | 2), ...steps.slice(1).flat()] : [])];
    return bytes(2, [...bytes(2, tags), ...field(3, 0, varint(type)), ...bytes(4, shape)]);
  });
  const layer = [...text(1, 'infrastructure'), ...rows.flat(), ...keys.flatMap((k) => text(3, k)),
    ...values.flatMap((v) => bytes(4, typeof v === 'number' ? field(4, 0, varint(v)) : text(1, v))), ...field(5, 0, varint(4096)), ...field(15, 0, [2])];
  return new Uint8Array(bytes(3, layer));
}
const point = (x, y, props) => ({ type: 1, points: [[x, y]], props });
const line = (id, points, tags = {}) => ({ type: 2, points, props: { id, class: 'power_line', source_tags: JSON.stringify({ power: 'line', ...tags }) } });
const tower = (x, y) => point(x, y, { class: 'power_tower' });

const Z = 13; const X = 4230; const Y = 2900;
const here = tileOf([
  tower(3000, 1000), tower(3400, 1000), tower(3800, 1001), tower(500, 3000),
  tower(4100, 1000), // in the margin: the neighbour's
  line('a', [[2900, 1000], [4176, 1000]], { voltage: '110000;220000', cables: '6' }),
  line('b', [[0, 3500], [800, 3500]], { location: 'underground' }),
  point(100, 100, { class: 'generator', source_tags: JSON.stringify({ 'generator:source': 'wind', 'rotor:diameter': '112', 'height:hub': '94' }) }),
  point(200, 100, { class: 'generator', source_tags: JSON.stringify({ 'generator:source': 'solar' }) }),
  point(1000, 2000, { class: 'communication_tower', height: 45 }),
  point(1010, 2000, { class: 'mobile_phone_tower' }),
  point(1500, 2000, { class: 'communication_tower', source_tags: JSON.stringify({ location: 'rooftop' }) }),
  point(1600, 2000, { class: 'bench' }),
]);
const joint = readPylons(tileOf([tower(1000, 1000), tower(1400, 1000), tower(1800, 1000),
  line('c', [[1000, 1000], [1400, 1000]], { cables: '3' }), line('d', [[1400, 1000], [1800, 1000]], { cables: '3' }),
  line('e', [[900, 1002], [1900, 1002]], { cables: '3' })]), Z, X, Y);
const next = tileOf([tower(100, 1000), tower(500, 1000), line('a', [[-80, 1000], [900, 1000]], { voltage: '220000', cables: '6' })]);
const a = readPylons(here, Z, X, Y);
const b = readPylons(next, Z, X + 1, Y);

console.log('Reading a tile');
check('four pylons, and not the one in the margin', a.towers.length === 4, a.towers.length);
check('two spans on three pylons in a row', a.spans.length === 2, JSON.stringify(a.spans));
check('the higher of two voltages sets the height', a.towers[0].height === pylonHeight(220000), a.towers[0].height);
check('the line runs east there', Math.abs(a.towers[1].dir[0] - 1) < 0.01);
check('a pylon with no line stands without wires', a.towers[3].strung === false);
check('one turbine, and no solar panel', a.turbines.length === 1 && a.turbines[0].hub === 94 && a.turbines[0].rotor === 112);
check('two operators are one mast, a rooftop aerial is none', a.masts.length === 1 && a.masts[0].height === 45, JSON.stringify(a.masts));
check('two ways end to end are one circuit, two side by side are two', joint.towers[1].cables === 6 && joint.spans.length === 2, joint.towers[1].cables);
const over = joined(a, b, null);
check('one wire over the tile edge', over.length === 1 && over[0][0] === a.towers[2] && over[0][1] === b.towers[0], over.length);
check('and the neighbour does not hang it again', joined(b, null, null).length === 0);

const loads = [];
const archive = {
  header: async () => ({}),
  tile: async (z, x) => { loads.push(x); if (x === X + 1 && loads.length < 3) throw new Error('HTTP 522'); return x === X ? here : x === X + 1 ? next : null; },
};
const loader = createPylonLoader({ archives: ['x'], open: () => archive });
const without = await loader.load({ x: X, y: Y });
check('a neighbour that does not answer costs one wire, not the pylons', without.towers.length === 4 && without.across.length === 0);
const whole = await loader.load({ x: X, y: Y });
check('and is asked again the next time', whole.across.length === 1 && loads.filter((x) => x === X).length === 1);
const dead = await createPylonLoader({ archives: ['x'], open: () => ({ header: async () => { throw new Error('HTTP 410'); } }) }).load({ x: X, y: Y }).catch((e) => e);
check('no archive at all is fatal, so the stream stops asking', dead.fatal === true);

console.log('Shapes');
for (const [volts, cables] of [[380000, 6], [110000, 3], [0, 0]]) {
  const height = pylonHeight(volts);
  const shape = shapeOf(cables);
  const beams = pylon(height, shape, [0, 1]);
  const tops = beams.flatMap(({ a: p, b: q }) => [p, q]);
  const top = Math.max(...tops.map((p) => p[2]));
  const wide = Math.max(...tops.map((p) => Math.abs(p[0]))) * 2;
  check(`${volts / 1000 || '?'} kV: ${height} m, ${shape}`, top === height && wide > height * 0.28 && wide < height * 0.5, `${wide.toFixed(0)} m wide, ${beams.length} beams`);
  // A wire has to begin where the insulator ends.
  const strings = beams.map((r) => r.b);
  const off = hooks(height, shape).map(([x, z]) => Math.min(...strings.map((p) => Math.hypot(p[0] - x, p[1], p[2] - z))));
  check('  every wire hangs from its insulator', Math.max(...off.slice(0, -1)) < 0.01, Math.max(...off.slice(0, -1)).toFixed(3));
  const sag = sagOf(330, Math.min(...hooks(height, shape).map(([, z]) => z)));
  check('  and stays off the ground at 330 m', hooks(height, shape).every(([, z]) => z - sag >= 6.9), `${sag.toFixed(1)} m of sag`);
}
const turned = hooks(40, 'double');
check('left and right hooks mirror each other', [0, 1, 2].every((i) => turned[i][0] === -turned[i + 3][0] && turned[i][1] === turned[i + 3][1]));
check('three wires can go over to six, earth wire to earth wire', JSON.stringify(pairsOf(4, 7)) === '[[0,0],[0,1],[1,2],[1,3],[2,4],[2,5],[3,6]]', JSON.stringify(pairsOf(4, 7)));
const three = turbineSize({ 'generator:output:electricity': '3 MW' });
check('a 3 MW turbine has a rotor of about 100 m', three.rotor > 90 && three.rotor < 112 && three.hub > three.rotor * 0.6, `${three.rotor.toFixed(0)} m on ${three.hub.toFixed(0)} m`);
check('its blades clear the ground', three.hub - three.rotor / 2 > 15);
const tip = turbine(90, 100).find((r) => r.kind === KIND.blade && r.b[0] === 50);
check('and turn at 10 to 17 a minute', tip.b[2] * 9.55 > 10 && tip.b[2] * 9.55 < 17, (tip.b[2] * 9.55).toFixed(1));
check('a lamp on a 70 m mast, none on a 30 m one', mast(70).some((r) => r.kind === KIND.lamp) && !mast(30).some((r) => r.kind === KIND.lamp));

if (process.argv.includes('--live')) {
  const wanted = process.argv.slice(process.argv.indexOf('--live') + 1);
  const index = JSON.parse(readFileSync(new URL('../public/airports/index.json', import.meta.url))).airports;
  const idents = wanted.length ? wanted : ['EDHI', 'LFQC', 'FARS', 'DNCA', 'UAFM', 'OAUZ', 'KPHG', 'VA57', 'SSBN', 'BR-1675', 'YBAF', 'YREN'];
  const live = createPylonLoader({ keep: 9999 });
  console.log('\nfield\tpylons\tspans\tturbines\tmasts\tkm of line\tshare on a line with pylons');
  await Promise.all(idents.map(async (ident) => {
    const [, , lat, lon] = index.find((f) => f[0] === ident);
    const cells = plan(lat, lon, { near: 6000, far: 6000, maxCells: 30 });
    const got = await Promise.all(cells.map((c) => live.load(c)));
    const raw = (await Promise.all(cells.map((c) => live.raw(c.x, c.y)))).filter(Boolean);
    const sum = (list, of) => list.reduce((total, t) => total + of(t), 0);
    const km = sum(raw, (t) => t.lineM) / 1000;
    console.log([ident, sum(got, (t) => t.towers.length), sum(got, (t) => t.spans.length + t.across.length), sum(got, (t) => t.turbines.length),
      sum(got, (t) => t.masts.length), km.toFixed(0), km ? `${Math.round(100 - sum(raw, (t) => t.bareM) / km / 10)} %` : '-'].join('\t'));
  }));
}
console.log(failed ? `\n${failed} fout` : '\nAlles goed');
process.exit(failed ? 1 : 0);
