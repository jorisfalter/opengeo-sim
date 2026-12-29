#!/usr/bin/env node
// The control towers: where they stand and what shape they have, without a browser.
//
//   npm run test:towers             # a second, no network
//   npm run test:towers -- --live   # and the rule against 80 towers that are mapped
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { fromIndexRow } from '../src/fly/airports.js';
import {
  CAB_M, LAMP_FROM_M, PART, createTowerGround, floorFor, longestOf, seedOf, towerMesh,
} from '../src/fly/controltower.js';
import { clearOf, trustedLines } from '../src/fly/windsock.js';
import { tileAt } from '../src/fly/vectortile.js';

const M = 111320;
const DEG = Math.PI / 180;
let failed = 0;
const check = (what, got, good) => {
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}: ${got}`);
  if (!good) failed += 1;
};

// --- the shape -----------------------------------------------------------------
for (const floor of [10, 25, 90]) {
  const { position, normal, look, index } = towerMesh(floor, 0.3);
  const corners = position.length / 3;
  const parts = Array.from({ length: corners }, (_, i) => look[i * 3]);
  const heights = Array.from({ length: corners }, (_, i) => position[i * 3 + 2]).filter((_, i) => parts[i] !== PART.lamp);
  const wide = Math.max(...Array.from({ length: corners }, (_, i) => Math.hypot(position[i * 3], position[i * 3 + 1])));
  check(`a floor at ${floor} m`, `top ${Math.max(...heights)} m, ${(wide * 2).toFixed(1)} m wide, ${corners} corners`,
    Math.max(...heights) === floor + CAB_M && wide < 9 && corners < 400 && Math.max(...index) < corners
    && [...position, ...normal, ...look].every(Number.isFinite));
  // Every wall and pane looks outward, or the sun shines on its back.
  let inward = 0;
  for (let i = 0; i < corners; i += 1) {
    if (parts[i] === PART.lamp || Math.abs(normal[i * 3 + 2]) > 0.95) continue;
    if (normal[i * 3] * position[i * 3] + normal[i * 3 + 1] * position[i * 3 + 1] <= 0) inward += 1;
  }
  check('  every wall looks outward', inward, inward === 0);
  check('  a red lamp from 45 m only', parts.includes(PART.lamp), parts.includes(PART.lamp) === (floor + CAB_M >= LAMP_FROM_M));
}
check('a longer runway has a tower no lower', [900, 1500, 2500, 3500].map(floorFor).join(' '),
  [900, 1500, 2500, 3500].map(floorFor).every((h, i, all) => i === 0 || h >= all[i - 1]));
check('a field keeps its own shade', seedOf('EHAM'), seedOf('EHAM') === seedOf('EHAM') && seedOf('EHAM') !== seedOf('EBBR'));

// --- the baked file ------------------------------------------------------------
const index = JSON.parse(readFileSync(resolve('public/airports/index.json'), 'utf8')).airports;
const fixes = JSON.parse(readFileSync(resolve('public/airports/runwayfixes.json'), 'utf8')).fields;
const fields = JSON.parse(readFileSync(resolve('public/airports/controltowers.json'), 'utf8')).fields;
const airports = new Map(index.map((row) => [row[0], row]));
const tally = { mapped: 0, rule: 0, towers: 0 };
const wrong = { unknown: 0, onRunway: 0, far: 0, height: 0 };
for (const [ident, listed] of Object.entries(fields)) {
  tally[listed.length ? 'mapped' : 'rule'] += 1;
  if (!airports.has(ident)) { wrong.unknown += 1; continue; }
  const airport = fromIndexRow(airports.get(ident), fixes);
  const lines = trustedLines(airport);
  for (let i = 0; i < listed.length; i += 3) {
    tally.towers += 1;
    const n = (listed[i] / 1e5 - airport.lat) * M;
    const e = (listed[i + 1] / 1e5 - airport.lon) * M * Math.cos(airport.lat * DEG);
    const clear = Math.min(...lines.map((line) => clearOf(line, n, e)));
    if (clear < 29) wrong.onRunway += 1;
    if (clear > 2010) wrong.far += 1;
    if (listed[i + 2] !== 0 && !(listed[i + 2] >= 5 && listed[i + 2] <= 180)) wrong.height += 1;
  }
}
check('fields with a tower', JSON.stringify(tally), tally.mapped > 1500 && tally.rule > 1500);
check('none on a runway, none far from one', JSON.stringify(wrong), Object.values(wrong).every((n) => n === 0));

// --- the rule --------------------------------------------------------------------
const varint = (n) => { const out = []; while (n > 127) { out.push((n % 128) | 128); n = Math.floor(n / 128); } out.push(n); return out; };
const part = (field, bytes) => [...varint(field * 8 + 2), ...varint(bytes.length), ...bytes];
const text = (value) => [...new TextEncoder().encode(value)];
const zig = (n) => (n < 0 ? -n * 2 - 1 : n * 2);
function layer(name, type, points, cls) {
  const geometry = [];
  let [px, py] = [0, 0];
  points.forEach(([gx, gy], i) => {
    if (i === 0) geometry.push(...varint(9)); else if (i === 1) geometry.push(...varint((points.length - 1) * 8 + 2));
    geometry.push(...varint(zig(gx - px)), ...varint(zig(gy - py)));
    [px, py] = [gx, gy];
  });
  if (type === 3) geometry.push(...varint(15));
  const feature = [...part(2, [0, 0]), 24, type, ...part(4, geometry)];
  return part(3, [120, 2, ...part(1, text(name)), ...part(2, feature), ...part(3, text('class')),
    ...part(4, part(1, text(cls))), ...varint(40), ...varint(4096)]);
}
// One runway along the equator, 2,000 m, in the middle of its tile, an apron
// 300 m north of it and a road along the far edge of the apron.
const tile = tileAt(0.02, 0.02, 13);
const side = 40075016.686 / 2 ** 13;
const u = (m) => Math.round((m / side) * 4096);
const degrees = 360 / 2 ** 13;
const middle = { lat: (2 ** 12 - tile.y - 0.5) * degrees, lon: (tile.x + 0.5) * degrees - 180 };
const plain = {
  ident: 'TEST', ...middle,
  runways: [{ leLat: middle.lat, leLon: middle.lon - 1000 / M, heLat: middle.lat, heLon: middle.lon + 1000 / M, lengthFt: 2000 / 0.3048, widthFt: 148, surface: 'hard', leId: '09', heId: '27' }],
};
const at = (east, north) => [u(side / 2 + east), u(side / 2 - north)];
const apron = layer('aeroway', 3, [at(-150, 450), at(150, 450), at(150, 300), at(-150, 300)], 'apron');
const road = layer('transportation', 2, [at(-400, 485), at(400, 485)], 'minor');
const serve = (...layers) => async (url) => (/planet$/.test(url)
  ? { ok: true, status: 200, json: async () => ({ tiles: ['x/{z}/{x}/{y}'] }) }
  : url === `x/13/${tile.x}/${tile.y}`
    ? { ok: true, status: 200, arrayBuffer: async () => new Uint8Array(layers.flat()).buffer }
    : { ok: false, status: 404 });
const metres = (spot) => spot && [(spot[1] - middle.lon) * M, (spot[0] - middle.lat) * M].map(Math.round);
const behind = metres(await createTowerGround({ fetchImpl: serve(apron) })(plain));
check('behind the middle of the apron', behind, Math.abs(behind[0]) < 40 && Math.abs(behind[1] - 480) < 8);
const roadside = metres(await createTowerGround({ fetchImpl: serve(apron, road) })(plain));
check('not on the road there', roadside, Math.abs(roadside[1] - 485) > 14 && Math.abs(roadside[0]) < 200);
check('no apron, no tower', await createTowerGround({ fetchImpl: serve(road) })(plain), await createTowerGround({ fetchImpl: serve(road) })(plain) === null);
let calls = 0;
const flaky = createTowerGround({ fetchImpl: async (url) => { calls += 1; if (calls === 1) throw new Error('offline'); return serve(apron)(url); } });
const first = await flaky(plain).catch(() => 'failed');
check('asked again after a failure', `${first}, then ${metres(await flaky(plain))}`, first === 'failed');

// --- the rule against the map ------------------------------------------------------
if (process.argv.includes('--live')) {
  const frequencies = JSON.parse(readFileSync(resolve('public/airports/frequencies.json'), 'utf8')).airports;
  let seed = 5;
  const draw = (from, count) => {
    const left = [...from];
    return Array.from({ length: Math.min(count, left.length) }, () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return fromIndexRow(airports.get(left.splice(Math.floor((seed / 2147483648) * left.length), 1)[0]), fixes);
    });
  };
  const place = createTowerGround();
  // Eight at a time: it is somebody else's server.
  const each = async (list, act) => {
    const out = [];
    let next = 0;
    await Promise.all(Array.from({ length: 8 }, async () => { while (next < list.length) out.push(await act(list[next++])); }));
    return out;
  };
  const talking = Object.keys(fields).filter((ident) => frequencies[ident]?.[0]);
  const mapped = (await each(draw(talking.filter((ident) => fields[ident].length), 80), async (airport) => {
    const spot = await place(airport);
    if (!spot) return null;
    const line = trustedLines(airport).reduce((a, b) => (b.length > a.length ? b : a));
    const scale = M * Math.cos(airport.lat * DEG);
    const local = (lat, lon) => {
      const [n, e] = [(lat - airport.lat) * M, (lon - airport.lon) * scale];
      return { n, e, across: -(n - line.n) * Math.sin(line.heading * DEG) + (e - line.e) * Math.cos(line.heading * DEG) };
    };
    const mine = local(...spot);
    const listed = fields[airport.ident];
    const real = Array.from({ length: listed.length / 3 }, (_, i) => local(listed[i * 3] / 1e5, listed[i * 3 + 1] / 1e5))
      .map((t) => ({ ...t, off: Math.hypot(t.n - mine.n, t.e - mine.e) })).sort((a, b) => a.off - b.off)[0];
    return { off: real.off, same: real.across * mine.across > 0 };
  })).filter(Boolean);
  const off = mapped.map((m) => m.off).sort((a, b) => a - b);
  const same = mapped.filter((m) => m.same).length;
  check('where the real one is known, on its side of the runway', `${same} of ${mapped.length}, median ${Math.round(off[Math.floor(off.length / 2)])} m from it`, same > mapped.length * 0.7);
  const others = await each(draw(talking.filter((ident) => !fields[ident].length), 80), async (airport) => Boolean(await place(airport)) && longestOf(airport) > 0);
  check('and where it is not, a place is found', `${others.filter(Boolean).length} of ${others.length}`, others.filter(Boolean).length > others.length * 0.8);
}

console.log(failed ? `\n${failed} fout` : '\nAlles goed');
process.exit(failed ? 1 : 0);
