#!/usr/bin/env node
// Does every baked landmark actually get drawn?
//
// The same question the concrete's test asks, for the same reason. A landmark
// whose kind the renderer does not know, or whose name the baker left out,
// draws nothing at all and says nothing about it: the file grows, the field
// looks exactly as empty as before, and the only way to notice is to fly
// there and not see it. So this walks every baked file through the very
// tables landmarks.js draws from — which is why those tables live in
// src/fly/signs.js with no Cesium in them.
//
//   npm run test:bakens
import { readFileSync, readdirSync, existsSync } from 'node:fs';

import { KINDS, glyphFor, lookFor, nameFor } from '../src/fly/signs.js';

const DIR = 'public/fly/landmarks';
const fails = [];
const check = (ok, what, saw) => {
  console.log(`${ok ? 'ok   ' : 'FOUT '} ${what}: ${saw}`);
  if (!ok) fails.push(what);
};

if (!existsSync(DIR)) {
  console.error(`${DIR} bestaat niet — eerst npm run build:landmarks -- EHAM`);
  process.exit(1);
}
const files = readdirSync(DIR).filter((f) => f.endsWith('.json'));
check(files.length > 0, 'er is minstens één veld gebakken', files.length);

let total = 0;
const naamloos = [];
const vreemd = new Set();
const zonderGlyph = [];
const teLaag = [];
for (const file of files) {
  const data = JSON.parse(readFileSync(`${DIR}/${file}`, 'utf8'));
  check(data.icao === file.replace('.json', ''), `${file} noemt zichzelf goed`, data.icao);
  for (const mark of data.landmarks) {
    total += 1;
    if (!KINDS.has(mark.kind)) vreemd.add(mark.kind);
    if (!nameFor(mark)) naamloos.push(`${data.icao} ${mark.id} ${mark.kind}`);
    // Een merk zonder letter op het paneel is een gekleurde rechthoek. Dat
    // mag een onbekend merk zijn — dan valt hij op de leisteen terug — maar
    // leeg mag hij niet blijven.
    if (mark.kind === 'brand' && !glyphFor(mark)) zonderGlyph.push(`${data.icao} ${mark.id}`);
    if (!(mark.height > 0)) teLaag.push(`${data.icao} ${mark.id} ${mark.height}`);
  }
}

check(total > 0, 'er staan bakens in', total);
check(vreemd.size === 0, 'elke soort in de gebakken velden kan getekend worden',
  vreemd.size ? [...vreemd].join(' ') : 'alle');
check(naamloos.length === 0, 'elk baken heeft iets te zeggen',
  naamloos.length ? naamloos.slice(0, 5).join(', ') : 'alle');
check(zonderGlyph.length === 0, 'elk merkbord heeft een letter',
  zonderGlyph.length ? zonderGlyph.slice(0, 5).join(', ') : 'alle');
check(teLaag.length === 0, 'elk baken staat boven de grond',
  teLaag.length ? teLaag.slice(0, 5).join(', ') : 'alle');

// Een onbekend merk hoort op de leisteen te vallen en niet om te vallen.
const verzonnen = { kind: 'brand', brand: 'Q000000', name: 'Iets Nieuws', height: 6 };
check(lookFor(verzonnen.brand).colour === '#4a5157', 'een onbekend merk krijgt het leisteen paneel',
  lookFor(verzonnen.brand).colour);
check(glyphFor(verzonnen) === 'I', 'en de eerste letter van zijn naam', glyphFor(verzonnen));

// En de zaak waar dit om begonnen is. Schiphol baan 27 heeft een McDonald's
// naast de touchdown zone; als die ooit uit de selectie valt is dat precies
// de regressie die niemand zou zien.
if (existsSync(`${DIR}/EHAM.json`)) {
  const eham = JSON.parse(readFileSync(`${DIR}/EHAM.json`, 'utf8'));
  const mcd = eham.landmarks.find((l) => l.id === 'node/2745225718');
  check(!!mcd, 'de McDonald’s aan de Loevesteinse Randweg staat er', mcd ? mcd.name : 'WEG');
  if (mcd) {
    // Afstand tot de drempel van 27, in meters.
    const R = 6371000;
    const rad = (x) => (x * Math.PI) / 180;
    const dx = rad(mcd.lon - 4.7969) * Math.cos(rad(52.3184)) * R;
    const dy = rad(mcd.lat - 52.3184) * R;
    const away = Math.round(Math.hypot(dx, dy));
    check(away > 300 && away < 600, 'en op de goede plek bij drempel 27', `${away} m`);
  }
}

console.log('');
if (fails.length) {
  console.error(`${fails.length} van de controles faalde.`);
  process.exit(1);
}
console.log('Alles klopt.');
