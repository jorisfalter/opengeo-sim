#!/usr/bin/env node
// Checks the index's runway geometry against the asphalt in OpenStreetMap.
//
//   node scripts/check-runways.mjs LERL          # one field
//   node scripts/check-runways.mjs LERL LFRD EHAM
//
// This is the same code the browser runs — src/fly/field.js — asked the same
// question from the command line, so that a field can be measured without
// flying to it. OurAirports is right about what a runway is called and how
// long it is, and occasionally wrong about where it is; OpenStreetMap is
// traced over the aerial photography, so it agrees with the picture.
//
// Overpass is a free shared service. One query per field, a second apart.
import { readFile } from 'node:fs/promises';
import { groundAt } from '../src/fly/ground.js';
import { checkRunways, misplaced, osmRunways } from '../src/fly/field.js';

// Overpass answers a browser and refuses Node with a 406: it wants a
// User-Agent, and a browser cannot set one (it is a forbidden header) while
// Node sends none. So the fetch the module uses is wrapped here rather than
// in src/, where this problem does not exist.
const plain = globalThis.fetch;
globalThis.fetch = (url, options = {}) =>
  plain(url, {
    ...options,
    headers: {
      ...(options.headers ?? {}),
      'User-Agent': 'opengeo-sim/1.0 (runway geometry check; https://opengeo.ai-tigers.com)',
      Accept: '*/*',
    },
  });

const idents = process.argv.slice(2).map((a) => a.toUpperCase());
if (!idents.length) {
  console.error('geef een of meer ICAO-codes: node scripts/check-runways.mjs LERL');
  process.exit(1);
}

const raw = JSON.parse(await readFile(new URL('../public/airports/index.json', import.meta.url), 'utf8'));
const airports = raw.airports.map(([ident, name, lat, lon, elevationFt, country, runways]) => ({
  ident, name, lat, lon, elevationFt, country,
  runways: runways.map(([leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId]) => ({
    leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId,
  })),
}));

for (const [i, ident] of idents.entries()) {
  const field = airports.find((a) => a.ident === ident);
  if (!field) {
    console.log(`${ident}: niet in de index`);
    continue;
  }
  if (i) await new Promise((r) => setTimeout(r, 1500));
  try {
    const ground = await groundAt(field.lat, field.lon, { onNotice: () => {} });
    const osm = osmRunways(ground);
    const rows = checkRunways(field, ground);
    console.log(
      `${ident} ${field.name}: ${field.runways.length} banen in de index, ` +
        `${osm.length} in OSM, ${rows.length} gematcht`,
    );
    for (const row of rows) {
      console.log(
        `  ${String(row.runway.leId || row.ref || '?').padEnd(7)} ` +
          `index ${Math.round(row.indexLengthM)} m @ ${row.indexBearing.toFixed(1)}°  ` +
          `OSM ${Math.round(row.lengthM)} m @ ${row.bearing.toFixed(1)}°  ` +
          `→ drempels ${row.offsetM.toFixed(0)} m dwars ernaast ` +
          `(midden ${row.centreM.toFixed(1)} m, langs ${row.alongM.toFixed(0)} m, scheef ${row.skewDeg.toFixed(1)}°)` +
          `${misplaced(row) ? `  ← wordt verplaatst (${misplaced(row)})` : ''}`,
      );
    }
    for (const line of osm.filter((l) => !rows.some((r) => r.ref === l.ref))) {
      console.log(`  (OSM ${line.ref || 'zonder ref'}: ${Math.round(line.lengthM)} m @ ${line.bearing.toFixed(1)}° — geen match)`);
    }
  } catch (error) {
    console.log(`${ident}: ${error.message}`);
  }
}
