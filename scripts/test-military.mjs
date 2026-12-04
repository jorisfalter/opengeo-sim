#!/usr/bin/env node
// Which fields the dice will no longer offer.
//
//   npm run test:military
//
// Run over the real index rather than over invented names, because the whole
// question is whether a rule written in one afternoon survives 29,460
// airfields named by other people. The two halves that matter are both
// failure modes of the first draft: an air base that slips through, and a
// civil airfield thrown out because an accented letter made a word boundary
// in the middle of somebody's surname.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { isMilitary, looksMilitary, JOINT_USE } from '../src/fly/military.js';

const index = JSON.parse(await readFile(resolve('public/airports/index.json'), 'utf8'));
const col = Object.fromEntries(index.fields.map((name, i) => [name, i]));
const rw = Object.fromEntries(index.runwayFields.map((name, i) => [name, i]));
const byIdent = new Map(index.airports.map((row) => [row[col.ident], row]));
const nameOf = (ident) => byIdent.get(ident)?.[col.name] ?? null;

let failed = 0;
let checks = 0;
function ok(what, condition) {
  checks += 1;
  if (!condition) {
    failed += 1;
    console.log(`  FOUT  ${what}`);
  }
}

// The fields that started this: Joris landed on the first one twice.
for (const ident of ['LIPC', 'LIPA', 'LIPL', 'LIRE', 'LICZ', 'EHVK', 'EHLW',
  'EHGR', 'EHDL', 'EHWO', 'EBBL', 'EBFS', 'EBBE', 'EBFN', 'LSMM', 'LSMP',
  'LSME', 'LSMD', 'ETSN', 'ETAR', 'ETNS', 'EGXW', 'EGQS', 'EGUL', 'LFSI',
  'LFOJ', 'LERT', 'LPST']) {
  const name = nameOf(ident);
  ok(`${ident} staat in de index`, name !== null);
  if (name !== null) ok(`${ident} (${name}) telt als militair`, isMilitary(ident, name));
}

// And the fields that must keep being offered.
for (const ident of ['EHAM', 'EHRD', 'LFLB', 'LFLJ', 'LSGG', 'LSZH', 'LIRF',
  'LIML', 'EDDF', 'EDDM', 'LOWL', 'LOWG', 'EBBR', 'EGLL', 'LEMD', 'LEBL',
  'LPPT', 'LFPG', 'LFMN', 'LIPZ', 'LIPE']) {
  const name = nameOf(ident);
  ok(`${ident} staat in de index`, name !== null);
  if (name !== null) ok(`${ident} (${name}) telt niet als militair`, !isMilitary(ident, name));
}

// The accent trap. JavaScript's \b is ASCII, so a case-insensitive \bNAS\b
// matches the last three letters of these two names. Both are civil.
ok('In Aménas is geen marinevliegkamp', !looksMilitary('Zarzaitine - In Aménas Airport'));
ok('Girėnas is geen marinevliegkamp', !looksMilitary('S. Darius and S. Girėnas Airfield'));
ok('NAS Fort Worth wel', looksMilitary('NAS Fort Worth JRB / Carswell Field'));

// The joint-use list is only worth its bytes if every entry would otherwise
// have been thrown out, and if every entry is really in the index.
for (const ident of JOINT_USE) {
  const name = nameOf(ident);
  ok(`${ident} staat in de index`, name !== null);
  if (name !== null) {
    ok(`${ident} zou zonder de lijst sneuvelen`, looksMilitary(name));
    ok(`${ident} wordt door de lijst gered`, !isMilitary(ident, name));
  }
}

// The size of the thing. A rule that takes out a twentieth of the pool is
// doing what it was written to do; one that takes out a third is broken, and
// a build of the index that renamed everything would show up here.
const pool = index.airports.filter((row) => {
  const strip = row[col.runways]?.[0];
  return strip && strip[rw.surface] === 'hard' && strip[rw.lengthFt] >= 3280;
});
const out = pool.filter((row) => isMilitary(row[col.ident], row[col.name]));
const share = out.length / pool.length;
console.log(`  ${out.length} van ${pool.length} velden in de dobbelsteenpool`
  + ` zijn militair (${(share * 100).toFixed(1)}%)`);
ok('tussen 3 en 8 procent van de pool', share > 0.03 && share < 0.08);
ok('de pool is nog ruim 8.000 velden', pool.length - out.length > 8000);

console.log(failed
  ? `\n${failed} van ${checks} controles fout`
  : `\n${checks} controles goed`);
process.exit(failed ? 1 : 0);
