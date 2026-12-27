#!/usr/bin/env node
// The airfield index, packed for the wire.
//
//   node scripts/pack-airports.mjs          # runs before every build and dev
//
// public/airports/index.json is the index as the scripts and the tests read
// it, and it stays that: one row per field, readable, 4.3 MB. The browser
// does not need it readable. This writes the same rows as
// public/airports/index.pack.json — columns instead of rows, runway ends as
// offsets from their field — which is two thirds of the size once the server
// has compressed it, and which `src/fly/airports.js` can read a column and a
// field at a time instead of in one piece. The format is described there,
// beside the code that reads it.
//
// The file is made, not kept: it is in .gitignore, like the flight model's
// wasm, and a checkout that has not been built simply serves index.json.
//
// It is written only if unpacking it gives back index.json exactly, value
// for value. If a rebuilt index ever holds something this cannot carry — a
// coordinate with six decimals, a name with a bar in it — the build stops
// here and says so, rather than shipping an index that is nearly right.
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { otherEnd, packRows } from '../src/fly/airports.js';

const e5 = (degrees) => Math.round(degrees * 1e5);
// A handful of rows have an end with half a position (BR-2809: a latitude and
// no longitude). The reader of the index already copes with those; the
// packed file has to say the same nothing.
const offset = (end, field) => (end === null ? null : e5(end) - e5(field));

/** Rows in the shape of index.json's `airports`, to the text of the packed file. */
export function packAirports(rows, source = '') {
  const surfaces = [];
  const c = {
    i: [], n: [], c: [], a: [], o: [], e: [], k: [],
    p: [], q: [], r: [], s: [], l: [], w: [], f: [], d: [], h: [], x: [],
  };
  let j = 0;
  for (const [ident, name, lat, lon, elevationFt, country, runways] of rows) {
    c.i.push(ident);
    c.n.push(name);
    c.c.push(country);
    c.a.push(e5(lat));
    c.o.push(e5(lon));
    c.e.push(elevationFt);
    c.k.push(runways.length);
    for (const [leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId, ...extras] of runways) {
      c.p.push(offset(leLat, lat));
      c.q.push(offset(leLon, lon));
      c.r.push(offset(heLat, lat));
      c.s.push(offset(heLon, lon));
      c.l.push(lengthFt);
      c.w.push(widthFt);
      if (!surfaces.includes(surface)) surfaces.push(surface);
      c.f.push(surfaces.indexOf(surface));
      c.d.push(leId);
      if (otherEnd(leId) !== heId) c.h.push(j, heId);
      // Threshold elevations (the third and fourth extra) against the field's.
      if (extras.length > 2 && extras[2] !== null) extras[2] -= elevationFt;
      if (extras.length > 3 && extras[3] !== null) extras[3] -= elevationFt;
      c.x.push(extras);
      j += 1;
    }
  }
  const columns = {
    source,
    surfaces,
    i: c.i.join('|'), n: c.n.join('|'), c: c.c.join('|'),
    a: c.a, o: c.o, e: c.e, k: c.k,
    p: c.p, q: c.q, r: c.r, s: c.s, l: c.l, w: c.w, f: c.f,
    d: c.d.join('|'), h: c.h, x: c.x,
  };
  // One column per line, and the whole still one JSON object.
  return `{"pack":1\n${Object.entries(columns)
    .map(([key, value]) => `,${JSON.stringify(key)}:${JSON.stringify(value)}`)
    .join('\n')}\n}`;
}

/** The first row that does not come back as it went in, or null. */
export function firstDifference(rows, text) {
  let i = 0;
  for (const row of packRows(text)) {
    if (!row) continue;
    if (JSON.stringify(row) !== JSON.stringify(rows[i])) return { at: i, want: rows[i], got: row };
    i += 1;
  }
  return i === rows.length ? null : { at: i, want: rows[i] ?? null, got: null };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const from = new URL('../public/airports/index.json', import.meta.url);
  const to = new URL('../public/airports/index.pack.json', import.meta.url);
  const plain = readFileSync(from);
  const { source, airports } = JSON.parse(plain);
  const text = packAirports(airports, source);
  let wrong;
  try {
    wrong = firstDifference(airports, text);
  } catch (error) {
    wrong = { at: -1, want: null, got: String(error) };
  }
  if (wrong) {
    // A stale packed file beside a newer index would be served in its place.
    rmSync(to, { force: true });
    console.error(`airports: het ingepakte bestand geeft index.json niet terug (rij ${wrong.at})`);
    console.error(`  verwacht ${JSON.stringify(wrong.want)}`);
    console.error(`  gekregen ${JSON.stringify(wrong.got)}`);
    process.exit(1);
  }
  writeFileSync(to, text);
  const kB = (bytes) => `${Math.round(bytes / 1024)} kB`;
  console.log(`airports/index.pack.json: ${airports.length} velden, ${kB(Buffer.byteLength(text))} (gzip ${kB(gzipSync(text).length)})`
    + ` — index.json ${kB(plain.length)} (gzip ${kB(gzipSync(plain).length)})`);
}
