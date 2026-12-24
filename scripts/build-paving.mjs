#!/usr/bin/env node
// Bake one aerodrome's concrete, in randomlander's shape.
//
//   node scripts/build-paving.mjs EHAM LFLB
//   node scripts/build-paving.mjs --from ../randomlander/data/fields.json
//
// Why a baker here when randomlander serves the same thing from their
// finder: they have a backend and forty-five seconds of warning before a
// landing, and this simulator has neither. They fetch per field on demand
// and cache it; we bake the fields we fly and publish them, the same split
// the night already uses. The *shape* is theirs, agreed in writing, so
// src/fly/pavement.js draws either without knowing which it has:
//
//   { icao, generated, attribution, bbox: [s, w, n, e], surfaces: [
//       { id, kind, ref, width, closed, area, surface, points, holes? } ] }
//
// kind is runway | taxiway | taxilane | apron | stopway | blast_pad.
// area=true means `points` is an outline; area=false means it is a
// centreline that `width` metres wide.
//
// The query and the conversion live in src/fly/osmpaving.js, which the
// browser uses to ask the same question of any field on the way there: one
// shape by construction.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { cachedOverpass } from './overpass.mjs';
import { pavingBox, pavingPayload, pavingQuery, surfacesFromOverpass } from '../src/fly/osmpaving.js';

const OUT = 'public/fly/paving';
// The nine surveyed aerodromes draw their own concrete from their own
// survey, which is better than anything OpenStreetMap has: see field.js and
// scripts/build-airport.mjs. Baking these as well would lay a traced outline
// over a measured one, and the two would fight for every pixel.
const BUILT = new Set(
  ['LFHM', 'LFHU', 'LFKX', 'LFLB', 'LFLE', 'LFLI', 'LFLJ', 'LFLP', 'LSGG'],
);
const args = process.argv.slice(2);
const refresh = args.includes('--refresh');

const index = JSON.parse(await readFile(resolve('public/airports/index.json'), 'utf8'));
const column = Object.fromEntries(index.fields.map((name, i) => [name, i]));
const runwayColumn = Object.fromEntries(index.runwayFields.map((name, i) => [name, i]));

let wanted;
const fromAt = args.indexOf('--from');
if (fromAt >= 0) {
  const list = JSON.parse(await readFile(resolve(args[fromAt + 1]), 'utf8'));
  wanted = new Set((Array.isArray(list) ? list : list.fields ?? [])
    .map((f) => String(f.icao ?? f.ident).toUpperCase()));
} else {
  wanted = new Set(args.filter((a) => !a.startsWith('--')).map((a) => a.toUpperCase()));
}
if (!wanted.size) {
  console.error('Welke velden? Bijvoorbeeld: node scripts/build-paving.mjs EHAM LFLB');
  process.exit(1);
}

const fields = index.airports
  .filter((row) => {
    const icao = String(row[column.ident]).toUpperCase();
    return wanted.has(icao) && !BUILT.has(icao);
  })
  .map((row) => ({
    icao: String(row[column.ident]).toUpperCase(),
    lat: row[column.lat],
    lon: row[column.lon],
    runways: (row[column.runways] ?? []).map((rw) => ({
      leLat: rw[runwayColumn.leLat],
      leLon: rw[runwayColumn.leLon],
      heLat: rw[runwayColumn.heLat],
      heLon: rw[runwayColumn.heLon],
      widthFt: rw[runwayColumn.widthFt],
      leId: rw[runwayColumn.leId],
      heId: rw[runwayColumn.heId],
    })),
  }));

const built = [...wanted].filter((icao) => BUILT.has(icao));
if (built.length) console.log(`al ingemeten, niet gebakken: ${built.join(' ')}`);
const missing = [...wanted].filter((icao) => !fields.some((f) => f.icao === icao));
if (missing.length) console.log(`niet in de index: ${missing.join(' ')}`);

for (const field of fields) {
  const bbox = pavingBox(field);
  const query = pavingQuery(bbox);

  let data;
  try {
    data = await cachedOverpass(query, `data/paving/${field.icao}.overpass.json`, refresh);
  } catch (error) {
    console.log(`${field.icao}  overslaan: ${error.message}`);
    continue;
  }

  const surfaces = surfacesFromOverpass(data, field);
  const out = pavingPayload(field.icao, surfaces, bbox);
  const path = resolve(OUT, `${field.icao}.json`);
  await mkdir(dirname(path), { recursive: true });
  const text = JSON.stringify(out);
  await writeFile(path, text);
  const kinds = {};
  for (const surface of surfaces) kinds[surface.kind] = (kinds[surface.kind] ?? 0) + 1;
  console.log(`${field.icao}  ${surfaces.length} vlakken, ${Math.round(text.length / 1024)} kB  `
    + Object.entries(kinds).map(([k, v]) => `${v} ${k}`).join(', '));
}
