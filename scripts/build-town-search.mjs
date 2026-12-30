#!/usr/bin/env node
// The towns a visitor can type into the search box, in one file.
//
//   node scripts/build-town-search.mjs [<dir with the GeoNames files>]
//
// Reads the cells scripts/build-places.py wrote into public/places/ (GeoNames,
// CC BY 4.0) and writes public/places/search.json: every town of 15,000 and
// more. No download: the cells are the source. build-places.py empties the
// directory, so run this after it.
//
//   { towns: { "CH": { "Geneva": "Geneva;4620;615;53;Genf;Genève;Ginevra;Ginebra|Vernier;…" } } }
//
// A town is `name;lat;lon;size`, with the position in hundredths of a degree
// (a kilometre, which is plenty to ask "which airfields are near here"; the
// cells keep the third decimal for the map) and the size as ten times the
// logarithm of the population (45 is 32,000 people), which is all a search
// needs to put Paris before Paris, Texas.
//
// Whatever follows the size is what else the town is called. GeoNames files
// a town under one name, usually the English one, and people type their own:
// "den haag", "bruxelles", "genève", "москва" and "東京" all found nothing.
// The other names come from GeoNames too, and they are a 205 MB download, so
// they are only read when a directory is given that holds
//
//   cities5000.txt  alternateNamesV2.txt  countryInfo.txt
//
// (https://download.geonames.org/export/dump/). Without it the names that
// are in search.json already are carried over, so that writing the file
// again after build-places.py does not quietly lose them.
//
// Which names. All of them would be 4 MB. Kept are the names in the languages
// of the town's own country (the first three GeoNames lists for it) and in
// English; for a city of 100,000 the names its neighbours use ("Aken",
// "Mailand", "Nueva York"); and for a city of a million the other scripts as
// well. Names GeoNames marks as historic are left out, and so is a name that
// only adds words to one that is already there ("City of Brussels" says
// nothing "Brussels" does not).
//
// Measured over the cities of 100,000 and more, typing the name in the first
// language of the country where that is not the name GeoNames files it under
// (3,574 names): a field near the city in the first four rows for 4 % before
// and 90 % after, and the file went from 371 to 538 kB over the wire
// (docs/flight-view.md, "Found by what you call it yourself").
//
// Why by country and region, and text rather than rows: the names are what
// the file weighs and they do not compress, so everything else is kept out of
// their way. Sorted by population across the whole world it was 669 kB over
// the wire; like this, with the same towns, 469 kB, and 371 kB with the
// 10,000 towns of 10,000 to 15,000 people left out.
import { createReadStream } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';

import { foldTown } from '../src/fly/towns.js';

const MIN_PEOPLE = 15000;
// From how many people a city has a name abroad worth keeping, and in which
// languages: the Latin-script ones are cheap, a name in another script is
// eight to twenty bytes that do not compress.
const NEIGHBOURS = { people: 100000, languages: 'de fr es it nl pt pl'.split(' ') };
const WORLD = {
  people: 1000000,
  languages: 'ru uk tr sv da no nb fi cs hu el ro ca id ja zh ko ar he hi th fa'.split(' '),
};
const OWN_LANGUAGES = 3;
const dir = resolve('public/places');
const read = async (name) => JSON.parse(await readFile(resolve(dir, `${name}.json`), 'utf8'));
const source = process.argv[2] ? resolve(process.argv[2]) : null;
const lines = (name) => createInterface({ input: createReadStream(resolve(source, name)), crlfDelay: Infinity });

const rows = [];
for (const cell of await read('index')) {
  const { regions, places } = await read(cell);
  for (const [name, lat, lon, people, region, country] of places) {
    if (people < MIN_PEOPLE) continue;
    if (/[;|]/.test(name)) throw new Error(`"${name}" has a separator in it`);
    rows.push({ name, lat, lon, people, region: regions[region] ?? '', country, also: [] });
  }
}
const spot = (row) => [Math.round(row.lat * 100), Math.round(row.lon * 100)];

/**
 * Which of the names on offer are worth their bytes for a town: none the
 * town's own name already answers to, none twice, none with a digit or one of
 * the separators of the file in it.
 */
function worthKeeping(row, names) {
  const own = foldTown(row.name);
  const kept = [];
  for (const { name, english } of names) {
    const text = foldTown(name);
    if (text.length < 2 || name.length > 40 || /[\d;|,]/.test(name)) continue;
    if (text === own || text.startsWith(`${own} `) || (english && text.endsWith(` ${own}`))) continue;
    const same = kept.find((other) => other.text === text);
    if (same) {
      same.english &&= english;
      continue;
    }
    kept.push({ name, text, english });
  }
  // "City of Brussels" is typed by nobody. Words in front are only dropped in
  // English, though: a town is not searched by a later word, so with "Петербург"
  // there "Санкт-Петербург" would find nothing. "Roma" stays beside "Rom", though:
  // the one is a whole name to an Italian and the other to a German.
  return kept
    .filter((one) => !kept.some((other) => other !== one
      && (one.text.startsWith(`${other.text} `) || (one.english && one.text.endsWith(` ${other.text}`)))))
    .map((one) => one.name);
}

if (source) {
  // Which GeoNames record each town is. The cells do not keep the number, so
  // it is found again by name and country, and by position where a country
  // has the name twice.
  const byName = new Map();
  for (const row of rows) {
    const key = `${row.country}|${row.name}`;
    byName.set(key, [...(byName.get(key) ?? []), row]);
  }
  const byId = new Map();
  for await (const line of lines('cities5000.txt')) {
    const r = line.split('\t');
    const lat = Number(r[4]);
    const lon = Number(r[5]);
    const row = (byName.get(`${r[8]}|${r[1]}`) ?? [])
      .find((one) => Math.abs(one.lat - lat) < 0.002 && Math.abs(one.lon - lon) < 0.002);
    if (row) byId.set(r[0], row);
  }
  // GeoNames changes every day and the cells are from the day they were
  // built, so a town or two renamed or moved since is expected, and keeps
  // the names it had. Many is the wrong file.
  const lost = rows.length - new Set(byId.values()).size;
  if (lost > rows.length / 100) {
    throw new Error(`${lost} of ${rows.length} towns are not in cities5000.txt: `
      + 'is it the file build-places.py was run on?');
  }
  if (lost) console.log(`${lost} towns are not in this cities5000.txt and get no other names`);
  const spoken = new Map();
  for await (const line of lines('countryInfo.txt')) {
    if (line.startsWith('#')) continue;
    const r = line.split('\t');
    spoken.set(r[0], (r[15] ?? '').split(',').filter(Boolean).map((code) => code.split('-')[0]));
  }
  const offered = new Map();
  for await (const line of lines('alternateNamesV2.txt')) {
    // id, town, language, name, preferred, short, colloquial, historic.
    const r = line.split('\t');
    const row = byId.get(r[1]);
    if (!row || !r[2] || r[7] === '1') continue;
    const language = r[2];
    const wanted = language === 'en'
      || (spoken.get(row.country) ?? []).slice(0, OWN_LANGUAGES).includes(language)
      || (row.people >= NEIGHBOURS.people && NEIGHBOURS.languages.includes(language))
      || (row.people >= WORLD.people && WORLD.languages.includes(language));
    if (wanted) offered.set(row, [...(offered.get(row) ?? []), { name: r[3], english: language === 'en' }]);
  }
  for (const [row, names] of offered) row.also = worthKeeping(row, names);
} else {
  // No GeoNames files: keep the other names the file has now.
  let before = null;
  try {
    before = await read('search');
  } catch {
    console.log('no search.json yet, so no other names to carry over');
  }
  const had = new Map();
  for (const [country, regions] of Object.entries(before?.towns ?? {})) {
    for (const [region, raw] of Object.entries(regions)) {
      for (const town of raw.split('|')) {
        const [name, lat, lon, , ...also] = town.split(';');
        if (also.length) had.set(`${country}|${region}|${name}|${lat}|${lon}`, also);
      }
    }
  }
  for (const row of rows) {
    row.also = had.get(`${row.country}|${row.region}|${row.name}|${spot(row).join('|')}`) ?? [];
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
    [row.name, ...spot(row), Math.round(10 * Math.log10(row.people)), ...row.also].join(';'),
  );
}
for (const regions of Object.values(towns)) {
  for (const region of Object.keys(regions)) regions[region] = regions[region].join('|');
}
const text = JSON.stringify({
  source: `GeoNames cities5000 and alternateNamesV2 (CC BY 4.0), towns of ${MIN_PEOPLE.toLocaleString('en-US')} people and more`,
  towns,
});
await writeFile(resolve(dir, 'search.json'), text);
const also = rows.reduce((sum, row) => sum + row.also.length, 0);
console.log(`${rows.length} towns in ${Object.keys(towns).length} countries, ${also} other names for `
  + `${rows.filter((row) => row.also.length).length} of them, ${Math.round(Buffer.byteLength(text) / 1024)} kB`);
