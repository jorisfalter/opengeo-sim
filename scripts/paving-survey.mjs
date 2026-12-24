#!/usr/bin/env node
// How many airports get real pavement: thirty of them, drawn at random from
// the index, five per continent — two large, two medium, one small — with a
// fixed seed so the same thirty come out every time.
//
//   node scripts/paving-survey.mjs            # the table
//   node scripts/paving-survey.mjs --json     # the same, as JSON
//   node scripts/paving-survey.mjs --seed 7   # another thirty
//
// "Before" is what the simulator drew until on-demand paving existed: a
// baked file in public/fly/paving/, or a surveyed field with its own slabs,
// and nothing anywhere else. "After" is what osmpaving.js draws: the baked
// file, else OpenStreetMap's answer to the same question, plus the index's
// hard runways wherever OpenStreetMap does not have them.
//
// The Overpass answers are cached in data/paving-survey/ (not committed), and
// asked one at a time with a pause between, so a second run costs no server
// anything.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { cachedOverpass } from './overpass.mjs';
import {
  covered,
  drawnRunways,
  pavingBox,
  pavingGrade,
  paved,
  pavingQuery,
  surfacesFromOverpass,
  withDrawnRunways,
  worthAsking,
} from '../src/fly/osmpaving.js';

const args = process.argv.slice(2);
const seedAt = args.indexOf('--seed');
const SEED = seedAt >= 0 ? Number(args[seedAt + 1]) : 2026;
const FT = 0.3048;

const raw = JSON.parse(readFileSync(resolve('public/airports/index.json'), 'utf8'));
const airports = raw.airports.map(([ident, name, lat, lon, elevationFt, country, runways]) => ({
  ident, name, lat, lon, elevationFt, country,
  runways: runways.map(([leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId, leDisp, heDisp]) => ({
    leLat, leLon, heLat, heLon, lengthFt, widthFt, surface, leId, heId,
    leDisplacedFt: leDisp ?? 0, heDisplacedFt: heDisp ?? 0,
  })),
}));

// Continents by box, which is crude at the edges and fine for sampling.
function continent({ lat, lon }) {
  if (lon < -30) return lat > 12 ? 'North America' : 'South America';
  if ((lon >= 110 && lat < -10) || ((lon < -150 || lon > 165) && lat < 30)) return 'Oceania';
  if (lon >= -30 && lon < 45 && lat >= 36) return 'Europe';
  if (lon >= -20 && lon < 52 && lat < 36 && !(lon > 34 && lat > 12)) return 'Africa';
  return 'Asia';
}

const longestHard = (a) => Math.max(0, ...a.runways.filter(paved).map((r) => r.lengthFt * FT));
function size(a) {
  const hard = longestHard(a);
  if (hard >= 2500) return 'large';
  if (hard >= 1200) return 'medium';
  return 'small';
}

function mulberry(seed) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
const random = mulberry(SEED);

const WANT = { large: 2, medium: 2, small: 1 };
const CONTINENTS = ['Europe', 'Africa', 'Asia', 'North America', 'South America', 'Oceania'];
const chosen = [];
for (const where of CONTINENTS) {
  for (const [kind, n] of Object.entries(WANT)) {
    const pool = airports.filter((a) => a.runways.length && continent(a) === where && size(a) === kind);
    for (let i = 0; i < n && pool.length; i += 1) {
      chosen.push({ airport: pool.splice(Math.floor(random() * pool.length), 1)[0], where, kind });
    }
  }
}

const surveyed = (ident) => existsSync(resolve(`public/fly/${ident.toLowerCase()}.json`));
const bakedFile = (ident) => resolve(`public/fly/paving/${ident.toUpperCase()}.json`);

const rows = [];
for (const [i, { airport, where, kind }] of chosen.entries()) {
  const icao = airport.ident.toUpperCase();
  const hard = airport.runways.filter(paved).length;
  let before = 'none';
  let osm = null;
  let source;
  if (surveyed(icao)) {
    before = 'surveyed';
    source = 'surveyed';
  } else if (existsSync(bakedFile(icao))) {
    osm = JSON.parse(readFileSync(bakedFile(icao), 'utf8')).surfaces;
    before = pavingGrade(osm);
    source = 'baked';
  } else if (worthAsking(airport)) {
    const box = pavingBox(airport);
    const path = `data/paving-survey/${icao}.overpass.json`;
    if (i && !existsSync(path)) await new Promise((done) => setTimeout(done, 3000));
    try {
      const data = await cachedOverpass(pavingQuery(box), path, false, { allowEmpty: true });
      osm = surfacesFromOverpass(data, airport);
      source = 'overpass';
    } catch (error) {
      source = `failed: ${error.message}`;
    }
  } else {
    osm = [];
    source = 'skipped';
  }
  const after = before === 'surveyed' ? 'surveyed' : pavingGrade(withDrawnRunways(osm ?? [], airport));
  const drawable = drawnRunways(airport);
  const fromOsm = drawable.filter((rw) => covered(rw, osm ?? [])).length;
  // Whether the index line lies on OpenStreetMap's runway — by geometry
  // alone, the name taken away — which is how far the drawn runway can be
  // trusted where it is all there is.
  const onLine = drawable.filter((rw) => covered({ ...rw, ref: null }, osm ?? [])).length;
  const count = (k) => (osm ?? []).filter((s) => s.kind === k).length;
  rows.push({
    icao, name: airport.name, country: airport.country, where, kind,
    hardRunways: hard,
    drawable: drawable.length,
    osmRunwaysCoveringIndex: fromOsm,
    indexOnly: drawable.length - fromOsm,
    indexOnOsmLine: onLine,
    osm: osm ? { runway: count('runway'), taxiway: count('taxiway') + count('taxilane'), apron: count('apron') } : null,
    source, before, after,
  });
}

if (args.includes('--json')) {
  console.log(JSON.stringify({ seed: SEED, rows }, null, 2));
} else {
  console.log(`seed ${SEED}, ${rows.length} airports\n`);
  console.log('icao     cc  continent      size   paved  osm rwy/twy/apron  index-only  before  after');
  for (const r of rows) {
    const o = r.osm ? `${r.osm.runway}/${r.osm.taxiway}/${r.osm.apron}` : '-';
    console.log(`${r.icao.padEnd(8)} ${String(r.country).padEnd(3)} ${r.where.padEnd(14)} ${r.kind.padEnd(7)} `
      + `${String(r.hardRunways).padStart(4)}  ${o.padEnd(16)} ${String(r.indexOnly).padStart(10)}  `
      + `${r.before.padEnd(7)} ${r.after}`);
  }
  const tally = (key) => rows.reduce((t, r) => ({ ...t, [r[key]]: (t[r[key]] ?? 0) + 1 }), {});
  console.log('\nbefore', tally('before'));
  console.log('after ', tally('after'));
  const good = (g) => g === 'full' || g === 'mixed' || g === 'surveyed';
  console.log(`good pavement (OSM runways + taxiways/aprons, or surveyed; mixed counts): `
    + `before ${rows.filter((r) => good(r.before)).length}/${rows.length}, `
    + `after ${rows.filter((r) => good(r.after)).length}/${rows.length}`);
  const lines = rows.filter((r) => r.osm?.runway);
  const drawableThere = lines.reduce((n, r) => n + r.osmRunwaysCoveringIndex, 0);
  const onThere = lines.reduce((n, r) => n + r.indexOnOsmLine, 0);
  console.log(`index runway lines lying on OSM's runway (within 80 m at 1/4, 1/2, 3/4): ${onThere}/${drawableThere}`);
  const any = (g) => g !== 'none';
  console.log(`any drawn runway or pavement: before ${rows.filter((r) => any(r.before)).length}/${rows.length}, `
    + `after ${rows.filter((r) => any(r.after)).length}/${rows.length}`);
}
