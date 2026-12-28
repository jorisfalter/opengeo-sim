#!/usr/bin/env node
// Every windsock OpenStreetMap has, by the field it stands on.
//
//   npm run build:windsocks              # one Overpass question, cached in data/windsocks/
//   npm run build:windsocks -- --refresh # ask again
//
// Writes public/airports/windsocks.json: `{ fields: { EHAM: [lat, lon, ...] } }`
// in hundred-thousandths of a degree, about a metre. A field that is not in it
// gets its windsocks from the rule in src/fly/windsock.js, and this script
// prints the medians that rule is made of.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { cachedOverpass } from './overpass.mjs';
import { fromIndexRow } from '../src/fly/airports.js';
import { clearOf, trustedLines } from '../src/fly/windsock.js';

const M = 111320;
const DEG = Math.PI / 180;
const NEAR_M = 500;
const query = '[out:json][timeout:180];nwr["aeroway"="windsock"];out tags center;';
const data = await cachedOverpass(query, resolve('data/windsocks/world.json'), process.argv.includes('--refresh'));

const index = JSON.parse(readFileSync(resolve('public/airports/index.json'), 'utf8')).airports;
const fixes = JSON.parse(readFileSync(resolve('public/airports/runwayfixes.json'), 'utf8')).fields;
const CELL = 0.1;
const grid = new Map();
const key = (i, j) => `${i},${j}`;
for (const row of index) {
  const airport = fromIndexRow(row, fixes);
  const lines = trustedLines(airport);
  if (!lines.length) continue;
  const at = key(Math.floor(airport.lat / CELL), Math.floor(airport.lon / CELL));
  if (!grid.has(at)) grid.set(at, []);
  grid.get(at).push({ airport, lines });
}

const fields = {};
const seen = { none: 0, onRunway: 0, kept: 0 };
const rows = [];
for (const element of data.elements) {
  const lat = element.lat ?? element.center?.lat;
  const lon = element.lon ?? element.center?.lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
  let best = null;
  const [i, j] = [Math.floor(lat / CELL), Math.floor(lon / CELL)];
  // A degree of longitude is short up north, so more cells there.
  const wide = Math.min(10, Math.ceil(0.5 / Math.cos(lat * DEG)));
  for (let a = -1; a <= 1; a += 1) {
    for (let b = -wide; b <= wide; b += 1) {
      for (const { airport, lines } of grid.get(key(i + a, j + b)) ?? []) {
        const n = (lat - airport.lat) * M;
        const e = (lon - airport.lon) * M * Math.cos(airport.lat * DEG);
        for (const line of lines) {
          const away = clearOf(line, n, e);
          if (!best || away < best.away) best = { away, airport, line, n, e };
        }
      }
    }
  }
  // Most of the others stand at heliports, which the index does not have.
  if (!best || best.away > NEAR_M) { seen.none += 1; continue; }
  // On the runway itself: the tag or the index is wrong, and either way
  // nobody wants to take off through a mast.
  if (best.away < 5) { seen.onRunway += 1; continue; }
  seen.kept += 1;
  (fields[best.airport.ident] ??= []).push([lat, lon]);
  const { line, n, e } = best;
  const [c, s] = [Math.cos(line.heading * DEG), Math.sin(line.heading * DEG)];
  const along = (n - line.n) * c + (e - line.e) * s;
  const across = -(n - line.n) * s + (e - line.e) * c;
  rows.push({
    length: line.length, across: Math.abs(across),
    end: line.length / 2 - Math.abs(along), left: across * (along < 0 ? 1 : -1) < 0,
  });
}

const median = (values) => Math.round(values.sort((a, b) => a - b)[Math.floor(values.length / 2)]);
console.log(`${data.elements.length} mapped: ${seen.kept} kept at ${Object.keys(fields).length} fields, `
  + `${seen.none} with no runway of the index near, ${seen.onRunway} on a runway`);
for (const [from, to] of [[0, 800], [800, 1200], [1200, 1800], [1800, 2400], [2400, 1e9]]) {
  const mine = rows.filter((row) => row.length >= from && row.length < to);
  console.log(`  runway ${from}-${to < 1e9 ? to : ''} m: ${mine.length}, across ${median(mine.map((r) => r.across))} m, `
    + `from the end ${median(mine.map((r) => r.end))} m, left ${Math.round((100 * mine.filter((r) => r.left).length) / mine.length)} %`);
}

const E5 = 1e5;
const out = {};
for (const ident of Object.keys(fields).sort()) {
  out[ident] = fields[ident].sort((a, b) => a[0] - b[0] || a[1] - b[1]).flat().map((v) => Math.round(v * E5));
}
writeFileSync(resolve('public/airports/windsocks.json'), `${JSON.stringify({
  source: '© OpenStreetMap contributors (ODbL)', fields: out,
})}\n`);
