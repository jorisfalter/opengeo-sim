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
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { cachedOverpass } from './overpass.mjs';

const OUT = 'public/fly/paving';
// The nine surveyed aerodromes draw their own concrete from their own
// survey, which is better than anything OpenStreetMap has: see field.js and
// scripts/build-airport.mjs. Baking these as well would lay a traced outline
// over a measured one, and the two would fight for every pixel.
const BUILT = new Set(
  ['LFHM', 'LFHU', 'LFKX', 'LFLB', 'LFLE', 'LFLI', 'LFLJ', 'LFLP', 'LSGG'],
);
const PAD_M = 1500;
const M_PER_DEG = 111320;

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

/** The box round every runway end, padded, which is what an aerodrome is. */
function boxOf(field) {
  const lats = [field.lat];
  const lons = [field.lon];
  for (const rw of field.runways) {
    if (Number.isFinite(rw.leLat)) lats.push(rw.leLat, rw.heLat);
    if (Number.isFinite(rw.leLon)) lons.push(rw.leLon, rw.heLon);
  }
  const padLat = PAD_M / M_PER_DEG;
  const padLon = PAD_M / (M_PER_DEG * Math.cos(field.lat * (Math.PI / 180)));
  return [
    Math.min(...lats) - padLat,
    Math.min(...lons) - padLon,
    Math.max(...lats) + padLat,
    Math.max(...lons) + padLon,
  ];
}

const KINDS = new Set(['runway', 'taxiway', 'taxilane', 'apron', 'stopway', 'blast_pad']);

/** The published width of the runway whose designator matches, in metres. */
function runwayWidth(field, ref) {
  if (!ref) return null;
  const names = String(ref).split('/').map((s) => s.trim().toUpperCase());
  for (const rw of field.runways) {
    const le = String(rw.leId ?? '').toUpperCase();
    const he = String(rw.heId ?? '').toUpperCase();
    if (names.includes(le) || names.includes(he)) {
      return rw.widthFt > 0 ? Math.round(rw.widthFt * 0.3048) : null;
    }
  }
  return null;
}

const round = (value) => Math.round(value * 1e7) / 1e7;

for (const field of fields) {
  const [s, w, n, e] = boxOf(field);
  const box = `${s},${w},${n},${e}`;
  const query = `[out:json][timeout:180];
(
  way["aeroway"~"^(runway|taxiway|taxilane|apron|stopway)$"](${box});
  way["area:aeroway"~"^(runway|taxiway|taxilane|apron)$"](${box});
  relation["aeroway"="apron"](${box});
);
out body geom;`;

  let data;
  try {
    data = await cachedOverpass(query, `data/paving/${field.icao}.overpass.json`, refresh);
  } catch (error) {
    console.log(`${field.icao}  overslaan: ${error.message}`);
    continue;
  }

  const surfaces = [];
  for (const element of data.elements ?? []) {
    const tags = element.tags ?? {};
    const kind = tags['area:aeroway'] ?? tags.aeroway;
    if (!KINDS.has(kind)) continue;
    const geometry = element.geometry
      ?? (element.members ?? []).find((m) => m.role === 'outer')?.geometry;
    if (!geometry || geometry.length < 2) continue;
    const points = geometry.map((p) => [round(p.lat), round(p.lon)]);
    const closed = points.length > 3
      && points[0][0] === points[points.length - 1][0]
      && points[0][1] === points[points.length - 1][1];
    // An outline is an outline: anything tagged area:aeroway, anything that
    // is an apron, and any closed way. Everything else is a centreline, and
    // then the width is what matters.
    const area = Boolean(tags['area:aeroway']) || kind === 'apron' || tags.area === 'yes'
      || (closed && kind !== 'runway' && kind !== 'taxiway');
    const tagged = Number.parseFloat(tags.width);
    const width = area ? null
      : (Number.isFinite(tagged) && tagged > 0 ? tagged
        : (kind === 'runway' ? runwayWidth(field, tags.ref) : null));
    const holes = (element.members ?? [])
      .filter((m) => m.role === 'inner' && (m.geometry ?? []).length >= 3)
      .map((m) => m.geometry.map((p) => [round(p.lat), round(p.lon)]));
    surfaces.push({
      id: `${element.type[0]}${element.id}`,
      kind,
      ref: tags.ref ?? null,
      width,
      closed,
      area,
      surface: tags.surface ?? null,
      points,
      ...(holes.length ? { holes } : {}),
    });
  }

  const out = {
    icao: field.icao,
    generated: new Date().toISOString(),
    attribution: '© OpenStreetMap contributors (ODbL)',
    bbox: [round(s), round(w), round(n), round(e)],
    surfaces,
  };
  const path = resolve(OUT, `${field.icao}.json`);
  await mkdir(dirname(path), { recursive: true });
  const text = JSON.stringify(out);
  await writeFile(path, text);
  const kinds = {};
  for (const surface of surfaces) kinds[surface.kind] = (kinds[surface.kind] ?? 0) + 1;
  console.log(`${field.icao}  ${surfaces.length} vlakken, ${Math.round(text.length / 1024)} kB  `
    + Object.entries(kinds).map(([k, v]) => `${v} ${k}`).join(', '));
}
