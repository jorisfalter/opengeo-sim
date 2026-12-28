#!/usr/bin/env node
// The radio beacons a route is flown along: public/airports/navaids.json.
//
//   node scripts/build-navaids.mjs
//
// VORs and VORTACs from OurAirports (public domain). No NDBs: there are three
// times as many, most of them at a runway and not on a way to anywhere.
import { writeFile } from 'node:fs/promises';

const URL_ = 'https://davidmegginson.github.io/ourairports-data/navaids.csv';
const reply = await fetch(URL_, { headers: { 'User-Agent': 'opengeo-sim/1.0' } });
if (!reply.ok) throw new Error(`${URL_}: ${reply.status}`);
const text = await reply.text();

function* rows(csv) {
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < csv.length; i += 1) {
    const c = csv[i];
    if (quoted) {
      if (c === '"' && csv[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') {
      row.push(cell.replace(/\r$/, ''));
      yield row;
      row = [];
      cell = '';
    } else cell += c;
  }
  if (row.length) yield [...row, cell];
}

const all = rows(text);
const head = all.next().value;
const at = Object.fromEntries(head.map((name, i) => [name, i]));
const out = [];
for (const r of all) {
  if (!/^VOR/.test(r[at.type] ?? '')) continue;
  const lat = Number(r[at.latitude_deg]);
  const lon = Number(r[at.longitude_deg]);
  const mhz = Number(r[at.frequency_khz]) / 1000;
  if (!r[at.ident] || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180) || (lat === 0 && lon === 0)) continue;
  if (!(mhz >= 108 && mhz < 118)) continue;
  out.push([r[at.ident], r[at.name], +lat.toFixed(4), +lon.toFixed(4), +mhz.toFixed(2)]);
}
out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[2] - b[2]));
if (out.length < 3000) throw new Error(`only ${out.length} beacons: has the file changed?`);
await writeFile(new URL('../public/airports/navaids.json', import.meta.url), `${JSON.stringify({
  source: 'OurAirports (ourairports.com), public domain', at: new Date().toISOString().slice(0, 10),
  fields: ['ident', 'name', 'lat', 'lon', 'mhz'], navaids: out,
}).replace(/\],\[/g, '],\n[')}\n`);
console.log(`${out.length} beacons`);
