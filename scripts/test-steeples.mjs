#!/usr/bin/env node
// Church towers, domes and minarets: on the right building, the right size.
//
//   npm run test:steeples                    # no network: a tile made here
//   npm run test:steeples -- --live [icao…]  # real tiles round real fields
//
// The live half prints what stands round each field, which is what
// docs/steeples.md quotes.
import { readFileSync } from 'node:fs';
import { footprints } from '../src/fly/buildingtiles.js';
import { createSkylineLoader, skylinePlan, towers } from '../src/fly/skylinetiles.js';
import { churchStyle, isSpireHeight, mosqueShare, naveHeight, steepleOn, steeples } from '../src/fly/steepletiles.js';
import { tileAt } from '../src/fly/vectortile.js';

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
function layerOf(name, features) {
  const keys = []; const values = [];
  const indexOf = (list, v) => { const i = list.indexOf(v); return i < 0 ? list.push(v) - 1 : i; };
  const rows = features.map(({ points, ...props }) => {
    const tags = Object.entries(props).flatMap(([k, v]) => [...varint(indexOf(keys, k)), ...varint(indexOf(values, v))]);
    let [x, y] = [0, 0];
    const steps = points.map(([a, b]) => { const s = [...zig(a - x), ...zig(b - y)]; [x, y] = [a, b]; return s; });
    const dot = points.length === 1;
    const shape = [...varint(9), ...steps[0], ...(dot ? [] : [...varint(((steps.length - 1) << 3) | 2), ...steps.slice(1).flat(), 15])];
    return bytes(2, [...bytes(2, tags), ...field(3, 0, varint(dot ? 1 : 3)), ...bytes(4, shape)]);
  });
  const value = (v) => (typeof v === 'string' ? text(1, v) : field(typeof v === 'boolean' ? 7 : 4, 0, varint(Number(v))));
  return bytes(3, [...field(15, 0, varint(2)), ...text(1, name), ...rows.flat(), ...keys.flatMap((k) => text(3, k)),
    ...values.flatMap((v) => bytes(4, value(v))), ...field(5, 0, varint(4096))]);
}
const tileOf = (building, poi) => new Uint8Array([...layerOf('building', building), ...layerOf('poi', poi)]);
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const poi = (x, y, subclass, more = {}) => ({ points: [[x, y]], class: 'place_of_worship', subclass, ...more });
const Z = 14;

// ---- what is read

// Near Cahors a unit of the tile is 0.43 m: 70 × 35 is a church of 30 × 15 m.
const { x: X, y: Y } = tileAt(44.35, 1.48, Z);
{
  const tile = tileOf([
    { points: rect(500, 500, 70, 35), render_height: 5 },
    { points: rect(900, 500, 70, 35), render_height: 60 }, // its spire's height, not its roof's
    { points: rect(1300, 500, 70, 35), render_height: 5 }, // a house of the same size
    { points: rect(1700, 500, 70, 35), render_height: 5 },
    { points: rect(2100, 500, 70, 35), render_height: 60, hide_3d: true },
    { points: rect(2500, 500, 5, 5), render_height: 5 },
    { points: rect(4060, 500, 70, 35), render_height: 60 },
  ], [
    poi(530, 515, 'christian'), poi(540, 520, 'christian'), // twice on the map
    poi(930, 515, 'christian'),
    poi(1500, 515, 'christian'), // in a field
    poi(1730, 515, 'christian', { name: 'Salle du Royaume des Témoins de Jéhovah' }),
    poi(2130, 515, 'christian'), poi(2502, 502, 'christian'),
    poi(4100, 515, 'christian'), // in the margin: the neighbour's
    { points: [[1330, 515]], class: 'school', subclass: 'school' },
  ]);
  // The dice decide about the first; with a spire's height there is no doubt.
  const { list, spired } = steeples(tile, Z, X, Y);
  const sure = list.filter((s) => s.top === 60);
  check('a church with its spire\'s height has a spire that high', sure.length === 2, `${sure.length}`);
  check('one of the two is mapped in parts, and says so', sure.filter((s) => s.parted).length === 1);
  check('no other one, and never two on one church', list.length >= 2 && list.length <= 3, `${list.length}`);
  check('the skyline is told which blocks are spires', spired.size === 2, `${spired.size}`);
  check('without it they are blocks of 60 m', towers(tile, Z, X, Y).filter((b) => b.h === 60).length >= 1);
  const loader = createSkylineLoader({ template: 'x/{z}/{x}/{y}', fetchImpl: async () => ({ ok: true, status: 200, arrayBuffer: async () => tile.slice().buffer }) });
  const both = await loader.load({ z: Z, x: X, y: Y, cap: 300 });
  check('the loader gives the steeples and leaves the blocks out', both.steeples.length === list.length && both.towers.filter((b) => b.lon < 1.6 && b.h === 60).length === 1, `${both.towers.length} left, the neighbour's church`);
  const off = await loader.load({ z: Z, x: X, y: Y, cap: 300, spires: false });
  check('?steeples=0: as it was', off.steeples.length === 0 && off.towers.length === towers(tile, Z, X, Y).length);
  check('Lagos takes a height of 60 m for a tower block', (() => {
    const at = tileAt(6.5, 3.4, Z);
    const there = steeples(tile, Z, at.x, at.y);
    return there.spired.size === 0 && there.list.every((s) => s.top < 40);
  })());
  check('an empty tile is empty', steeples(tileOf([], []), Z, X, Y).list.length === 0);
}

// ---- what is made

const rectangle = (w, h, turn = 0) => [[-w, -h], [w, -h], [w, h], [-w, h]]
  .map(([x, y]) => [(x * Math.cos(turn) - y * Math.sin(turn)) / 2, (x * Math.sin(turn) + y * Math.cos(turn)) / 2]);
const spots = Array.from({ length: 400 }, (_, i) => i * 0.0007);
const PLACES = {
  Cahors: [44.35, 1.48, 'spire'], Florence: [43.8, 11.2, 'campanile'], Moscow: [55.7, 37.6, 'dome'], Tallinn: [59.4, 24.7, 'spire'],
  Vermont: [44.47, -73.15, 'steeple'], Erechim: [-27.6, -52.2, 'belfry'], Livingstone: [-17.8, 25.8, 'belfry'], Orange: [-33.4, 149.1, 'steeple'],
};
for (const [name, [lat, lon, kind]] of Object.entries(PLACES)) {
  const p = rectangle(34, 15, 0.3);
  const made = spots.map((d) => steepleOn(p, { lat: lat + d, lon, area: 510, religion: 'christian' }));
  const some = made.filter(Boolean);
  const { share, kind: found } = churchStyle(lat, lon);
  const all = some.flatMap((s) => s.triangles.flatMap((t) => t.slice(0, 3)));
  const out = all.reduce((most, [x, y]) => Math.max(most,
    Math.abs(x * Math.cos(0.3) + y * Math.sin(0.3)) - 17, Math.abs(y * Math.cos(0.3) - x * Math.sin(0.3)) - 7.5), -99);
  const west = some.filter((s) => s.triangles[0][0][0] < 0).length;
  check(`${name}: ${kind}, on ${Math.round(share * 100)} % of the churches`,
    found === kind && Math.abs(some.length / made.length - share) < 0.08, `${some.length} of ${made.length}`);
  check(`${name}: over the roof, no higher than a church is, inside its walls`,
    some.every((s) => s.top > naveHeight(510) + 3 && s.top < 50) && out < 0.6 && all.flat().every(Number.isFinite), `${some[0].top.toFixed(0)} m, ${out.toFixed(2)} m over`);
  if (kind !== 'dome') check(`${name}: the tower is at the west end`, west === some.length);
}
{
  const area = 420;
  const p = rectangle(21, 20);
  const make = (lat, lon) => spots.map((d) => steepleOn(p, { lat: lat + d, lon, area, religion: 'muslim' })).filter(Boolean);
  const [kabul, bern] = [make(34.56, 69.2), make(46.9, 7.5)];
  check('a mosque has a minaret in Kabul', kabul.length > 330 && kabul.every((s) => s.top > 25 && s.top < 35), `${kabul.length} of 400, ${kabul[0].top.toFixed(0)} m`);
  check('and is mostly a house in Bern', bern.length < 90 && mosqueShare(46.9, 7.5) < 0.2, `${bern.length} of 400`);
  const heaviest = Math.max(...make(34.56, 69.2).map((s) => s.triangles.length));
  const tall = steepleOn(p, { lat: 41.01, lon: 28.97, area, religion: 'muslim', tagged: 50 });
  check('a height of 50 m on a mosque is not its walls', !tall || tall.top < 40);
  check('and is light enough for eighty in a tile', heaviest < 400, `${heaviest} triangles`);
  // Every face looks away from the axis it was turned round, or the light is wrong.
  const inside = kabul[0].triangles.filter(([a, b, c]) => {
    const [ux, uy, vx, vy] = [b[0] - a[0], b[1] - a[1], c[0] - a[0], c[1] - a[1]];
    return Math.abs(ux * vy - uy * vx) > 1e-6 && c[2] > 9.5 && a[0] ** 2 + a[1] ** 2 < 81 && b[2] >= a[2] && ux * vy - uy * vx < 0;
  });
  check('the dome faces up and out', inside.length === 0, `${inside.length} turned in`);
}
{
  const at = { lat: 44.35, lon: 1.48, religion: 'christian', tagged: 60 };
  check('nothing on a shed or a campus', !steepleOn(rectangle(6, 5), { ...at, area: 30 }) && !steepleOn(rectangle(150, 120), { ...at, area: 18000 }));
  check('nothing on another religion', !steepleOn(rectangle(30, 15), { ...at, area: 450, religion: 'buddhist' }));
  // An L with its middle outside it: the tower stands in it all the same.
  const ell = [[-20, -20], [20, -20], [20, -12], [-12, -12], [-12, 20], [-20, 20]];
  const made = steepleOn(ell, { ...at, area: 576 });
  const [x, y] = made ? made.triangles.flatMap((t) => t.slice(0, 3)).find((q) => q[2] === made.top) : [0, 0];
  check('on an L it stands on the L', made && (x < -12 || y < -12) && x > -20 && y > -20, `${x.toFixed(1)}, ${y.toFixed(1)}`);
}

// ---- the block under it

check('a church is as tall as churches are', [150, 300, 600, 1150, 2500].every((a, i) => Math.abs(naveHeight(a) - [8.1, 10.6, 11.6, 14.2, 15.5][i]) < 2.1));
check('a height of 14 m is a roof and one of 60 a spire', !isSpireHeight(14, 300) && isSpireHeight(60, 600) && !isSpireHeight(40, 8000));
{
  const tile = new Uint8Array(layerOf('building', [
    { points: rect(900, 500, 70, 35), class: 'church', height: 60 }, { points: rect(1300, 500, 70, 35), class: 'office', height: 60 },
  ]));
  const [there, lagos] = [[X, Y], [8346, 7894]].map(([x, y]) => footprints(tile, Z, x, y));
  check('the building stream draws a church under its spire, not up to it', there.find((b) => b.kind === 'church').h < 13 && there.find((b) => b.kind === 'office').h === 60);
  check('and only in Europe, where the map says it that way', lagos.every((b) => b.h === 60));
}

if (process.argv.includes('--live')) {
  const named = process.argv.slice(process.argv.indexOf('--live') + 1);
  const { airports } = JSON.parse(readFileSync(new URL('../public/airports/index.json', import.meta.url)));
  const fields = (named.length ? named : ['LFCC', 'LSZB', 'LIRQ', 'LPBG', 'OAKB', 'WAWB', 'DAOB', 'FLLI', 'KBTV', 'KFCH', 'SSER', 'YAMB'])
    .map((icao) => airports.find((a) => a[0] === icao));
  const loader = createSkylineLoader();
  await Promise.all(fields.map(async ([icao, name, lat, lon]) => {
    const found = await Promise.all(skylinePlan(lat, lon, { reach: 8000, maxTiles: 36 })
      .map((t) => loader.load({ z: t.z, x: t.x, y: t.y, cap: 300 })));
    const list = found.flatMap((f) => f.steeples);
    const count = {};
    for (const s of list) count[s.kind] = (count[s.kind] ?? 0) + 1;
    const triangles = list.reduce((sum, s) => sum + s.xyz.length / 9, 0);
    const most = Math.max(...found.map((f) => f.steeples.reduce((sum, s) => sum + s.xyz.length / 9, 0)));
    console.log(`| ${icao} ${name} | ${list.length} | ${JSON.stringify(count)} | ${Math.round(Math.max(0, ...list.map((s) => s.top)))} m | ${triangles} (${most} in a tile) |`);
  }));
}

console.log(failed ? `\n${failed} failed` : '\nall good');
process.exitCode = failed ? 1 : 0;
