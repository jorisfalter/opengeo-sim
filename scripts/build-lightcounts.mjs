#!/usr/bin/env node
// How many light aircraft really fly at a field, where somebody counts them.
//
//   node scripts/build-lightcounts.mjs              # one download, kept in data/taf/
//   node scripts/build-lightcounts.mjs --refresh    # fetch it again
//
// The FAA's Terminal Area Forecast (taf.faa.gov, a work of the United States
// government and so in the public domain) has, for each of some 3,300 American
// airports and each year, the movements by kind — air carrier, air taxi,
// general aviation itinerant and local, military — and the aircraft based
// there by kind. `movements.js` had one figure for every field of a kind in
// the world, 10, 24 or 40 light movements a day; Van Nuys has nine hundred.
//
// Writes public/airports/lightcounts.json:
//
//   { source, year, fields, airports: { KVNY: [809, 94, 45, 39], ... } }
//
// per field the general aviation movements a day, the air-taxi movements a
// day (business jets on charter at Teterboro, the regional airlines at a hub:
// movements.js decides which by what the route table already flies there),
// and the jets among the aeroplanes based there in per cent, -1 where too few
// are based to say; and how many of the general aviation movements, in per
// cent, are local: flown by somebody who stays within sight of the field,
// which is circuits. The tower counts each touch-and-go as two.
//
// No dependency does the reading: the download is a zip of spreadsheets, a
// spreadsheet is a zip of XML, and both are read here with zlib.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

const URL_ = 'https://taf.faa.gov/Downloads/APO100_TAF_Final_2025.zip';
// The last year that was counted rather than forecast in that edition (its
// `scenario` column says which is which; a later year is taken if it has one).
const FROM_YEAR = 2024;
const KEPT = 'data/taf/APO100_TAF_Final_2025.zip';
// A field this far from where the index has its namesake is another field.
const SAME_KM = 5;
// Fewer aeroplanes based than this say nothing about the share of jets.
const LEAST_BASED = 5;

/** The files of a zip archive, by name, inflated when asked for. */
function unzip(buffer) {
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('not a zip archive');
  const files = new Map();
  let at = buffer.readUInt32LE(end + 16);
  for (let left = buffer.readUInt16LE(end + 10); left > 0; left -= 1) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) throw new Error('zip directory is damaged');
    const method = buffer.readUInt16LE(at + 10);
    const packed = buffer.readUInt32LE(at + 20);
    const [nameLength, extraLength, commentLength] = [28, 30, 32].map((o) => buffer.readUInt16LE(at + o));
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLength);
    files.set(name, () => {
      const from = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
      const data = buffer.subarray(from, from + packed);
      return method === 0 ? data : inflateRawSync(data);
    });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

const plain = (text) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const column = (ref) => [...ref.match(/^[A-Z]+/)[0]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** The first sheet of a spreadsheet as objects, keyed by its header row. */
function* sheet(xlsx) {
  const files = unzip(xlsx);
  const text = (name) => files.get(name)?.().toString('utf8').replace(/<(\/?)x:/g, '<$1') ?? '';
  const shared = [...text('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map((m) => plain([...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((t) => t[1]).join('')));
  let header = null;
  for (const [, row] of text('xl/worksheets/sheet1.xml').matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = [];
    for (const [, ref, attrs, body] of row.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      if (body === undefined) continue;
      const v = body.match(/<v>([^<]*)<\/v>/);
      const t = body.match(/<t[^>]*>([^<]*)<\/t>/);
      cells[column(ref)] = v ? (/t="s"/.test(attrs) ? shared[Number(v[1])] : v[1]) : plain(t?.[1] ?? '');
    }
    if (!header) { header = cells.map((name) => String(name).trim().toLowerCase()); continue; }
    yield Object.fromEntries(header.map((name, i) => [name, String(cells[i] ?? '').trim()]));
  }
}

async function download() {
  if (existsSync(KEPT) && !process.argv.includes('--refresh')) return readFileSync(KEPT);
  const res = await fetch(URL_, { headers: { 'User-Agent': 'opengeo-sim build script' } });
  if (!res.ok) throw new Error(`${URL_}: HTTP ${res.status}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  mkdirSync('data/taf', { recursive: true });
  writeFileSync(KEPT, buffer);
  return buffer;
}

const taf = unzip(await download());
const book = (name) => sheet(taf.get(`${name}.xlsx`)());

// 45-28-13.7000N
const degrees = (text) => {
  const m = /^(\d+)-(\d+)-([\d.]+)([NSEW])$/.exec(text);
  if (!m) return NaN;
  const value = Number(m[1]) + Number(m[2]) / 60 + Number(m[3]) / 3600;
  return /[SW]/.test(m[4]) ? -value : value;
};

/** Per field, the counted row of the latest year: `pick` makes of it what is kept. */
function latest(name, pick) {
  const out = new Map();
  for (const row of book(name)) {
    const year = Number(row.ayear);
    if (row.scenario !== '0' || year < FROM_YEAR || year < (out.get(row.locid)?.year ?? 0)) continue;
    out.set(row.locid, { year, ...pick(row) });
  }
  return out;
}
const operations = latest('AirportsOperations', (r) => ({ ga: Number(r.itn_ga) + Number(r.loc_ga), local: Number(r.loc_ga), taxi: Number(r.itn_at) }));
const based = latest('BasedAircraft', (r) => ({ jet: Number(r.jet), all: Number(r.single) + Number(r.multi) + Number(r.jet) }));

const index = JSON.parse(readFileSync('public/airports/index.json', 'utf8')).airports;
const byIdent = new Map(index.map((row) => [row[0], row]));
const american = index.filter((row) => ['US', 'PR', 'VI', 'GU', 'MP', 'AS'].includes(row[5]));
const km = (lat, lon, row) => Math.hypot(lat - row[2], (lon - row[3]) * Math.cos((lat * Math.PI) / 180)) * 111.2;

const airports = {};
const seen = { listed: 0, counted: 0, byCode: 0, byPlace: 0, missing: 0 };
let year = 0;
const keep = (field, row, count) => {
  const home = based.get(row.locid);
  airports[field[0]] = [
    Math.round(count.ga / 365), Math.round(count.taxi / 365),
    home && home.all >= LEAST_BASED ? Math.round((100 * home.jet) / home.all) : -1,
    count.ga > 0 ? Math.round((100 * count.local) / count.ga) : 0,
  ];
  year = Math.max(year, count.year);
};
const elsewhere = [];
for (const row of book('Airports')) {
  seen.listed += 1;
  const count = operations.get(row.locid);
  if (!count) continue;
  seen.counted += 1;
  const [lat, lon] = [degrees(row.latitude), degrees(row.longitude)];
  // The index has OurAirports' idents: the ICAO code where there is one,
  // which in the forty-eight states is K and the FAA's three letters, and
  // the FAA's own code where there is none. Whichever it is, it has to be
  // where the FAA says this airport is.
  const field = ['K', '', 'PA', 'PH', 'P', 'TJ', 'TI'].map((prefix) => byIdent.get(prefix + row.locid)).find((f) => f && km(lat, lon, f) < SAME_KM);
  if (field) { seen.byCode += 1; keep(field, row, count); } else elsewhere.push({ row, count, lat, lon });
}
// A code the index has under another name: the field that is there, unless
// that one has been found by its own code already.
for (const { row, count, lat, lon } of elsewhere) {
  const [, field] = american.map((f) => [km(lat, lon, f), f]).filter(([d]) => d < 1.5).sort((a, b) => a[0] - b[0])[0] ?? [];
  if (field && !airports[field[0]]) { seen.byPlace += 1; keep(field, row, count); } else seen.missing += 1;
}

const sorted = Object.fromEntries(Object.entries(airports).sort(([a], [b]) => (a < b ? -1 : 1)));
const text = `${JSON.stringify({
  source: 'FAA Terminal Area Forecast (taf.faa.gov), public domain',
  year,
  fields: ['general aviation movements a day', 'air taxi movements a day', 'jets among the based aeroplanes in per cent, -1 unknown',
    'of the general aviation movements, those that stay at the field (circuits) in per cent'],
  airports: sorted,
}).replace(/\],"/g, '],\n"')}\n`;
writeFileSync('public/airports/lightcounts.json', text);
console.log(`${seen.listed} airports listed, ${seen.counted} counted in ${year}; ${seen.byCode} found by their code, ${seen.byPlace} by their place, ${seen.missing} not in the index`);
console.log(`public/airports/lightcounts.json: ${Object.keys(sorted).length} fields, ${Math.round(text.length / 1024)} kB`);
