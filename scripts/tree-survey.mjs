#!/usr/bin/env node
// How many of the trees that stand round an ordinary airfield are planted:
// seven fields per continent drawn at random from the index (a hard runway
// of 1,000 m or more, no air bases), with a fixed seed so the same fields
// come out every time.
//
//   node scripts/tree-survey.mjs            # the table
//   node scripts/tree-survey.mjs --seed 7   # other fields
//   node scripts/tree-survey.mjs --n 10     # ten per continent
//   node scripts/tree-survey.mjs --json
//   node scripts/tree-survey.mjs --field GCHI   # one field, and what
//                                    WorldCover calls the trees added there
//
// For the zoom-13 tile each field lies in (about 4 km across: the reach of
// the tree stream round an aeroplane on the runway), on the tree stream's
// own lattice and through its own code (treetiles.woodSpots):
//
//   map      trees planted from OpenStreetMap's woods and parks alone
//   +canopy  the same with the measured canopy laid under it (canopy.js)
//   real     lattice points ESA WorldCover 2021 calls tree cover or mangrove
//
// WorldCover (10 m, Sentinel-1 and -2, CC BY 4.0) is nobody's input here: it
// is a third opinion, read from ESA's public bucket, only by this script.
// "agree" is how many of the trees the canopy adds stand where WorldCover
// sees trees as well.
//
// Everything fetched is kept in the system's temporary directory
// (opengeo-tree-survey/), so a second run asks no server anything.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import zlib from 'node:zlib';

import { decodePng } from './lib/png.mjs';
import { CANOPY_MIN_M, CANOPY_ZOOM, canopyUrl, heightAt } from '../src/fly/canopy.js';
import { isMilitary } from '../src/fly/military.js';
import { findStreetTiles, tileUrl } from '../src/fly/streettiles.js';
import { TREE_ZOOM, clearways, woodSpots } from '../src/fly/treetiles.js';
import { tileAt, tileBounds } from '../src/fly/vectortile.js';

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) : fallback);
const SEED = option('--seed', 2026);
const PER = option('--n', 7);
const FT = 0.3048;
const CACHE = resolve(tmpdir(), 'opengeo-tree-survey');
mkdirSync(CACHE, { recursive: true });

const raw = JSON.parse(readFileSync(resolve('public/airports/index.json'), 'utf8'));
const airports = raw.airports.map(([ident, name, lat, lon, elevationFt, country, runways]) => ({
  ident, name, lat, lon, elevationFt, country,
  runways: runways.map(([leLat, leLon, heLat, heLon, lengthFt, widthFt, surface]) => ({ leLat, leLon, heLat, heLon, lengthFt, widthFt, surface })),
}));

// Continents by box, as paving-survey.mjs: crude at the edges, fine for sampling.
function continent({ lat, lon }) {
  if (lon < -30) return lat > 12 ? 'North America' : 'South America';
  if ((lon >= 110 && lat < -10) || ((lon < -150 || lon > 165) && lat < 30)) return 'Oceania';
  if (lon >= -30 && lon < 45 && lat >= 36) return 'Europe';
  if (lon >= -20 && lon < 52 && lat < 36 && !(lon > 34 && lat > 12)) return 'Africa';
  return 'Asia';
}

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ordinary = airports.filter((a) => Math.abs(a.lat) < 60 && !isMilitary(a.ident, a.name)
  && a.runways.some((r) => r.surface === 'hard' && r.lengthFt * FT >= 1000));
const random = mulberry(SEED);
const picked = [];
const only = args.includes('--field') ? args[args.indexOf('--field') + 1] : null;
if (only) {
  const field = airports.find((a) => a.ident === only);
  if (!field) throw new Error(`no field ${only} in the index`);
  picked.push({ ...field, continent: continent(field) });
}
for (const name of only ? [] : ['Africa', 'Asia', 'South America', 'North America', 'Europe', 'Oceania']) {
  const pool = ordinary.filter((a) => continent(a) === name);
  for (let i = 0; i < PER && pool.length; i += 1) picked.push({ ...pool.splice(Math.floor(random() * pool.length), 1)[0], continent: name });
}

async function cached(file, url, { empty = [204, 404] } = {}) {
  const path = resolve(CACHE, file);
  if (existsSync(path)) return readFileSync(path);
  for (let attempt = 0; ; attempt += 1) {
    const res = await fetch(url, { headers: { 'user-agent': 'opengeo-sim/1.0 (tree survey)' } });
    if (res.ok || empty.includes(res.status)) {
      const bytes = res.ok ? Buffer.from(await res.arrayBuffer()) : Buffer.alloc(0);
      writeFileSync(path, bytes);
      await new Promise((done) => setTimeout(done, 250));
      return bytes;
    }
    if (attempt >= 3) throw new Error(`${url}: HTTP ${res.status}`);
    await new Promise((done) => setTimeout(done, 1500 * (attempt + 1)));
  }
}

/** The canopy picture over a tree tile, as canopy.js' reader gives it in a browser. */
async function canopyOver(z, x, y) {
  const shift = z - CANOPY_ZOOM;
  const cx = x >> shift;
  const cy = y >> shift;
  const bytes = await cached(`canopy${CANOPY_MIN_M}-${CANOPY_ZOOM}-${cx}-${cy}.png`, canopyUrl(CANOPY_ZOOM, cx, cy));
  if (!bytes.length) return { picture: null, bytes: 0 };
  return { picture: { ...decodePng(bytes), z: CANOPY_ZOOM, x: cx, y: cy }, bytes: bytes.length };
}

// ---- ESA WorldCover 2021: a cloud-optimised GeoTIFF per 3° square, read a
// 1,024-pixel block at a time. Class 10 is tree cover, 95 mangroves.
const WORLDCOVER = 'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map';
const squares = new Map();
async function worldcover(lat, lon) {
  const south = Math.floor(lat / 3) * 3;
  const west = Math.floor(lon / 3) * 3;
  const name = `${south < 0 ? 'S' : 'N'}${String(Math.abs(south)).padStart(2, '0')}${west < 0 ? 'W' : 'E'}${String(Math.abs(west)).padStart(3, '0')}`;
  let square = squares.get(name);
  if (!square) {
    const url = `${WORLDCOVER}/ESA_WorldCover_10m_2021_v200_${name}_Map.tif`;
    const range = async (from, length, file) => {
      const path = resolve(CACHE, file);
      if (existsSync(path)) return readFileSync(path);
      const res = await fetch(url, { headers: { range: `bytes=${from}-${from + length - 1}` } });
      if (res.status === 404 || res.status === 403) { writeFileSync(path, Buffer.alloc(0)); return Buffer.alloc(0); }
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      const bytes = Buffer.from(await res.arrayBuffer());
      writeFileSync(path, bytes);
      return bytes;
    };
    const head = await range(0, 65536, `worldcover-${name}-head.bin`);
    if (!head.length) square = { missing: true };
    else {
      const ifd = head.readUInt32LE(4);
      const tags = {};
      for (let i = 0; i < head.readUInt16LE(ifd); i += 1) {
        const e = ifd + 2 + i * 12;
        const kind = head.readUInt16LE(e + 2);
        tags[head.readUInt16LE(e)] = { count: head.readUInt32LE(e + 4), value: kind === 3 ? head.readUInt16LE(e + 8) : head.readUInt32LE(e + 8) };
      }
      if (tags[259].value !== 8 || tags[322].value !== tags[323].value) throw new Error('WorldCover: not the layout this reads');
      square = { name, south, west, width: tags[256].value, block: tags[322].value, offsets: tags[324].value, counts: tags[325].value, head, range, blocks: new Map() };
    }
    squares.set(name, square);
  }
  if (square.missing) return 0;
  const px = Math.min(square.width - 1, Math.floor(((lon - square.west) / 3) * square.width));
  const py = Math.min(square.width - 1, Math.floor(((square.south + 3 - lat) / 3) * square.width));
  const across = Math.ceil(square.width / square.block);
  const index = Math.floor(py / square.block) * across + Math.floor(px / square.block);
  let block = square.blocks.get(index);
  if (!block) {
    const offset = square.head.readUInt32LE(square.offsets + index * 4);
    const count = square.head.readUInt32LE(square.counts + index * 4);
    block = zlib.inflateSync(await square.range(offset, count, `worldcover-${square.name}-${index}.bin`));
    square.blocks.set(index, block);
  }
  return block[(py % square.block) * square.block + (px % square.block)];
}

const COVER = { 0: 'nothing', 10: 'trees', 20: 'shrubland', 30: 'grassland', 40: 'cropland', 50: 'built-up', 60: 'bare', 70: 'snow', 80: 'water', 90: 'wetland', 95: 'mangroves', 100: 'moss' };
const byHeight = {}; // metres of measured canopy -> added trees, and how many WorldCover agrees with
const template = await findStreetTiles();
const rows = [];
for (const field of picked) {
  const { x, y } = tileAt(field.lat, field.lon, TREE_ZOOM);
  const bounds = tileBounds(TREE_ZOOM, x, y);
  const bytes = new Uint8Array(await cached(`map-${TREE_ZOOM}-${x}-${y}.pbf`, tileUrl(template, TREE_ZOOM, x, y)));
  const { picture, bytes: canopyBytes } = await canopyOver(TREE_ZOOM, x, y);
  const strips = clearways(airports.filter((a) => Math.abs(a.lat - field.lat) < 0.2 && Math.abs(a.lon - field.lon) < 0.3), bounds);
  const all = (r) => r.chunks.flatMap((c) => Array.from(c.looks, (_, k) => `${c.spots[k * 2]},${c.spots[k * 2 + 1]}`));
  const before = bytes.length ? new Set(all(woodSpots(bytes, TREE_ZOOM, x, y, { strips }))) : new Set();
  const started = performance.now();
  const after = bytes.length ? all(woodSpots(bytes, TREE_ZOOM, x, y, { strips, canopy: picture })) : [];
  const ms = performance.now() - started;
  // The real trees: every lattice point of a bare tile (no map, a picture
  // that says "tree" everywhere) is the lattice itself.
  const everywhere = { pixels: Uint8Array.of(0, 102, 0, 255), size: 1, z: TREE_ZOOM, x, y };
  let real = 0;
  for (const spot of all(woodSpots(new Uint8Array(0), TREE_ZOOM, x, y, { canopy: everywhere }))) {
    const [lat, lon] = spot.split(',').map(Number);
    const cover = await worldcover(lat, lon);
    if (cover === 10 || cover === 95) real += 1;
  }
  let added = 0;
  let agree = 0;
  const called = {};
  for (const spot of after) {
    if (before.has(spot)) continue;
    added += 1;
    const [lat, lon] = spot.split(',').map(Number);
    const cover = await worldcover(lat, lon);
    if (cover === 10 || cover === 95) agree += 1;
    const bucket = byHeight[Math.min(30, Math.floor(heightAt(picture, lat, lon)))] ??= { n: 0, agree: 0 };
    bucket.n += 1;
    if (cover === 10 || cover === 95) bucket.agree += 1;
    called[COVER[cover] ?? cover] = (called[COVER[cover] ?? cover] ?? 0) + 1;
  }
  if (only) console.log(`${field.ident}: the trees added are, to WorldCover: ${JSON.stringify(called)}`);
  rows.push({ continent: field.continent, ident: field.ident, name: field.name, country: field.country, map: before.size, canopy: after.length, real, added, agree, canopyBytes, ms: Math.round(ms) });
  if (!args.includes('--json')) process.stderr.write('.');
}
if (!args.includes('--json')) process.stderr.write('\n');

if (args.includes('--json')) console.log(JSON.stringify(rows, null, 1));
else {
  const pct = (a, b) => (b ? `${Math.round((100 * a) / b)} %` : '–');
  console.log('field  country  map → +canopy   real (WorldCover)   added, of which WorldCover agrees');
  let last = '';
  const sums = {};
  for (const r of rows) {
    if (r.continent !== last) console.log(`\n${last = r.continent}`);
    console.log(`  ${r.ident.padEnd(5)} ${r.country}  ${String(r.map).padStart(5)} → ${String(r.canopy).padStart(5)}   ${String(r.real).padStart(5)}   +${String(r.added).padStart(5)}  ${pct(r.agree, r.added).padStart(5)}   ${r.name.slice(0, 36)}`);
    for (const key of [r.continent, 'All']) {
      const s = sums[key] ??= { n: 0, map: 0, canopy: 0, real: 0, added: 0, agree: 0, bare: 0, bareAfter: 0, wooded: 0 };
      s.n += 1; s.map += r.map; s.canopy += r.canopy; s.real += r.real; s.added += r.added; s.agree += r.agree;
      // "Wooded" is a tenth of the tile under trees; "bare" is a wooded
      // field with under a tenth of those trees planted.
      if (r.real >= 0.1 * 9000) { s.wooded += 1; if (r.map < 0.1 * r.real) s.bare += 1; if (r.canopy < 0.1 * r.real) s.bareAfter += 1; }
    }
  }
  console.log('\n               fields   map → +canopy    real    planted of real   wooded fields left bare   added trees WorldCover agrees with');
  for (const [key, s] of Object.entries(sums)) {
    console.log(`${key.padEnd(15)} ${String(s.n).padStart(4)}  ${String(s.map).padStart(6)} → ${String(s.canopy).padStart(6)}  ${String(s.real).padStart(6)}   ${pct(s.map, s.real).padStart(5)} → ${pct(s.canopy, s.real).padStart(5)}    ${s.bare} → ${s.bareAfter} of ${s.wooded}             ${pct(s.agree, s.added)}`);
  }
  console.log('\nadded trees by measured canopy height, and how many of them WorldCover calls trees:');
  console.log(Object.entries(byHeight).map(([m, b]) => `  ${m.padStart(2)} m ${String(b.n).padStart(6)}  ${pct(b.agree, b.n)}`).join('\n'));
  const sizes = rows.map((r) => r.canopyBytes).filter(Boolean);
  console.log(`\ncanopy picture: ${Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length / 1000)} kB a tile (${sizes.length} of ${rows.length} fields have one); scattering with it: ${Math.max(...rows.map((r) => r.ms))} ms at most`);
}
