#!/usr/bin/env node
// Can a visitor find a field by what they would actually type?
//
//   npm run test:search
//
// Run over the real index and the real names file, like test:military: the
// question is not whether the ranking is right for three invented rows but
// whether "paris" still means Paris with 29,460 fields answering.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { cityOf, matchedAlias, searchAirports, useAirports } from '../src/fly/airports.js';

const read = async (path) => JSON.parse(await readFile(resolve(path), 'utf8'));
const index = await read('public/airports/index.json');
const names = await read('public/airports/names.json');

let failed = 0;
let checks = 0;
function ok(what, condition, detail = '') {
  checks += 1;
  if (!condition) {
    failed += 1;
    console.log(`  FOUT  ${what}${detail ? ` — ${detail}` : ''}`);
  }
}
const first = (query, limit = 8) => searchAirports(query, limit)[0]?.ident ?? null;
const top = (query, limit = 8) => searchAirports(query, limit).map((a) => a.ident);

// --- Without the names file: what a fork without it, and the first
// keystrokes before it has arrived, get. Exactly the old search.
useAirports(index.airports);
ok('no names: ident', first('LFLB', 1) === 'LFLB');
ok('no names: lower-case ident', first('lszs', 1) === 'LSZS');
ok('no names: name', first('schiphol') === 'EHAM');
ok('no names: accent folded', top('liege').includes('EBLG') && first('zurich') === 'LSZH');
ok('no names: JFK is not found by its code', !top('jfk').includes('KJFK'));
ok('no names: nothing to print', cityOf(searchAirports('KJFK', 1)[0]) === '');

// --- With them.
const list = useAirports(index.airports, names.names);
const byIdent = new Map(list.map((a) => [a.ident, a]));

// Every reader that looks a field up by its ident takes the first hit, so an
// exact ident stays first whatever else the letters mean. One field in
// ninety-seven, plus every field whose ident is somebody else's three-letter code.
let identWrong = 0;
const codes = new Set(list.map((a) => a.iata).filter(Boolean));
list.forEach((airport, i) => {
  if (i % 97 && !codes.has(airport.ident)) return;
  if (first(airport.ident, 1) !== airport.ident) identWrong += 1;
});
ok('an ident finds itself first', identWrong === 0, `${identWrong} do not`);
ok('…also when another field has it as its code', [...codes].some((c) => byIdent.has(c)));
ok('an ident with a hyphen', [...byIdent.keys()].filter((id) => id.includes('-')).slice(0, 50)
  .every((id) => first(id.toLowerCase(), 1) === id));

// The three letters on a boarding pass.
for (const [code, ident] of [['JFK', 'KJFK'], ['LAX', 'KLAX'], ['CDG', 'LFPG'], ['AMS', 'EHAM'],
  ['LHR', 'EGLL'], ['HND', 'RJTT'], ['GRU', 'SBGR'], ['SYD', 'YSSY'], ['DXB', 'OMDB'],
  ['ZRH', 'LSZH'], ['CMF', 'LFLB'], ['SIR', 'LSGS'], ['SMV', 'LSZS'], ['TEX', 'KTEX']]) {
  ok(`${code} is ${ident}`, first(code) === ident, String(first(code)));
  ok(`${code.toLowerCase()} is ${ident}`, first(code.toLowerCase()) === ident);
}
// Over one in five of the fields that have one (each search reads the whole
// index, and 7,477 of them is minutes): the code brings up that field first,
// unless another field has those three characters as its whole ident.
let coded = 0;
let codedFirst = 0;
let codedTop = 0;
let nth = 0;
for (const airport of list) {
  if (!airport.iata) continue;
  nth += 1;
  if (nth % 5) continue;
  coded += 1;
  const hits = top(airport.iata, 3);
  if (hits[0] === airport.ident) codedFirst += 1;
  if (hits.includes(airport.ident)) codedTop += 1;
}
ok('nearly every code finds its field first', codedFirst / coded > 0.98, `${codedFirst}/${coded}`);

// The town, when the name does not say it.
for (const [query, ident] of [['new york', 'KJFK'], ['New York', 'KJFK'], ['paris', 'LFPG'],
  ['tokyo', 'RJAA'], ['rome', 'LIRF'], ['london', 'EGLL'], ['amsterdam', 'EHAM'],
  ['chicago', 'KORD'], ['sao paulo', 'SBGR'], ['samedan', 'LSZS'], ['lukla', 'VNLK'],
  ['chambery', 'LFLB'], ['sion', 'LSGS'], ['courchevel', 'LFLJ'], ['schiphol', 'EHAM'],
  ['heathrow', 'EGLL'], ['zurich', 'LSZH'], ['innsbruck', 'LOWI'], ['telluride', 'KTEX']]) {
  ok(`"${query}" is ${ident}`, first(query) === ident, top(query).slice(0, 3).join(' '));
}
ok('"paris" has both airports of Paris', ['LFPG', 'LFPO'].every((id) => top('paris').includes(id)));
ok('"new york" has La Guardia too', top('new york').includes('KLGA'), top('new york').join(' '));
ok('"tokyo" has Haneda and Narita first', top('tokyo').slice(0, 2).sort().join() === 'RJAA,RJTT');
// The word that was typed before a longer word that starts with it.
ok('"rome": Ciampino before Monsignor Romero',
  top('rome').indexOf('LIRA') >= 0 && top('rome').indexOf('LIRA') < 3, top('rome').join(' '));
// Punctuation is a space, on both sides.
ok('"o\'hare", "ohare"-less', first("o'hare") === 'KORD' && first('o hare') === 'KORD');
ok('"paris orly" and "paris-orly"', first('paris orly') === 'LFPO' && first('paris-orly') === 'LFPO');
ok('"st. moritz"-style dots do not throw', Array.isArray(searchAirports('st. gallen')));
// Another name it goes by.
ok('"idlewild" is JFK', first('idlewild') === 'KJFK');
ok('…and the hit can say why', matchedAlias(byIdent.get('KJFK'), 'idlewild') === 'Idlewild');
ok('…and says nothing when the name shows it', matchedAlias(byIdent.get('KJFK'), 'kennedy') === '');
ok('…or the town does', matchedAlias(byIdent.get('VNLK'), 'lukla') === '');
ok('the town printed is the town', cityOf(byIdent.get('LFPG')) === 'Paris');
ok('a field with no row has none', cityOf({}) === '');

// The code still comes first when more idents begin with those three
// letters than the list is long: found the hard way, with "SIR".
ok('a code is not crowded out by idents that begin with it',
  first('SIR', 2) === 'LSGS' && searchAirports('SIR', 2).length === 2);

// What it must not do.
ok('two letters only match idents', top('ne').every((id) => id.startsWith('NE')));
ok('empty finds nothing', searchAirports('').length === 0 && searchAirports('  ').length === 0);
ok('nonsense finds nothing', searchAirports('qqzzxx').length === 0);
ok('the limit holds', searchAirports('london', 5).length === 5);
ok('no field twice', new Set(top('ams', 12)).size === top('ams', 12).length);

// The measurement this was built for, printed so a change shows up as a
// number: the large airports, by their code and by their town.
const large = list.filter((a) => a.iata && Math.max(...a.runways.map((r) => r.lengthFt)) >= 9800);
let byCode = 0;
let byTown = 0;
let towns = 0;
for (const airport of large) {
  if (first(airport.iata) === airport.ident) byCode += 1;
  const town = cityOf(airport);
  if (!town) continue;
  towns += 1;
  if (top(town).includes(airport.ident)) byTown += 1;
}
console.log(`  codes: ${codedFirst}/${coded} first, ${codedTop}/${coded} in the first three`);
console.log(`  runways of 3 km and more: ${byCode}/${large.length} first by code, ` +
  `${byTown}/${towns} in the first eight by a town their name does not say`);
ok('long-runway fields by code', byCode / large.length > 0.98);
ok('long-runway fields by town', byTown / towns > 0.9, `${byTown}/${towns}`);

// And it has to stay a keystroke: every field on earth is read per letter.
const t0 = performance.now();
for (const query of ['new', 'new y', 'new yo', 'new yor', 'new york', 'par', 'pari', 'paris']) {
  searchAirports(query, 8);
}
const each = (performance.now() - t0) / 8;
console.log(`  ${each.toFixed(1)} ms per keystroke (after the first)`);
ok('a keystroke stays under 50 ms', each < 50, `${each.toFixed(1)} ms`);

console.log(failed ? `\n${failed} of ${checks} checks FAILED` : `\ntest:search — ${checks} checks ok`);
process.exit(failed ? 1 : 0);
