#!/usr/bin/env node
// What to dial for a field's tower, ground, approach and departure.
//
//   node scripts/build-frequencies.mjs
//
// OurAirports' airport-frequencies.csv, public domain like the airfield index
// (scripts/build-airport-index.mjs). Out comes public/airports/frequencies.json:
// ident -> [tower, ground, approach, departure], 0 for one it does not have.
import { writeFile } from 'node:fs/promises';

const res = await fetch('https://davidmegginson.github.io/ourairports-data/airport-frequencies.csv');
if (!res.ok) throw new Error(`HTTP ${res.status}`);
const out = {};
for (const line of (await res.text()).split('\n').slice(1)) {
  const m = line.match(/^\d+,\d+,"([^"]+)","([^"]*)",(?:"((?:[^"]|"")*)")?,([\d.]+)/);
  if (!m) continue;
  const [, ident, type, words = '', mhz] = m;
  const f = Number(mhz);
  // The civil band; the rest is military or a slip of the keyboard.
  if (!(f >= 118 && f < 137)) continue;
  const slot = { TWR: 0, GND: 1, APP: 2, ARR: 2, 'A/D': 2, DEP: 3 }[type];
  if (slot === undefined) continue;
  const row = (out[ident] ??= [0, 0, 0, 0]);
  row[slot] ||= f;
  if (type === 'A/D' && /dep/i.test(words)) row[3] ||= f;
}
for (const [ident, row] of Object.entries(out)) if (!row[0]) delete out[ident];
const text = JSON.stringify({ source: 'OurAirports (ourairports.com), public domain', fields: ['tower', 'ground', 'approach', 'departure'], airports: out });
await writeFile(new URL('../public/airports/frequencies.json', import.meta.url), text);
console.log(`${Object.keys(out).length} fields, ${Math.round(text.length / 1024)} kB`);
