#!/usr/bin/env node
// The towns a visitor can type into the search box, in one file.
//
//   node scripts/build-town-search.mjs
//
// Reads the cells scripts/build-places.py wrote into public/places/ (GeoNames,
// CC BY 4.0) and writes public/places/search.json: every town of 15,000 and
// more. No download: the cells are the source. build-places.py empties the
// directory, so run this after it.
//
//   { towns: { "CH": { "Grisons": "Chur;4685;953;45|Davos;…" } } }
//
// A town is `name;lat;lon;size`, with the position in hundredths of a degree
// (a kilometre, which is plenty to ask "which airfields are near here"; the
// cells keep the third decimal for the map) and the size as ten times the
// logarithm of the population (45 is 32,000 people), which is all a search
// needs to put Paris before Paris, Texas.
//
// Why by country and region, and text rather than rows: the names are what
// the file weighs and they do not compress, so everything else is kept out of
// their way. Sorted by population across the whole world it was 669 kB over
// the wire; like this, with the same towns, 469 kB, and 371 kB with the
// 10,000 towns of 10,000 to 15,000 people left out.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const MIN_PEOPLE = 15000;
const dir = resolve('public/places');
const read = async (name) => JSON.parse(await readFile(resolve(dir, `${name}.json`), 'utf8'));

const rows = [];
for (const cell of await read('index')) {
  const { regions, places } = await read(cell);
  for (const [name, lat, lon, people, region, country] of places) {
    if (people < MIN_PEOPLE) continue;
    if (/[;|]/.test(name)) throw new Error(`"${name}" has a separator in it`);
    rows.push({ name, lat, lon, people, region: regions[region] ?? '', country });
  }
}
// One order whatever order the cells were read in, so two builds write one file.
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
rows.sort((a, b) => byText(a.country, b.country) || byText(a.region, b.region)
  || b.people - a.people || byText(a.name, b.name) || a.lat - b.lat || a.lon - b.lon);

const towns = {};
for (const row of rows) {
  const regions = (towns[row.country] ??= {});
  (regions[row.region] ??= []).push(
    [row.name, Math.round(row.lat * 100), Math.round(row.lon * 100), Math.round(10 * Math.log10(row.people))].join(';'),
  );
}
for (const regions of Object.values(towns)) {
  for (const region of Object.keys(regions)) regions[region] = regions[region].join('|');
}
const text = JSON.stringify({
  source: `GeoNames cities5000 (CC BY 4.0), towns of ${MIN_PEOPLE.toLocaleString('en-US')} people and more`,
  towns,
});
await writeFile(resolve(dir, 'search.json'), text);
console.log(`${rows.length} towns in ${Object.keys(towns).length} countries, ${Math.round(Buffer.byteLength(text) / 1024)} kB`);
