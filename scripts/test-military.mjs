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

import { isMilitary, looksMilitary, hasCivilAirport, JOINT_USE } from '../src/fly/military.js';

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
  'LFOJ', 'LERT', 'LPST',
  // The second draft's blind spot: everywhere that does not say "air base".
  'CYOD', 'CYTR', 'CYZX', 'YPEA', 'YAMB', 'YPED', 'YSRI', 'KGUS', 'KRIV',
  'KHST', 'KMGE', 'KMTC', 'KADW', 'KAFF', 'KOZR', 'KFCS', 'KGBN', 'PASY',
  'NZOH', 'NZWP', 'VECA', 'VIAM', 'VOYK', 'VIBT']) {
  const name = nameOf(ident);
  ok(`${ident} staat in de index`, name !== null);
  if (name !== null) ok(`${ident} (${name}) telt als militair`, isMilitary(ident, name));
}

// And the fields that must keep being offered.
for (const ident of ['EHAM', 'EHRD', 'LFLB', 'LFLJ', 'LSGG', 'LSZH', 'LIRF',
  'LIML', 'EDDF', 'EDDM', 'LOWL', 'LOWG', 'EBBR', 'EGLL', 'LEMD', 'LEBL',
  'LPPT', 'LFPG', 'LFMN', 'LIPZ', 'LIPE',
  // Named twice, once for each half: an international airport that shares
  // its concrete with an air force. Widening the net above caught these,
  // and they are the opposite of the complaint.
  'YPDN', 'YBTL', 'CYQQ', 'RJNA', 'RJNK', 'RJSM', 'RPLB', 'LYPG', 'EKKA',
  'LIRS', 'KESF', 'KGRK', 'KECG']) {
  const name = nameOf(ident);
  ok(`${ident} staat in de index`, name !== null);
  if (name !== null) ok(`${ident} (${name}) telt niet als militair`, !isMilitary(ident, name));
}

// The accent trap, looked up by ident rather than written out, so that a
// rename in OurAirports breaks the test instead of quietly passing it while
// the real field is thrown out of the pool. JavaScript's \b is ASCII, so a
// case-insensitive \bNAS\b matches the last three letters of both of these.
for (const ident of ['DAUZ', 'EYKS']) {
  const name = nameOf(ident);
  ok(`${ident} staat in de index`, name !== null);
  if (name !== null) ok(`${ident} (${name}) is geen marinevliegkamp`, !looksMilitary(name));
}
ok('NAS Fort Worth wel', looksMilitary('NAS Fort Worth JRB / Carswell Field'));

// The civil half. The question is not whether the name contains the word
// airport but whether one of its halves is an airport and says nothing
// military, which is why these two differ.
ok('Darwin heeft een burgerhelft', hasCivilAirport('Darwin International Airport / RAAF Darwin'));
ok('Gila Bend niet', !hasCivilAirport('Gila Bend Air Force Auxiliary Airport'));
ok('Cervia niet', !hasCivilAirport('Cervia Air Base'));
ok('en een ampersand telt ook', hasCivilAirport('Elizabeth City Regional Airport & Coast Guard Air Station'));

// Polish, which matches nothing in the index today: the stem needs its \w*,
// because a word boundary straight after it can never meet the ending.
ok('lotnisko wojskowe', looksMilitary('Lotnisko wojskowe Krzesiny'));

// The joint-use list is only worth its bytes if every entry would otherwise
// have been thrown out, and if every entry is really in the index.
for (const ident of JOINT_USE) {
  const name = nameOf(ident);
  ok(`${ident} staat in de index`, name !== null);
  if (name !== null) {
    ok(`${ident} zou zonder de lijst sneuvelen`, looksMilitary(name));
    ok(`${ident} heeft geen burgerhelft in de naam`, !hasCivilAirport(name));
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
// Not the dice pool itself: dice.js also drops the censored fields and
// anything startFrom cannot line up on. This is the pool before those two,
// which is the number the module's own header quotes.
console.log(`  ${out.length} van ${pool.length} velden met een harde baan van een kilometer`
  + ` zijn militair (${(share * 100).toFixed(1)}%)`);
ok('tussen 3 en 8 procent van de pool', share > 0.03 && share < 0.08);
ok('de pool is nog ruim 8.000 velden', pool.length - out.length > 8000);

console.log(failed
  ? `\n${failed} van ${checks} controles fout`
  : `\n${checks} controles goed`);
process.exit(failed ? 1 : 0);
