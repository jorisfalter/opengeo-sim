#!/usr/bin/env node
// Does a field whose record has no elevation still lie at sea level?
//
//   node scripts/test-elevations.mjs
//
// OurAirports leaves the elevation blank at a thousand fields, the index
// writes a blank as 0, and the simulator believed it: the glide path to
// Dunhuang aimed 3,700 ft under the runway. public/airports/elevations.json
// (scripts/build-elevations.mjs) has the height of the ground at each of
// them, and airports.js reads it on the way in. Checked here, with the real
// index and without a network:
//
//   1. every field the index puts at 0 has a row, and the rows are heights
//      that exist on earth;
//   2. a field with a published elevation keeps it, row or no row;
//   3. where a zero field has both thresholds surveyed, the table agrees
//      with them — the one check of the terrain model this repository can
//      make by itself;
//   4. the approach, the thing a pilot sees it in: the threshold a glide
//      path aims at is at the field, and the datum main.js sets from it is
//      one it accepts;
//   5. the loader: with the file the fields are lifted, without it (a fork,
//      a dropped request) the index loads as it always did.
import { readFileSync } from 'node:fs';

import { fromIndexRow, useAirports } from '../src/fly/airports.js';
import { approachEnds, deviation } from '../src/fly/approach.js';

const read = (path) => JSON.parse(readFileSync(new URL(`../public/airports/${path}`, import.meta.url), 'utf8'));
const rows = read('index.json').airports;
const fixes = read('runwayfixes.json').fields;
const heights = read('elevations.json').fields;

let bad = 0;
const is = (what, got, want = true) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) bad += 1;
  console.log(`${ok ? 'ok  ' : 'FOUT'}  ${what}${ok ? '' : `: ${JSON.stringify(got)}, verwacht ${JSON.stringify(want)}`}`);
};

// 1. The table against the index.
const blank = rows.filter((row) => row[4] === 0).map((row) => row[0]);
const missing = blank.filter((ident) => !Number.isFinite(heights[ident]));
is(`${blank.length} velden zonder hoogte in de index, elk met een rij (anders: node scripts/build-elevations.mjs)`, missing.slice(0, 8), []);
const values = Object.values(heights);
is('elke rij is een heel aantal voet tussen de Dode Zee en La Rinconada',
  values.every((ft) => Number.isInteger(ft) && ft > -1400 && ft < 17000));
const above = (ft) => blank.filter((ident) => heights[ident] > ft).length;
console.log(`      waarvan ${above(300)} boven 300 ft en ${above(1000)} boven 1.000 ft`);
is('en dat is geen handvol: meer dan 500 liggen boven 300 ft', above(300) > 500);

// 2. A published elevation is never replaced.
const before = useAirports(rows, null, fixes).map((field) => field.elevationFt);
const after = useAirports(rows, null, fixes, heights);
const published = after.filter((field, i) => before[i] !== 0 && field.elevationFt !== before[i]);
is('een veld met een gepubliceerde hoogte houdt die', published.map((field) => field.ident), []);
const everywhere = Object.fromEntries(rows.map((row) => [row[0], 9999]));
is('  ook als de tabel er een rij voor heeft',
  fromIndexRow(rows.find((row) => row[0] === 'EHAM'), fixes, everywhere).elevationFt, -11);
is('  en een rij die geen getal is doet niets',
  fromIndexRow(['X', 'Nowhere', 1, 2, 0, 'ZZ', []], null, { X: null }).elevationFt, 0);
const lifted = after.filter((field, i) => before[i] === 0 && field.elevationFt !== 0).length;
is('de velden op 0 krijgen de hoogte van de grond', lifted > blank.length * 0.9);

// 3. Against the thresholds somebody did survey.
const FT_OFF = 150;
const surveyed = after
  .filter((field, i) => before[i] === 0 && field.runways[0]
    && Number.isFinite(field.runways[0].leElevationFt) && Number.isFinite(field.runways[0].heElevationFt))
  .map((field) => ({
    ident: field.ident,
    off: field.elevationFt - (field.runways[0].leElevationFt + field.runways[0].heElevationFt) / 2,
  }));
const offs = surveyed.map((entry) => Math.abs(entry.off)).sort((a, b) => a - b);
console.log(`      ${surveyed.length} velden op 0 met twee gemeten drempels: mediaan ${offs[offs.length >> 1].toFixed(0)} ft ernaast, hoogstens ${offs.at(-1).toFixed(0)}`);
is(`  het terreinmodel ligt daar overal binnen ${FT_OFF} ft van de drempels`,
  surveyed.filter((entry) => Math.abs(entry.off) > FT_OFF).map((entry) => entry.ident), []);
is('  en in het midden binnen 20 ft', offs[offs.length >> 1] <= 20);

// 4. What a pilot sees: Dunhuang, an airline airport in the Gobi.
const FT = 0.3048;
const find = (list, ident) => list.find((field) => field.ident === ident);
const old = approachEnds(find(useAirports(rows, null, fixes), 'ZLDH'));
const now = approachEnds(find(useAirports(rows, null, fixes, heights), 'ZLDH'));
is('Dunhuang heeft een baan om op aan te vliegen', [old.length > 0, now.length > 0], [true, true]);
is('  zonder tabel ligt de drempel op zeeniveau', old[0].elevFt, 0);
is('  met tabel op 3.600 à 3.800 ft', now[0].elevFt > 3600 && now[0].elevFt < 3800);
// Five kilometres out on a three-degree path to the real runway.
const out = 5000;
const rad = (now[0].course * Math.PI) / 180;
const spot = {
  lat: now[0].lat - (out * Math.cos(rad)) / 111320,
  lon: now[0].lon - (out * Math.sin(rad)) / (111320 * Math.cos((now[0].lat * Math.PI) / 180)),
};
const onPathFt = now[0].elevFt + 50 + (out * Math.tan((3 * Math.PI) / 180)) / FT;
const dotsOld = deviation(old[0], spot, onPathFt).gsDots;
is(`  op het echte glijpad stond de naald zonder tabel tegen de aanslag (${dotsOld.toFixed(0)} stippen te hoog, alle vier de lampen wit)`,
  dotsOld > 10);
is('  en staat hij nu in het midden', Math.abs(deviation(now[0], spot, onPathFt).gsDots) < 0.05);
// main.js sets the altimeter from the field elevation and the ground under
// it (above the ellipsoid), and refuses a difference no geoid has: -110 to
// +90 m. Dunhuang's ground is 1,124 m above sea level and the geoid there is
// some 60 m under the ellipsoid.
const groundM = 1124 - 60;
const datumOk = (elevationFt) => groundM - elevationFt * FT >= -110 && groundM - elevationFt * FT <= 90;
is('  de hoogtemeter: 0 ft was daar geen bruikbaar nulpunt, de tabel wel',
  [datumOk(0), datumOk(find(after, 'ZLDH').elevationFt)], [false, true]);

// 5. The loader, as a page of its own each time.
const visitor = async (name) => (await import(`../src/fly/airports.js?elev-${name}`)).loadAirports;
const answer = (data) => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) });
const INDEX = { airports: [
  ['ZLDH', 'Dunhuang', 40.1611, 94.8092, 0, 'CN', []],
  ['EHAM', 'Schiphol', 52.3086, 4.7639, -11, 'NL', []],
] };
const site = (elevations) => {
  const urls = [];
  return {
    urls,
    opts: {
      at: (path) => path,
      wait: async () => {},
      fetchImpl: async (url) => {
        urls.push(url);
        if (url.endsWith('/index.json')) return answer(INDEX);
        if (url.endsWith('elevations.json')) return elevations();
        return { ok: false, status: 404 };
      },
    },
  };
};
const heightsOf = (list) => list.map((field) => field.elevationFt);
let here = site(() => answer({ fields: { ZLDH: 3688, EHAM: 500 } }));
is('geladen met de tabel: Dunhuang omhoog, Schiphol blijft', heightsOf(await (await visitor('with'))(here.opts)), [3688, -11]);
is('  één keer gevraagd', here.urls.filter((url) => url.endsWith('elevations.json')).length, 1);
here = site(() => ({ ok: false, status: 404 }));
is('een kopie zonder het bestand (404): de index zoals hij was', heightsOf(await (await visitor('fork'))(here.opts)), [0, -11]);
here = site(() => { throw new TypeError('Failed to fetch'); });
is('de verbinding valt weg bij het bestand: de index komt toch', heightsOf(await (await visitor('down'))(here.opts)), [0, -11]);
is('  na vier pogingen', here.urls.filter((url) => url.endsWith('elevations.json')).length, 4);
here = site(() => answer('<!doctype html>'));
is('een voorpagina in plaats van het bestand: de index komt toch', heightsOf(await (await visitor('html'))(here.opts)), [0, -11]);

console.log(bad ? `\n${bad} fout` : '\nalles goed');
process.exit(bad ? 1 : 0);
