#!/usr/bin/env node
// Where the index's runway is not on the asphalt, for every field at once.
//
//   node scripts/build-runway-fixes.mjs            # measure, write public/airports/runwayfixes.json
//   node scripts/build-runway-fixes.mjs --dry      # measure only
//   node scripts/build-runway-fixes.mjs --refresh  # ask Overpass again
//
// `field.js` has always been able to put an index runway back on
// OpenStreetMap's asphalt — but only for the field you start at, after its
// ground layout has arrived. The map, the drawn runways of the field ahead and
// the approach to a field you are flying past all read the index as it is.
// LICP Palermo-Boccadifalco was seen that way: the whole line 550 m down its
// own axis, its 35 threshold in the houses.
//
// So the same question is asked here once for the whole index, with the same
// code (`checkRunways` and `misplaced` from field.js), and the answer is baked
// into a small table that airports.js applies on the way in. OSM's runways
// for the whole world are twelve Overpass questions, one per thirty degrees of
// longitude, cached in data/runways/ (not committed) and asked one at a time
// with a pause between — far gentler than asking per field.
//
// Only 'sideways' and 'along' are baked: the line is in the wrong place and
// the length is right. A 'short' runway is a length disagreement, which the
// live check still settles at the field with the full ground layout in hand.
import { writeFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { cachedOverpass } from './overpass.mjs';
import { checkRunways, misplaced, onAsphalt } from '../src/fly/field.js';
import { endsPrint, fromIndexRow, runwayLine, plainLine } from '../src/fly/airports.js';
import { bearingOfNumber } from '../src/fly/magvar.js';

const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const REFRESH = args.includes('--refresh');
const OUT = resolve('public/airports/runwayfixes.json');
const M = 111320;
const FT = 0.3048;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// --- OpenStreetMap's runways, the whole world --------------------------------
const lines = [];
for (let west = -180; west < 180; west += 30) {
  const query = `[out:json][timeout:600][bbox:-90,${west},90,${west + 30}];way["aeroway"="runway"];out tags geom;`;
  const path = resolve(`data/runways/band${west}.json`);
  let cached = true;
  try {
    readFileSync(`${path}.query`, 'utf8');
  } catch {
    cached = false;
  }
  if (!cached || REFRESH) await sleep(5000);
  const data = await cachedOverpass(query, path, REFRESH, { allowEmpty: true });
  for (const way of data.elements) {
    if (way.type !== 'way' || !way.geometry || way.geometry.length < 2) continue;
    // A runway that is no longer one is not where anybody lands.
    const tags = way.tags ?? {};
    if (tags.disused || tags['disused:aeroway'] || tags.abandoned) continue;
    lines.push({
      kind: 'runway',
      ref: tags.ref ?? '',
      points: way.geometry.map(({ lat, lon }) => ({ lat, lon })),
    });
  }
}

// A grid of 0.1 degree cells, so that each field only looks at its own.
const CELL = 0.1;
const grid = new Map();
const cellKey = (lat, lon) => `${Math.floor(lat / CELL)},${Math.floor(lon / CELL)}`;
for (const line of lines) {
  const keys = new Set(line.points.map((p) => cellKey(p.lat, p.lon)));
  for (const key of keys) {
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(line);
  }
}
function linesNear(points) {
  const found = new Set();
  for (const { lat, lon } of points) {
    const span = Math.ceil(0.03 / CELL) + 1;
    const la = Math.floor(lat / CELL);
    const lo = Math.floor(lon / CELL);
    for (let i = -span; i <= span; i += 1) {
      for (let j = -span; j <= span; j += 1) {
        for (const line of grid.get(`${la + i},${lo + j}`) ?? []) found.add(line);
      }
    }
  }
  return [...found];
}

// --- The index ---------------------------------------------------------------
const raw = JSON.parse(readFileSync(resolve('public/airports/index.json'), 'utf8'));
const nearRow = (row) => linesNear(row[6].flatMap(([leLat, leLon, heLat, heLon]) => [
  { lat: leLat, lon: leLon },
  { lat: heLat, lon: heLon },
]).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon)));

// A runway the index laid out itself, from its number (build-airport-index.mjs):
// its middle is the airport position and its bearing is the one its number
// gives once the compass's error is taken out. For those the number is tried
// both ways. It is a magnetic heading at every field with a published chart,
// and a true one wherever somebody read the direction of a farm strip off a
// map and wrote it in the name: about three laid-out runways in a hundred, by
// the count of the ones OpenStreetMap has traced (308 of some 9,800).
const plainNumbers = new Map();
for (const row of raw.airports) {
  const scale = M * Math.cos((row[2] * Math.PI) / 180);
  for (const [leLat, leLon, heLat, heLon, lengthFt, , , leId] of row[6]) {
    const laid = bearingOfNumber(leId, row[2], row[3], row[5]);
    if (laid === null) continue;
    const off = Math.hypot(((leLat + heLat) / 2 - row[2]) * M, ((leLon + heLon) / 2 - row[3]) * scale);
    const bearing = (Math.atan2((heLon - leLon) * scale, (heLat - leLat) * M) * 180) / Math.PI;
    const turn = Math.abs(((bearing - laid + 540) % 360) - 180);
    // Both rounded to a metre in the index, which on a short strip is an angle.
    const slack = Math.max(0.3, (Math.atan2(2.2, (lengthFt * FT) / 2) * 180) / Math.PI);
    if (off < 2 && turn <= slack) plainNumbers.set(`${row[0]}/${leId}`, Number.parseInt(leId, 10) * 10);
  }
}
const check = (airport, row) => checkRunways(airport, { lines: nearRow(row) }, {
  otherBearing: (runway) => plainNumbers.get(`${airport.ident}/${runway.leId}`) ?? null,
});

const fields = {};
const tally = { matched: 0, sideways: 0, along: 0, short: 0, hand: 0 };
for (const row of raw.airports) {
  const airport = fromIndexRow(row);
  for (const found of check(airport, row)) {
    tally.matched += 1;
    const why = misplaced(found);
    if (why === 'short') tally.short += 1;
    if (why !== 'sideways' && why !== 'along') continue;
    // A runway measured off the photograph by hand stays measured by hand.
    if (found.runway.measured) {
      tally.hand += 1;
      continue;
    }
    tally[why] += 1;
    const i = airport.runways.indexOf(found.runway);
    const [leLat, leLon, heLat, heLon] = row[6][i];
    const scale = M * Math.cos((leLat * Math.PI) / 180);
    const { le, he } = onAsphalt(found);
    (fields[row[0]] ??= {})[found.runway.leId ?? ''] = [
      endsPrint(leLat, leLon, heLat, heLon),
      Math.round((le.lat - leLat) * M), Math.round((le.lon - leLon) * scale),
      Math.round((he.lat - heLat) * M), Math.round((he.lon - heLon) * scale),
    ];
  }
}

// --- Before and after, as the map draws it -------------------------------------
// The line each runway is drawn on — runwayLine for the first, plainLine for
// the rest, the declared length centred on it — and how far its worse end is
// from OSM's runway, measured to it as a segment so that along and across both
// count.
function drawnEnds(airport, i) {
  const line = i === 0 ? runwayLine(airport) : plainLine(airport, airport.runways[i]);
  if (!line) return null;
  const rad = (line.heading * Math.PI) / 180;
  const scale = M * Math.cos((line.lat * Math.PI) / 180);
  const half = line.length / 2;
  return [-1, 1].map((sign) => ({
    lat: line.lat + (sign * half * Math.cos(rad)) / M,
    lon: line.lon + (sign * half * Math.sin(rad)) / scale,
  }));
}
function toSegment(p, a, b) {
  const scale = M * Math.cos((a.lat * Math.PI) / 180);
  const to = (q) => [(q.lon - a.lon) * scale, (q.lat - a.lat) * M];
  const [bx, by] = to(b);
  const [x, y] = to(p);
  const len2 = bx * bx + by * by;
  const t = len2 > 0 ? Math.max(0, Math.min(1, (x * bx + y * by) / len2)) : 0;
  return Math.hypot(x - bx * t, y - by * t);
}
const off = { before: [], after: [] };
const worst = [];
let licp = null;
for (const row of raw.airports) {
  const before = fromIndexRow(row);
  const after = fromIndexRow(row, fields);
  for (const found of check(before, row)) {
    const i = before.runways.indexOf(found.runway);
    const was = drawnEnds(before, i);
    const now = drawnEnds(after, i);
    if (!was || !now) continue;
    const d0 = Math.max(...was.map((p) => toSegment(p, found.le, found.he)));
    const d1 = Math.max(...now.map((p) => toSegment(p, found.le, found.he)));
    off.before.push(d0);
    off.after.push(d1);
    if (row[0] === 'LICP') licp = { d0, d1, along: found.alongM };
    if (after.runways[i].fromOsm) worst.push({ ident: row[0], id: found.runway.leId, d0, d1, along: found.alongM, across: found.offsetM });
  }
}

const runways = Object.values(fields).reduce((n, ends) => n + Object.keys(ends).length, 0);
const count = (list, over) => list.filter((d) => d > over).length;
console.log(`${lines.length} OSM runway ways; ${raw.airports.length} fields (${plainNumbers.size} runways laid out from their number); ${tally.matched} index runways matched to an OSM runway`);
console.log(`misplaced: ${tally.sideways} sideways, ${tally.along} along -> ${runways} runways at ${Object.keys(fields).length} fields baked`);
console.log(`not baked: ${tally.short} short (left to the live check), ${tally.hand} measured by hand`);
for (const over of [25, 60, 150, 300]) {
  console.log(`  drawn runways with an end > ${String(over).padStart(3)} m off OSM's runway: ${count(off.before, over)} before, ${count(off.after, over)} after`);
}
if (licp) console.log(`LICP: ${licp.along.toFixed(0)} m along; worst end ${licp.d0.toFixed(0)} m off before, ${licp.d1.toFixed(0)} m after`);
worst.sort((a, b) => b.d0 - a.d0);
console.log('largest corrections:');
for (const r of worst.slice(0, 10)) {
  console.log(`  ${r.ident.padEnd(8)} ${String(r.id).padEnd(4)} along ${r.along.toFixed(0).padStart(6)} m  across ${r.across.toFixed(0).padStart(5)} m  end ${r.d0.toFixed(0)} m off -> ${r.d1.toFixed(0)} m`);
}

if (!DRY) {
  const body = Object.keys(fields).sort()
    .map((ident) => `${JSON.stringify(ident)}:${JSON.stringify(fields[ident])}`)
    .join(',\n');
  writeFileSync(OUT, `{"source":"OpenStreetMap contributors, ODbL 1.0 — aeroway=runway, via Overpass; built by scripts/build-runway-fixes.mjs",
"format":"ident -> low-end id -> [fingerprint of the index ends, north and east metres for the low end, the same for the high end]",
"fields":{
${body}
}}
`);
  console.log(`wrote ${OUT}`);
}
