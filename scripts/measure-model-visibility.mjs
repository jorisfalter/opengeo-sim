#!/usr/bin/env node
// How good is a forecast model's visibility, against what observers report?
//
//   node scripts/measure-model-visibility.mjs            400 stations
//   node scripts/measure-model-visibility.mjs 600 world  600 outside Europe and North America
//
// Wherever no METAR station is within 55 km the weather on the glass is
// Open-Meteo's, visibility included (src/fly/weather.js). This asks both
// sources about the same aerodromes at the same minute and prints how often
// they agree, and what `MODEL_VIS_FLOOR_M` does to the difference. It is a
// measurement and not a test: the answer changes with the hour and the
// season, and it needs the network.
//
// Read gently. One file from aviationweather.gov (every current METAR,
// 240 kB), then Open-Meteo forty places a request with a pause between.
// It also counts, from the airport index, how many fields have no station in
// the box at this moment, which is how many fields this is about.
import { gunzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import { MODEL_VIS_FLOOR_M } from '../src/fly/weather.js';

const WANT = Number(process.argv[2]) || 400;
const REST_OF_WORLD = process.argv[3] === 'world';
const CACHE = 'https://aviationweather.gov/data/cache/metars.cache.csv.gz';
const MODEL = 'https://api.open-meteo.com/v1/forecast';
const AGENT = { headers: { 'User-Agent': 'opengeo-sim measure-model-visibility' } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const answer = await fetch(CACHE, AGENT);
if (!answer.ok) throw new Error(`METAR cache: HTTP ${answer.status}`);
const lines = gunzipSync(Buffer.from(await answer.arrayBuffer())).toString('utf8').split('\n');
// The raw report is the first column and is quoted; nothing after it is.
const stations = [];
for (const line of lines.slice(1)) {
  const cells = line.replace(/^"(?:[^"]|"")*"/, '').split(',');
  const [, id, , lat, lon, , , , , , visib] = cells;
  if (!id || lat === '' || lon === '' || !visib) continue;
  const miles = Number.parseFloat(visib);
  if (!Number.isFinite(miles) || Math.abs(Number(lat)) > 89) continue;
  stations.push({
    id, lat: Number(lat), lon: Number(lon),
    // "6+" and "10+" are floors, as in weather.js.
    seen: visib.includes('+') ? 40000 : miles * 1609.34,
  });
}

// Which fields have a station in the box the simulator searches.
const index = JSON.parse(await readFile(new URL('../public/airports/index.json', import.meta.url), 'utf8'));
const cell = new Map();
for (const s of stations) {
  const key = `${Math.floor(s.lat)},${Math.floor(s.lon)}`;
  if (!cell.has(key)) cell.set(key, []);
  cell.get(key).push(s);
}
const hasStation = (lat, lon) => {
  for (let i = Math.floor(lat - 0.55); i <= Math.floor(lat + 0.55); i += 1) {
    for (let j = Math.floor(lon - 0.77); j <= Math.floor(lon + 0.77); j += 1) {
      for (const s of cell.get(`${i},${j}`) ?? []) {
        if (Math.abs(s.lat - lat) <= 0.55 && Math.abs(s.lon - lon) <= 0.77) return true;
      }
    }
  }
  return false;
};
const regionOf = (country, lat, lon) =>
  country === 'US' ? 'United States'
    : lat > 35 && lat < 70 && lon > -11 && lon < 32 ? 'Europe'
      : lat > -35 && lat < 37 && lon > -18 && lon < 52 ? 'Africa'
        : lat < 13 && lon > -82 && lon < -34 ? 'South America'
          : lat < 0 && lon > 110 ? 'Oceania'
            : lon > 32 ? 'Asia' : 'other Americas';
const regions = new Map();
for (const [, , lat, lon, , country, runways] of index.airports) {
  if (!runways.some((r) => r[4] >= 4600)) continue;
  const name = regionOf(country, lat, lon);
  const tally = regions.get(name) ?? { fields: 0, model: 0 };
  tally.fields += 1;
  if (!hasStation(lat, lon)) tally.model += 1;
  regions.set(name, tally);
}
console.log(`${stations.length} stations reporting a visibility now.`);
console.log('Fields with a runway of 4,600 ft or more whose weather is the model:');
for (const [name, t] of regions) {
  console.log(`  ${name.padEnd(15)} ${String(t.model).padStart(5)} of ${String(t.fields).padStart(5)}  ${Math.round((100 * t.model) / t.fields)} %`);
}

// A sample that is the same on every run of the same hour.
let seed = 36;
const random = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const pool = stations.filter((s) =>
  REST_OF_WORLD
    ? !(s.lat > 35 && s.lat < 72 && s.lon > -11 && s.lon < 40) && !(s.lat > 24 && s.lon < -52)
    : !s.id.startsWith('K'));
for (let i = pool.length - 1; i > 0; i -= 1) {
  const j = Math.floor(random() * (i + 1));
  [pool[i], pool[j]] = [pool[j], pool[i]];
}
const sample = pool.slice(0, WANT);

const pairs = [];
for (let i = 0; i < sample.length; i += 40) {
  const batch = sample.slice(i, i + 40);
  const url = `${MODEL}?latitude=${batch.map((s) => s.lat.toFixed(3)).join(',')}`
    + `&longitude=${batch.map((s) => s.lon.toFixed(3)).join(',')}&current=visibility`;
  let rows = null;
  for (let attempt = 0; attempt < 4 && !rows; attempt += 1) {
    try {
      const response = await fetch(url, AGENT);
      if (response.ok) rows = await response.json();
    } catch { /* asked again below */ }
    if (!rows) await sleep(30000 * (attempt + 1));
  }
  if (!rows) throw new Error('Open-Meteo did not answer; try again later');
  [rows].flat().forEach((row, k) => {
    const model = row?.current?.visibility;
    if (typeof model === 'number') pairs.push({ seen: batch[k].seen, model });
  });
  await sleep(6000);
}

const count = (test) => pairs.filter(test).length;
const low = pairs.filter((p) => p.model < 5000).map((p) => p.seen).sort((a, b) => a - b);
console.log(`\n${pairs.length} aerodromes asked of both, ${REST_OF_WORLD ? 'outside Europe and North America' : 'outside the contiguous US'}.`);
console.log(`Model under 5 km at ${low.length}: observed 10 km or more at ${low.filter((v) => v >= 10000).length},`
  + ` under 1 km at ${low.filter((v) => v < 1000).length}, median ${Math.round(low[low.length >> 1] ?? 0)} m.`);
console.log(`Model under 1 km at ${count((p) => p.model < 1000)}: observed under 1 km at ${count((p) => p.model < 1000 && p.seen < 1000)}.`);
// The error in the thing that is drawn: sky.js turns a visibility into mist
// as 1 - v / 14 km.
const mist = (v) => Math.min(1, Math.max(0, 1 - v / 14000));
const error = (floor) =>
  pairs.reduce((sum, p) => sum + Math.abs(mist(Math.max(p.model, floor)) - mist(p.seen)), 0) / pairs.length;
console.log(`Mean error in mist: ${error(0).toFixed(3)} as the model says it, ${error(MODEL_VIS_FLOOR_M).toFixed(3)} with the floor at ${MODEL_VIS_FLOOR_M} m.`);
console.log(`Shown under 5 km while 10 km or more is observed: ${count((p) => p.model < 5000 && p.seen >= 10000)} without the floor, `
  + `${count((p) => Math.max(p.model, MODEL_VIS_FLOOR_M) < 5000 && p.seen >= 10000)} with it.`);
console.log(`Observed under 1 km and no longer shown under 5 km: ${count((p) => p.model < 5000 && p.seen < 1000 && MODEL_VIS_FLOOR_M >= 5000)}.`);
