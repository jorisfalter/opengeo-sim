#!/usr/bin/env node
// The rest of the world's airfields, from OurAirports.
//
//   npm run build:airports
//
// OurAirports is released into the public domain under the Unlicense: no
// attribution required, no share-alike, nothing to carry. That is why it is
// here and X-Plane's apt.dat is not — apt.dat is GPL and shipping it would
// pull the GPL over this whole distribution.
//
// What comes out is a compact index: every airfield with at least one runway
// whose ends are known, as arrays rather than objects because 17,000 of them
// with field names would be three times the size.
import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

// Fields everybody looks for under another name than OurAirports gives them.
const KNOWN_AS = { TFFJ: 'Gustaf III Airport (St. Jean)' };
import { runwaySurface } from './lib/runway-surface.mjs';
import { bearingOfNumber } from '../src/fly/magvar.js';

const BASE = 'https://davidmegginson.github.io/ourairports-data';
const KINDS = new Set(['small_airport', 'medium_airport', 'large_airport']);
const MIN_LENGTH_FT = 500;

/** CSV with quoted fields and commas inside them. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (c !== '\r') field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  const header = rows.shift();
  return rows
    .filter((r) => r.length === header.length)
    .map((r) => Object.fromEntries(header.map((name, i) => [name, r[i]])));
}

const num = (value) => {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : null;
};
const round = (value, places) => (value === null ? null : Number(value.toFixed(places)));

// Surfaces, collapsed to what a pilot cares about and a renderer can colour:
// see scripts/lib/runway-surface.mjs.
const SURFACE = runwaySurface;

/**
 * Build the two ends of a runway that OurAirports knows only by name, by
 * putting it across the airport position on the heading its number gives.
 * Returns null when the name is not a heading ("H1", "ALL", "N/S"), because
 * then there is nothing to point it at.
 *
 * The number is a magnetic heading and the line is drawn on a true one, so
 * the compass's error at that place is added (src/fly/magvar.js). Without it
 * the line was more than fifteen degrees off the real strip on one runway in
 * eight — every one in Brazil, New Zealand, South Africa and Alaska — which
 * is also the limit past which OpenStreetMap's runway is no longer taken for
 * the same one, so nothing put those back either. Arctic Canada numbers its
 * runways on true north and is left as it is.
 */
function layOut(strip, lat, lon, country) {
  const degrees = bearingOfNumber(strip[7], lat, lon, country);
  if (degrees === null) return null;
  const bearing = (degrees * Math.PI) / 180;
  const half = (strip[4] * 0.3048) / 2;
  const dLat = (half * Math.cos(bearing)) / 111320;
  const dLon = (half * Math.sin(bearing)) / (111320 * Math.cos((lat * Math.PI) / 180));
  return [
    round(lat - dLat, 5), round(lon - dLon, 5),
    round(lat + dLat, 5), round(lon + dLon, 5),
    ...strip.slice(4),
  ];
}

async function main() {
  const out = resolve(process.argv[2] ?? 'public/airports/index.json');
  console.log('1/3 OurAirports ophalen');
  const [airportsCsv, runwaysCsv] = await Promise.all(
    ['airports.csv', 'runways.csv'].map(async (name) => {
      const res = await fetch(`${BASE}/${name}`);
      if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
      return res.text();
    }),
  );

  console.log('2/3 Samenvoegen');
  const airports = parseCsv(airportsCsv);
  const runways = parseCsv(runwaysCsv);

  const byIdent = new Map();
  for (const r of runways) {
    if (r.closed === '1') continue;
    const le = [num(r.le_latitude_deg), num(r.le_longitude_deg)];
    const he = [num(r.he_latitude_deg), num(r.he_longitude_deg)];
    const length = num(r.length_ft);
    if (!length || length < MIN_LENGTH_FT) continue;
    // Plenty of small fields are surveyed only as "09/27, 1967 ft, grass" —
    // Hasselt-Kiewit is one. Dropping those loses the airfield entirely, so
    // the ends are left null here and laid out around the airport position
    // below, on the heading the number gives once the compass's error at
    // that place is taken out of it.
    const placed = le[0] !== null && he[0] !== null;
    const list = byIdent.get(r.airport_ident) ?? [];
    // A displaced threshold is the difference between where the pavement
    // starts and where you may touch down, and OurAirports has it for one
    // runway in eleven. Without it the aeroplane is set down on the stopway.
    // Both are left off the row when neither is given, because they are two
    // more numbers on 47,000 runways and almost all of them would be zero.
    // Everything after the ninth column is an extra: a number that is zero or
    // missing on most runways. They are written positionally and the trailing
    // empties are cut off, so a runway with none of them costs nothing and a
    // runway with all of them costs five numbers.
    //
    //  9,10  displaced thresholds, in feet
    // 11,12  threshold elevations above sea level, in feet. A runway is a
    //        plane, not a drape over the terrain, and these two numbers are
    //        its two corners: 12,525 runways have both, their median slope is
    //        0.14% and seven hundred of them are steeper than one per cent.
    //        Without them a glide path aims at the field elevation and the
    //        ground under the wheels is whatever a 30 m DEM thinks, which at
    //        Courchevel is tens of metres out.
    // 13     lighted, 0 or 1. The only thing OurAirports says about what is
    //        installed at a runway, and the closest thing to "does this field
    //        have a PAPI" that public-domain data has.
    const extras = [
      Math.round(num(r.le_displaced_threshold_ft) ?? 0),
      Math.round(num(r.he_displaced_threshold_ft) ?? 0),
      num(r.le_elevation_ft) === null ? null : Math.round(num(r.le_elevation_ft)),
      num(r.he_elevation_ft) === null ? null : Math.round(num(r.he_elevation_ft)),
      r.lighted === '1' ? 1 : 0,
    ];
    while (extras.length && !extras[extras.length - 1]) extras.pop();
    list.push([
      placed ? round(le[0], 5) : null, placed ? round(le[1], 5) : null,
      placed ? round(he[0], 5) : null, placed ? round(he[1], 5) : null,
      Math.round(length), Math.round(num(r.width_ft) ?? 0), SURFACE(r.surface),
      r.le_ident || '', r.he_ident || '',
      ...extras,
    ]);
    byIdent.set(r.airport_ident, list);
  }

  const index = [];
  for (const a of airports) {
    if (!KINDS.has(a.type)) continue;
    const strips = byIdent.get(a.ident);
    if (!strips?.length) continue;
    const lat = num(a.latitude_deg);
    const lon = num(a.longitude_deg);
    if (lat === null || lon === null) continue;
    const laid = strips.map((s) => (s[0] === null ? layOut(s, lat, lon, a.iso_country) : s)).filter(Boolean);
    if (!laid.length) continue;
    // Longest first: that is the one you want to be put on.
    laid.sort((x, y) => y[4] - x[4]);
    index.push([
      a.ident, KNOWN_AS[a.ident] ?? a.name, round(lat, 5), round(lon, 5),
      // Eight, not four. The cap used to be four and it was costing exactly
      // the runways people notice: Schiphol has six, and the two that fell
      // off were the Zwanenburgbaan 18C/36C and the Oostbaan 04/22, so the
      // glass would not offer you a glide path to a runway you could see out
      // of the window. Counted over the whole of OurAirports: 33,782 fields
      // have an open runway of 500 ft or more, 53 of them have more than
      // four, and the cap was throwing away 84 runways in the entire world.
      // Three fields have eight, which is the most anywhere, so eight keeps
      // all of them for about eight kilobytes.
      Math.round(num(a.elevation_ft) ?? 0), a.iso_country, laid.slice(0, 8),
    ]);
  }
  index.sort((a, b) => a[0].localeCompare(b[0]));

  console.log('3/3 Schrijven');
  const payload = {
    source: 'OurAirports (ourairports.com) — publiek domein, Unlicense',
    fields: ['ident', 'name', 'lat', 'lon', 'elevationFt', 'country', 'runways'],
    runwayFields: [
      'leLat', 'leLon', 'heLat', 'heLon', 'lengthFt', 'widthFt', 'surface', 'leId', 'heId',
      'leDisplacedFt', 'heDisplacedFt', 'leElevationFt', 'heElevationFt', 'lighted',
    ],
    airports: index,
  };
  await mkdir(dirname(out), { recursive: true });
  const json = JSON.stringify(payload);
  await writeFile(out, json);
  console.log(`    ${out} — ${Math.round(json.length / 1024)} kB, ${index.length} vliegvelden`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
