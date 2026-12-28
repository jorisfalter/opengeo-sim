#!/usr/bin/env node
// Every airport control tower OpenStreetMap has, by the field it stands on.
//
//   npm run build:controltowers              # one Overpass question, cached in data/controltowers/
//   npm run build:controltowers -- --refresh # ask again
//
// Writes public/airports/controltowers.json: `{ fields: { EHAM: [lat, lon, floor, ...] } }`,
// places in hundred-thousandths of a degree, and the height of the cab's floor
// in metres, 0 where nobody mapped one (src/fly/controltower.js guesses it from
// the runway). A field with a tower frequency and no mapped tower is an empty
// list, and gets one by the rule there. It prints the medians those guesses are made of.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { cachedOverpass } from './overpass.mjs';
import { fromIndexRow } from '../src/fly/airports.js';
import { CAB_M } from '../src/fly/controltower.js';
import { clearOf, trustedLines } from '../src/fly/windsock.js';

const M = 111320;
const DEG = Math.PI / 180;
const NEAR_M = 2000;
const SAME_M = 60; // the building and the point on its roof are one tower
const NAMED = 'control tower|air traffic control|torre de control|tour de contr|torre di controllo|kontrollturm|kontrolltårn|kontrolltorn|管制塔';
const query = `[out:json][timeout:180];(
nwr["service"="aircraft_control"];
nwr["tower:type"~"^(aircraft_control|airport_control|air_traffic_control|control|atc)$"];
nwr["building"~"^(control_tower|air_traffic_control)$"];
nwr["man_made"="control_tower"];
nwr["man_made"="tower"]["name"~"${NAMED}",i];
nwr["building"]["name"~"${NAMED}",i];
);out tags center;`;
const data = await cachedOverpass(query, resolve('data/controltowers/world.json'), process.argv.includes('--refresh'));

const read = (path) => JSON.parse(readFileSync(resolve(path), 'utf8'));
const fixes = read('public/airports/runwayfixes.json').fields;
const frequencies = read('public/airports/frequencies.json').airports;
const airports = read('public/airports/index.json').airports.map((row) => fromIndexRow(row, fixes))
  .map((airport) => ({ airport, lines: trustedLines(airport) })).filter(({ lines }) => lines.length);

const seen = { elements: data.elements.length, noTower: 0, noRunway: 0, onRunway: 0, twice: 0, kept: 0 };
const metres = (value) => {
  const m = parseFloat(String(value ?? '').replace(',', '.'));
  return /ft|'/.test(value ?? '') ? m * 0.3048 : m;
};
const fields = {};
const rows = [];
for (const { type, tags, ...e } of data.elements) {
  const lat = e.lat ?? e.center?.lat;
  const lon = e.lon ?? e.center?.lon;
  // `aircraft_control` is also on area control centres and radar rooms.
  const tower = tags.man_made || tags['tower:type'] || tags.building === 'control_tower' || new RegExp(NAMED, 'i').test(tags.name ?? '');
  if (!tower && /cent(er|re)|centro|radar|\bacc\b/i.test(tags.name ?? '')) { seen.noTower += 1; continue; }
  let best = null;
  for (const { airport, lines } of airports) {
    if (Math.abs(airport.lat - lat) > 0.06 || Math.abs(airport.lon - lon) * Math.cos(lat * DEG) > 0.06) continue;
    const n = (lat - airport.lat) * M;
    const east = (lon - airport.lon) * M * Math.cos(airport.lat * DEG);
    // Of two fields side by side it belongs to the one that has a frequency.
    const talks = frequencies[airport.ident]?.[0] ? 0 : 300;
    for (const line of lines) {
      const away = clearOf(line, n, east);
      if (!best || away + talks < best.away + best.talks) best = { away, talks, airport, length: Math.max(...lines.map((l) => l.length)) };
    }
  }
  if (!best || best.away > NEAR_M) { seen.noRunway += 1; continue; }
  if (best.away < 30) { seen.onRunway += 1; continue; }
  const height = metres(tags.height);
  const levels = parseFloat(tags['building:levels']);
  // A building is drawn as a box of its whole height, so its cab goes on top;
  // a bare point is the whole tower.
  let floor = 0;
  if (height >= 8 && height <= 180) floor = tags.building ? height : Math.max(5, height - CAB_M);
  else if (levels >= 3 && levels <= 40) floor = levels * 3 + 1.5;
  const mine = (fields[best.airport.ident] ??= []);
  const scale = M * Math.cos(lat * DEG);
  const same = mine.find((t) => Math.hypot((t.lat - lat) * M, (t.lon - lon) * scale) < SAME_M);
  if (same) { same.floor = Math.max(same.floor, floor); seen.twice += 1; continue; }
  seen.kept += 1;
  mine.push({ lat, lon, floor });
  if (height >= 8) rows.push({ height, length: best.length });
}

const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
console.log(JSON.stringify(seen));
const idents = Object.keys(fields).sort();
const talking = airports.map(({ airport }) => airport.ident).filter((ident) => frequencies[ident]?.[0]);
console.log(`${idents.length} fields with a mapped tower; ${talking.length} have a tower frequency, ${talking.filter((i) => fields[i]).length} of those are mapped`);
for (const [from, to] of [[0, 1200], [1200, 1800], [1800, 2400], [2400, 3000], [3000, 1e9]]) {
  const mine = rows.filter((row) => row.length >= from && row.length < to);
  if (mine.length) console.log(`  longest runway ${from}-${to < 1e9 ? to : ''} m: ${mine.length} with a height, median ${median(mine.map((r) => r.height))} m`);
}
const out = {};
for (const ident of [...new Set([...idents, ...talking])].sort()) {
  out[ident] = (fields[ident] ?? []).flatMap(({ lat, lon, floor }) => [Math.round(lat * 1e5), Math.round(lon * 1e5), Math.round(floor)]);
}
writeFileSync(resolve('public/airports/controltowers.json'), `${JSON.stringify({ source: '© OpenStreetMap contributors (ODbL)', fields: out })}\n`);
