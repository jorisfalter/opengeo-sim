#!/usr/bin/env node
// How high a field lies, for every field whose record does not say.
//
//   node scripts/build-elevations.mjs            # ask for the fields not in the table yet
//   node scripts/build-elevations.mjs --refresh  # ask for all of them again
//   node scripts/build-elevations.mjs --dry      # say how many would be asked, ask nothing
//
// OurAirports leaves the elevation of a field blank when nobody has typed it
// in, and the index (build-airport-index.mjs) writes a blank as 0. So to the
// simulator 1,023 fields lie at sea level, 921 of them with a runway an
// approach is hung on. They do not: asked of a terrain model, two thirds are
// above 300 ft and a third above 1,000, and the list has airline airports in
// it — Dunhuang at 3,700 ft, Liupanshui at 6,400. There the glide path and
// the PAPI aimed at a threshold a kilometre under the runway, the descent was
// planned to it, and the altimeter was never set, because a field elevation
// of 0 under 1,100 m of ground is refused as a datum (main.js, `setDatum`).
//
// The simulator's own terrain cannot answer this: it is height above the
// ellipsoid, and turning that into height above sea level needs the geoid,
// which is exactly what the published elevation was for. A terrain model that
// is already above sea level can: Copernicus DEM GLO-90, read through
// Open-Meteo's elevation API, a hundred fields to a request and a pause
// between requests (the limit counts each coordinate). Eleven requests for
// the whole world, once.
//
// Asked at the middle of the field's first runway where the index can place
// it, which is where the aeroplane starts and near where it lands, and at the
// field's own point otherwise. Written as feet, as the index has it.
//
// airports.js applies a row only while the index still says 0, so a field
// whose record is completed upstream goes back to the published number by
// itself. `npm run test:elevations` fails when the index has a field without
// an elevation that this table does not cover: then run this again.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { fromIndexRow, runwayLine } from '../src/fly/airports.js';

const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const REFRESH = args.includes('--refresh');
const OUT = resolve('public/airports/elevations.json');
const API = 'https://api.open-meteo.com/v1/elevation';
const BATCH = 100;
const PAUSE_MS = 20000;
const FT = 0.3048;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const read = (path) => JSON.parse(readFileSync(resolve(path), 'utf8'));

const rows = read('public/airports/index.json').airports;
const fixes = read('public/airports/runwayfixes.json').fields;
let had = {};
if (!REFRESH) {
  try {
    had = read(OUT).fields ?? {};
  } catch {
    had = {};
  }
}

const fields = {};
const wanted = [];
for (const row of rows) {
  if (row[4] !== 0) continue;
  const field = fromIndexRow(row, fixes);
  if (Number.isFinite(had[field.ident])) {
    fields[field.ident] = had[field.ident];
    continue;
  }
  const line = runwayLine(field);
  wanted.push({ ident: field.ident, lat: line?.lat ?? field.lat, lon: line?.lon ?? field.lon });
}
const blank = Object.keys(fields).length + wanted.length;
console.log(`${blank} fields without an elevation in the index, ${wanted.length} to ask for`);
if (DRY) process.exit(0);

for (let i = 0; i < wanted.length; i += BATCH) {
  const part = wanted.slice(i, i + BATCH);
  const url = `${API}?latitude=${part.map((p) => p.lat.toFixed(5)).join(',')}`
    + `&longitude=${part.map((p) => p.lon.toFixed(5)).join(',')}`;
  let heights = null;
  for (let attempt = 1; attempt <= 4 && !heights; attempt += 1) {
    if (i || attempt > 1) await sleep(attempt > 1 ? 65000 : PAUSE_MS);
    try {
      const response = await fetch(url);
      const answer = await response.json();
      if (Array.isArray(answer.elevation) && answer.elevation.length === part.length) heights = answer.elevation;
      else console.warn(`  HTTP ${response.status}: ${answer.reason ?? 'no heights'}`);
    } catch (error) {
      console.warn(`  ${error.message}`);
    }
  }
  if (!heights) {
    console.error('The elevation service did not answer; nothing written. Run this again later.');
    process.exit(1);
  }
  part.forEach((p, k) => {
    // A point the model has no ground for is left out, and stays at 0.
    if (Number.isFinite(heights[k])) fields[p.ident] = Math.round(heights[k] / FT);
  });
  console.log(`  ${Math.min(i + BATCH, wanted.length)} / ${wanted.length}`);
}

const sorted = Object.fromEntries(Object.keys(fields).sort().map((ident) => [ident, fields[ident]]));
writeFileSync(OUT, `${JSON.stringify({
  source: 'Copernicus DEM GLO-90 (© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, '
    + 'provided under COPERNICUS by the European Union and ESA), read through the Open-Meteo elevation API',
  what: 'Feet above sea level for the fields whose elevation OurAirports leaves blank (0 in index.json)',
  fields: sorted,
}).replace('"fields":{', '"fields":{\n').replace(/,"/g, ',\n"').replace(/\}\}$/, '\n}}')}\n`);
const heights = Object.values(sorted);
const above = (ft) => heights.filter((value) => value > ft).length;
console.log(`${heights.length} fields written to ${OUT}: ${above(300)} above 300 ft, ${above(1000)} above 1,000 ft, `
  + `highest ${Math.max(...heights)} ft`);
