// How much of the world's light flying is on the ground right now, by
// src/fly/vfr.js: every weather station that is an airfield in the index,
// with the report it has this minute.
//
//   node scripts/measure-vfr.mjs <metars.cache.csv.gz>
//   node scripts/measure-vfr.mjs --live     one download of 250 kB, kept in data/vfr/ (not in git)
//
// The file is aviationweather.gov's cache of every current METAR
// (https://aviationweather.gov/data/cache/metars.cache.csv.gz, public domain,
// rewritten every minute; one request is the whole world). The same service
// the page asks, so what is counted here is what a visitor would be shown.
//
// And, without any weather, how much of the light aircraft's day
// (movements.js, `DAY.light`) falls after dark at the world's fields in June
// and in December.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { DAY } from '../src/fly/movements.js';
import { sunPosition } from '../src/fly/sun.js';
import { flightCategory, lightFlying } from '../src/fly/vfr.js';

const URL_ = 'https://aviationweather.gov/data/cache/metars.cache.csv.gz';
let path = process.argv[2];
if (path === '--live') {
  path = 'data/vfr/metars.cache.csv.gz';
  if (!existsSync(path)) {
    mkdirSync('data/vfr', { recursive: true });
    const answer = await fetch(URL_, { headers: { 'User-Agent': 'opengeo-sim measure-vfr' } });
    if (!answer.ok) throw new Error(`${URL_}: ${answer.status}`);
    writeFileSync(path, Buffer.from(await answer.arrayBuffer()));
  }
}
if (!path) { console.error('usage: node scripts/measure-vfr.mjs <metars.cache.csv.gz> | --live'); process.exit(2); }

// The index as it is on disk: [ident, name, lat, lon, elevation, country, runways].
const index = JSON.parse(readFileSync('public/airports/index.json', 'utf8'));
const rows = index.airports ?? index;
const fields = new Map();
for (const [ident, , lat, lon, , country, runways] of rows) {
  if (!runways?.length) continue;
  fields.set(ident, { ident, lat, lon, country, runways: runways.map((r) => ({ lengthFt: r[4], surface: r[6], lighted: r[13] === 1 })) });
}

const pct = (n, of) => `${of ? ((100 * n) / of).toFixed(1) : '0'} %`;

// --- The weather ------------------------------------------------------------
const lines = gunzipSync(readFileSync(path)).toString('utf8').split('\n');
const head = lines.findIndex((l) => l.startsWith('raw_text,'));
const names = lines[head].split(',');
const col = (name, nth = 0) => names.reduce((found, n, i) => (n === name ? [...found, i] : found), [])[nth] - 1;
const [ID, TIME, WDIR, WSPD, GUST, VIS, WX, VV] = ['station_id', 'observation_time', 'wind_dir_degrees', 'wind_speed_kt', 'wind_gust_kt', 'visibility_statute_mi', 'wx_string', 'vert_vis_ft'].map((n) => col(n));
const num = (text) => (text === '' || text === undefined || !Number.isFinite(Number(text)) ? null : Number(text));
const tally = { day: 0, VFR: 0, MVFR: 0, IFR: 0, LIFR: 0, none: 0, some: 0, half: 0, all: 0, wind: 0, jetsDown: 0 };
let stations = 0;
let newest = 0;
for (const line of lines.slice(head + 1)) {
  if (!line.startsWith('"')) continue;
  // The raw report is quoted and holds no quote; nothing after it has a comma in it.
  const cells = line.slice(line.indexOf('",') + 2).split(',');
  const field = fields.get(cells[ID]);
  if (!field) continue;
  stations += 1;
  const when = Date.parse(cells[TIME]);
  newest = Math.max(newest, when || 0);
  const clouds = [0, 1, 2, 3].map((k) => ({ cover: cells[col('sky_cover', k)], baseFt: num(cells[col('cloud_base_ft_agl', k)]) }))
    .filter((c) => c.cover && c.baseFt !== null);
  if (num(cells[VV]) !== null) clouds.push({ cover: 'OVX', baseFt: num(cells[VV]) });
  const vis = cells[VIS] ? parseFloat(cells[VIS]) * 1609.34 * (cells[VIS].includes('+') ? 1.0001 : 1) : null;
  const report = { source: 'metar', windDeg: num(cells[WDIR]), windKt: num(cells[WSPD]) ?? 0, gustKt: num(cells[GUST]), visM: vis, cloudsFt: clouds, wx: cells[WX] ?? '' };
  const sun = sunPosition(when, field.lat, field.lon).elevationDeg;
  if (!(sun > 0)) continue;
  tally.day += 1;
  tally[flightCategory(report)] += 1;
  const { piston, jet } = lightFlying(report, field, sun);
  tally[piston === 0 ? 'none' : piston <= 0.1 ? 'some' : piston < 1 ? 'half' : 'all'] += 1;
  if (flightCategory(report) === 'VFR' && piston < 1) tally.wind += 1;
  if (jet < 1) tally.jetsDown += 1;
}
console.log(`${stations} airfields of the index have a weather station; newest report ${new Date(newest).toISOString()}`);
console.log(`${tally.day} of them are in daylight. There:`);
for (const k of ['VFR', 'MVFR', 'IFR', 'LIFR']) console.log(`   ${k.padEnd(5)} ${String(tally[k]).padStart(5)}  ${pct(tally[k], tally.day)}`);
console.log(`Piston aircraft: all fly at ${tally.all} (${pct(tally.all, tally.day)}), fewer at ${tally.half} (${pct(tally.half, tally.day)}), a tenth at ${tally.some} (${pct(tally.some, tally.day)}), none at ${tally.none} (${pct(tally.none, tally.day)})`);
console.log(`   of those, in visual weather but with too much wind or a storm: ${tally.wind}`);
console.log(`Business jets held or kept down at ${tally.jetsDown} (${pct(tally.jetsDown, tally.day)})`);
console.log('Before vfr.js: all of them flew at every one.');

// --- The dark ---------------------------------------------------------------
console.log('\nThe light aircraft\'s day that falls after the end of civil twilight (it was all flown):');
for (const [label, date] of [['21 June', Date.UTC(2026, 5, 21)], ['30 December', Date.UTC(2026, 11, 30)]]) {
  let dark = 0; let kept = 0; let n = 0; let half = 0;
  for (const field of fields.values()) {
    let lost = 0; let left = 0;
    for (let h = 0; h < 24; h += 0.5) {
      // Half an hour of the day by the sun at this field, and where the sun is in the middle of it.
      const share = DAY.light[Math.floor(h)] / 2;
      if (!share) continue;
      const sun = sunPosition(date + (h + 0.25 - field.lon / 15) * 3600000, field.lat, field.lon).elevationDeg;
      const { piston } = lightFlying(null, field, sun);
      lost += share * (sun < -6 ? 1 : 0);
      left += share * piston;
    }
    n += 1; dark += lost; kept += left;
    if (lost > 0.1) half += 1;
  }
  console.log(`   ${label.padEnd(12)} ${pct(dark, n)} of all movements, more than a tenth of the day at ${half} of ${n} fields (${pct(half, n)}); now flown: ${pct(kept, n)} of the day`);
}
