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

import { cityOf, matchedAlias, nearestAirports, searchAirports, useAirports } from '../src/fly/airports.js';
import { kmTo } from '../src/fly/gazetteer.js';
import { allTowns, fieldsNear, fieldsNearYou, foldTown, forgetTowns, loadTowns, namesATown, oneSlip, respell, searchForgiving, searchRows, searchTowns, townWhere, townsReady, useTowns } from '../src/fly/towns.js';
import { typedSurvey } from './lib/typed-survey.mjs';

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

// --- A town that is not an airport's town (src/fly/towns.js).
//
// Before the file is there, and in a copy of the site without it, the box
// shows exactly what the airfield search found.
const rowsFor = (query, options) => searchRows(query, searchAirports(query, 8), nearestAirports, options);
const idents = (query, options) => rowsFor(query, options).map((row) => row.airport.ident);
ok('no towns: not ready, and nothing added', !townsReady() && searchTowns('utrecht').length === 0);
ok('no towns: the rows are the airfield search', idents('new york').join() === top('new york').join()
  && idents('depok').length === 0);

// A file that is not there is asked for once; a connection that dropped is
// asked again at the next keystroke.
{
  let asked = 0;
  const at = (path) => `/${path}`;
  const wait = async () => {};
  const dropped = { at, wait, fetchImpl: async () => { asked += 1; throw new TypeError('network'); } };
  ok('a dropped connection: no towns', (await loadTowns(dropped)) === false && asked === 2 && !townsReady());
  ok('…and asked again next time', (await loadTowns(dropped)) === false && asked === 4);
  const missing = { at, wait, fetchImpl: async () => { asked += 1; return { ok: false, status: 404 }; } };
  ok('a copy without the file: no towns', (await loadTowns(missing)) === false && asked === 5);
  ok('…and not asked twice', (await loadTowns(missing)) === false && asked === 5 && townsReady());
  ok('…and the search is the old one', idents('depok').length === 0);
}

const townFile = await read('public/places/search.json');
const t1 = performance.now();
useTowns(townFile);
const landed = performance.now() - t1;
ok('searched before anything is folded', searchTowns('utrecht', 1)[0]?.name === 'Utrecht');
// The way the page gets them: fetched, and folded a slice at a time.
forgetTowns();
{
  let asked = 0;
  const here = { at: (path) => `/${path}`, fetchImpl: async () => { asked += 1; return { ok: true, json: async () => townFile }; } };
  const both = await Promise.all([loadTowns(here), loadTowns(here)]);
  ok('fetched once for two who ask', both.join() === 'true,true' && asked === 1 && (await loadTowns(here)) && asked === 1);
  ok('…and searchable', searchTowns('utrecht', 1)[0]?.name === 'Utrecht');
}
useTowns(townFile);
const t2 = performance.now();
searchTowns('zzzzzz');
const firstSearch = performance.now() - t2;
const everyTown = allTowns();
ok('the towns are there', everyTown.length > 30000 && townsReady(), String(everyTown.length));
ok('every town has a place on earth', everyTown.every((town) => town.name && Math.abs(town.lat) <= 90
  && Math.abs(town.lon) <= 180 && town.size >= 41 && town.text));

const townNamed = (query) => searchTowns(query, 1)[0];
const called = (query) => {
  const hit = townNamed(query);
  return hit ? [hit.name, townWhere(hit)].filter(Boolean).join(', ') : null;
};
for (const [query, label] of [
  ['depok', 'Depok, West Java, Indonesia'],
  ['Bekasi', 'Bekasi, West Java, Indonesia'],
  ['utrecht', 'Utrecht, Netherlands'],
  ['milton keynes', 'Milton Keynes, England, United Kingdom'],
  ['paris', 'Paris, Île-de-France, France'],
  ['paris texas', 'Paris, Texas, United States'],
  ['paris tx', 'Paris, Texas, United States'],
  ['portland or', 'Portland, Oregon, United States'],
  ['springfield illinois', 'Springfield, Illinois, United States'],
  ['san jose costa rica', 'San José, Costa Rica'],
  ['cambridge uk', 'Cambridge, England, United Kingdom'],
  ['st gallen', 'Sankt Gallen, Saint Gallen, Switzerland'],
  ['St. Gallen', 'Sankt Gallen, Saint Gallen, Switzerland'],
  ['saint etienne', 'Saint-Étienne, Auvergne-Rhône-Alpes, France'],
  ['ft worth', 'Fort Worth, Texas, United States'],
  ['aix en provence', "Aix-en-Provence, Provence-Alpes-Côte d'Azur, France"],
  ['zurich', 'Zürich, Zurich, Switzerland'],
  ['singapore', 'Singapore'],
]) {
  ok(`town "${query}" is ${label}`, called(query) === label, String(called(query)));
}
ok('a city state says its name once', townWhere(townNamed('singapore')) === '');
ok('the larger town of a name first', townNamed('san jose').place.region === 'California'
  && townNamed('springfield').size >= 51 && townNamed('portland').place.region === 'Oregon',
  `${townWhere(townNamed('springfield'))} / ${townWhere(townNamed('san jose'))}`);
ok('a whole name before a longer one', townNamed('york').name === 'York' && townNamed('new york').name === 'New York City');
ok('a later word of a name', searchTowns('keynes', 3).some((hit) => hit.name === 'Milton Keynes'));
ok('but not the middle of a word', !searchTowns('trech', 3).length && !searchTowns('epok', 3).length);
ok('two letters, nothing, and nonsense find no town', !searchTowns('ut').length && !searchTowns('').length
  && !searchTowns(null).length && !searchTowns('qqzzxx').length);
ok('what follows the town has to be true', !searchTowns('utrecht france').length);
ok('numbers in the file are not names', !searchTowns('4685').length && !searchTowns('100').length);
ok('folding', foldTown(' Saint-Étienne ') === 'st etienne' && foldTown('Mount  Vernon') === 'mt vernon');

// A town by the name its own people give it, which is seldom the one GeoNames
// files it under: none of these found a town before the file carried what
// else a town is called.
for (const [query, label] of [
  ['den haag', 'The Hague, South Holland, Netherlands'],
  ['bruxelles', 'Brussels, Brussels Capital, Belgium'],
  ['brussel', 'Brussels, Brussels Capital, Belgium'],
  ['genève', 'Geneva, Switzerland'],
  ['Genf', 'Geneva, Switzerland'],
  ['antwerpen', 'Antwerp, Flanders, Belgium'],
  ['luik', 'Liège, Wallonia, Belgium'],
  ['muenchen', 'Munich, Bavaria, Germany'],
  ['cologne', 'Köln, North Rhine-Westphalia, Germany'],
  ['roma', 'Rome, Lazio, Italy'],
  ['firenze', 'Florence, Tuscany, Italy'],
  ['wien', 'Vienna, Austria'],
  ['praha', 'Prague, Czechia'],
  ['warszawa', 'Warsaw, Mazovia, Poland'],
  ['københavn', 'Copenhagen, Capital Region, Denmark'],
  ['lisboa', 'Lisbon, Portugal'],
  ['москва', 'Moscow, Russia'],
  ['東京', 'Tokyo, Japan'],
  ['北京', 'Beijing, China'],
  ['서울', 'Seoul, South Korea'],
  ['parijs', 'Paris, Île-de-France, France'],
  ['nueva york', 'New York City, New York, United States'],
  ['aken', 'Aachen, North Rhine-Westphalia, Germany'],
  // Words in front of a name that is there as well: no town is searched by a
  // later word, so the whole of it has to be in the file.
  ['санкт-петербург', 'Saint Petersburg, St. Petersburg, Russia'],
  ['kota bogor', 'Bogor, West Java, Indonesia'],
  ['roma italy', 'Rome, Lazio, Italy'],
]) {
  ok(`town "${query}" is ${label}`, called(query) === label, String(called(query)));
}
ok('a town of that very name before one that is also called it', townNamed('monaco').name === 'Monaco'
  && searchTowns('monaco', 3).some((hit) => hit.name === 'Munich')
  && townNamed('paris').place.code === 'FR' && townNamed('valencia').name === 'Valencia',
  searchTowns('monaco', 3).map((hit) => hit.name).join(' '));
ok('half a word is still the town that begins so, not one also called so',
  townNamed('pari').name === 'Paris' && townNamed('rom').name === 'Rome' && townNamed('bruxel').name === 'Brussels',
  `${townNamed('pari')?.name} ${townNamed('rom')?.name} ${townNamed('bruxel')?.name}`);
ok('another name is a whole name or its beginning, never a later word',
  townNamed('haag')?.name !== 'The Hague' && townNamed('den ha').name === 'The Hague', String(townNamed('haag')?.name));
ok('two signs name a town where a town is two signs, two letters do not',
  namesATown('東京') && namesATown('서울') && namesATown('rom') && !namesATown('ro') && !namesATown('öl') && !namesATown('мо')
  && !namesATown('') && !namesATown(null));
ok('the other names are kept apart from the numbers', everyTown.every((town) => Array.isArray(town.also)
  && town.also.every((text) => text.length >= 2 && !/\d/.test(text)))
  && everyTown.filter((town) => town.also.length).length > 9000);

// The fields a town is answered with.
const near = (query, options) => fieldsNear(townNamed(query), nearestAirports, options);
const nearIdents = (query, options) => near(query, options).map((row) => row.airport.ident);
ok('Utrecht: the grass next door and Schiphol', ['EHHV', 'EHAM'].every((id) => nearIdents('utrecht').includes(id)),
  nearIdents('utrecht').join(' '));
ok('Leiden: Rotterdam and Schiphol, not an air base 73 km away',
  nearIdents('leiden').join() === 'EHRD,EHAM', nearIdents('leiden').join(' '));
ok('nearest first, and it says how far and which way', near('bekasi')[0].airport.ident === 'WIHH'
  && /^\d+ km W of Bekasi$/.test(near('bekasi')[0].from), near('bekasi')[0]?.from);
ok('never more than three', everyTown.filter((_, i) => i % 400 === 0)
  .every((each) => fieldsNear(each, nearestAirports).length <= 3));
ok('never an air base when there is a choice', !nearIdents('depok').includes('WIHP'), nearIdents('depok').join(' '));
// The A380 cannot use Hilversum's grass: with it parked on the menu the
// fields that it can use come before.
const big = (airport) => airport.runways.some((r) => r.lengthFt >= 9800 && r.surface === 'hard');
ok('the aeroplane on the menu counts', nearIdents('utrecht', { fits: big }).includes('EHAM')
  && !nearIdents('utrecht', { fits: big }).includes('EHHV'), nearIdents('utrecht', { fits: big }).join(' '));

// What the box shows: both, in an order that puts the answer in the four
// rows that show without scrolling.
ok('"bekasi", which found nothing, finds Jakarta\'s airports',
  top('bekasi').length === 0 && idents('bekasi')[0] === 'WIHH' && idents('bekasi').includes('WIII'),
  idents('bekasi').join(' '));
ok('"new york" is still JFK first, with no town rows in the way',
  idents('new york').join() === top('new york').join());
ok('an ident is still itself, first', idents('LFLB')[0] === 'LFLB' && idents('lszs')[0] === 'LSZS'
  && idents('eham')[0] === 'EHAM');
ok('a code is still its field, first', idents('jfk')[0] === 'KJFK' && idents('ams')[0] === 'EHAM'
  && idents('lima')[0] === 'LIMA' && idents('lima').includes('SPIM'), idents('lima').join(' '));
ok('"gent" is Ghent before Port-Gentil', rowsFor('gent')[0].town?.name === 'Gent'
  && idents('gent').includes('FOOG'), idents('gent').join(' '));
// A city asked for by what it is called at home goes before the airfields
// elsewhere that carry the word; an airfield at that city stays in front.
ok('"roma" is Rome before Roma in Queensland', ['LIRF', 'LIRA'].every((id) => idents('roma').slice(0, 4).includes(id))
  && idents('roma').includes('YROM'), idents('roma').join(' '));
ok('"wien" is Vienna before a strip in Alaska', idents('wien')[0] === 'LOWW' && idents('wien').includes('PAOT'),
  idents('wien').join(' '));
ok('"milano" keeps Linate, which is called that, first', idents('milano')[0] === 'LIML', idents('milano').join(' '));
ok('"den haag", which found nothing, finds Rotterdam The Hague and Schiphol',
  top('den haag').length === 0 && idents('den haag').join() === 'EHRD,EHAM', idents('den haag').join(' '));
ok('a town of that very name leaves the airfields of that name where they were',
  idents('santiago').slice(0, 4).join() === top('santiago').slice(0, 4).join()
  && idents('sidney')[0] === top('sidney')[0], idents('santiago').join(' '));
ok('"paris" keeps both airports of Paris', ['LFPG', 'LFPO'].every((id) => idents('paris').includes(id)));
ok('"st gallen" keeps the airport of that name', idents('st gallen').includes('LSZR'));
ok('no field twice, and the limit holds', ['paris', 'gent', 'singapore', 'utrecht', 'frankfurt', 'san jose']
  .every((query) => new Set(idents(query)).size === idents(query).length && idents(query).length <= 8)
  && idents('gent', { limit: 5 }).length === 5);
ok('a field that is there for its town says so, the others do not',
  rowsFor('singapore').every((row) => Boolean(row.town) === Boolean(row.from))
  && rowsFor('singapore')[0].airport.ident === 'WSSS' && !rowsFor('singapore')[0].town
  && rowsFor('singapore').some((row) => row.town));

// The measurement this was built for. A visitor types the name of a town:
// is a field within 150 km of it in the list, and in the four rows that show
// without scrolling? Before = the airfield search alone.
// The measurement the other names were added for. Every town that has one,
// typed by each of them: is a field within 150 km in the first four rows?
// Before = the same file with those names taken out.
{
  const typed = [];
  everyTown.forEach((town) => {
    const fields = town.place.raw.split('|').find((row) => row.startsWith(`${town.name};${Math.round(town.lat * 100)};`));
    for (const name of fields?.split(';').slice(4) ?? []) typed.push({ name, town });
  });
  const step = Math.ceil(typed.length / 1500);
  const sample = typed.filter((_, i) => i % step === 0);
  const found = () => sample.filter(({ name, town }) => rowsFor(name, { limit: 4 })
    .some((row) => kmTo(row.airport, town.lat, town.lon) <= 150)).length;
  const bare = { towns: Object.fromEntries(Object.entries(townFile.towns).map(([code, regions]) => [code,
    Object.fromEntries(Object.entries(regions).map(([region, raw]) => [region,
      raw.split('|').map((row) => row.split(';').slice(0, 4).join(';')).join('|')]))])) };
  useTowns(bare);
  const before = found();
  useTowns(townFile);
  allTowns();
  const after = found();
  const pct = (n) => `${Math.round((100 * n) / sample.length)} %`;
  console.log(`  a town typed by what else it is called (${typed.length} names, every ${step}th tried) -> `
    + `a field within 150 km in the first four: ${pct(before)} -> ${pct(after)}`);
  ok('a town answers to what its own people call it', after / sample.length > 0.9 && before / sample.length < 0.3,
    `${before} -> ${after} of ${sample.length}`);
}

console.log('  a town typed by its name -> a field within 150 km (in the list / in the first four);');
console.log('  the file keeps sizes to a tenth of a power of ten, so the bands are roughly these:');
let grown = true;
for (const [low, high, label] of [[60, 99, 'a million and more'], [55, 60, '300,000 to a million'],
  [50, 55, '100,000 to 300,000'], [45, 50, '30,000 to 100,000'], [41, 45, '15,000 to 30,000']]) {
  const band = everyTown.filter((each) => each.size >= low && each.size < high);
  const step = Math.ceil(band.length / 250);
  const count = { n: 0, before: 0, before4: 0, after: 0, after4: 0 };
  band.forEach((each, i) => {
    if (i % step) return;
    const close = (list) => list.some((airport) => kmTo(airport, each.lat, each.lon) <= 150);
    const before = searchAirports(each.name, 8);
    const after = searchRows(each.name, before, nearestAirports).map((row) => row.airport);
    count.n += 1;
    count.before += close(before);
    count.before4 += close(before.slice(0, 4));
    count.after += close(after);
    count.after4 += close(after.slice(0, 4));
  });
  const pc = (x) => `${Math.round((100 * x) / count.n)} %`;
  console.log(`    ${label.padEnd(22)} ${String(band.length).padStart(6)} towns: ${pc(count.before)} -> ${pc(count.after)}`
    + ` / ${pc(count.before4)} -> ${pc(count.after4)}`);
  if (count.after / count.n < 0.93 || count.after4 / count.n < 0.9) grown = false;
}
ok('at least nine towns in ten find a field near them in the first four rows', grown);

// "Near me": the same fields without typing. The position comes from the
// browser, so what can be tested here is what is made of it.
const you = (lat, lon, options) => fieldsNearYou({ lat, lon }, nearestAirports, options);
const utrecht = you(52.09, 5.12);
ok('near me in Utrecht: six fields at most, nearest first, and Schiphol is one of them',
  utrecht.length > 1 && utrecht.length <= 6 && utrecht.some((row) => row.airport.ident === 'EHAM')
  && utrecht.every((row, i) => !i || row.km >= utrecht[i - 1].km), utrecht.map((row) => row.airport.ident).join(' '));
ok('…and each says how far and which way from you', utrecht.every((row) => /^\d+ km [NESW]+ of you$/.test(row.from)),
  utrecht.map((row) => row.from).join(', '));
ok('near me on the airfield itself', you(byIdent.get('LFLB').lat, byIdent.get('LFLB').lon)[0].from === 'where you are');
const bigOnly = (airport) => airport.runways.some((runway) => (runway.lengthFt ?? 0) >= 9000 && runway.surface === 'hard');
ok('near me in an A380 keeps to runways that will do, where there are any',
  bigOnly(you(48.86, 2.35, { fits: bigOnly })[0].airport), you(48.86, 2.35, { fits: bigOnly }).map((row) => row.airport.ident).join(' '));
ok('near me in the middle of the South Atlantic still finds an island', you(-30, -15).length > 0);
let lonely = 0;
let asked = 0;
everyTown.forEach((each, i) => {
  if (i % 60) return;
  asked += 1;
  if (!(you(each.lat, each.lon)[0]?.km <= 150)) lonely += 1;
});
console.log(`  near me, from ${asked} towns on every continent: ${asked - lonely} have a field within 150 km`);
ok('near me finds a field within 150 km of 95 towns in a hundred', lonely / asked < 0.05, `${lonely} of ${asked} do not`);

// --- The way people actually type an airport: with the word "airport", with
// its code beside its town, the words the other way round — and with a slip
// of the finger. All of these found nothing.
{
  const firstOf = (query) => rowsFor(query)[0]?.airport.ident ?? null;
  for (const [query, ident] of [
    ['schiphol airport', 'EHAM'], ['amsterdam schiphol', 'EHAM'], ['Schiphol Amsterdam', 'EHAM'],
    ['jfk airport', 'KJFK'], ['new york jfk', 'KJFK'], ['paris cdg', 'LFPG'], ['heathrow london', 'EGLL'],
    ['flughafen zürich', 'LSZH'], ['aéroport de chambéry', 'LFLB'], ['FR-0278 airport', 'FR-0278'],
    ['tokyo narita', 'RJAA'], ['idlewild airport', 'KJFK'],
  ]) ok(`"${query}" is ${ident}`, firstOf(query) === ident, String(firstOf(query)));
  // "… airport" is the query without it: the same rows as the bare word.
  for (const word of ['paris', 'london', 'liege', 'innsbruck', 'ams']) {
    ok(`"${word} airport" gives what "${word}" gives`, idents(`${word} airport`).join() === idents(word).join(),
      `${idents(`${word} airport`).join(' ')} / ${idents(word).join(' ')}`);
  }
  // Two letters that say which one are not grammar: no Charles de Gaulle
  // behind the fields of Paris, Texas, no Maine behind Portland, Oregon.
  for (const [query, not] of [['paris tx', 'LFPG'], ['portland or', 'KPWM'], ['london on', 'EGLL']]) {
    ok(`"${query}" does not list ${not}`, idents(query).length > 0 && !idents(query).includes(not), idents(query).join(' '));
  }
  ok('"or tambo" is O.R. Tambo', firstOf('or tambo') === 'FAOR', String(firstOf('or tambo')));
  ok('"airport" alone is still a word to look for', idents('airport').length === 8);
  ok('one word finds what it found', top('schiphol').join() === 'EHAM' && top('qqzzxx').length === 0);
  ok('the query in one piece stays in front of the words apart',
    top('new york')[0] === 'KJFK' && top('san francisco')[0] === 'KSFO' && top('paris orly')[0] === 'LFPO');

  ok('one slip: left out, doubled, wrong, swapped', oneSlip('amsterdm', 'amsterdam') && oneSlip('pariss', 'paris')
    && oneSlip('barcelina', 'barcelona') && oneSlip('yrok', 'york'));
  ok('…and not two, and not the word itself', !oneSlip('amstrdm', 'amsterdam') && !oneSlip('paris', 'paris')
    && !oneSlip('yrko', 'york'));
  const forgiving = (query) => searchForgiving(query, (text) => searchAirports(text, 8), nearestAirports, { limit: 8 });
  for (const [query, meant, ident] of [
    ['amsterdm', 'amsterdam', 'EHAM'], ['barcelna', 'barcelona', 'LEBL'], ['heatrow', 'heathrow', 'EGLL'],
    ['new yrok', 'new york', 'KJFK'], ['los angles', 'los angeles', 'KLAX'], ['schipol airport', 'schiphol airport', 'EHAM'],
    ['syndey', 'sydney', 'YSSY'], ['Zürih', 'zurich', 'LSZH'],
  ]) {
    const got = forgiving(query);
    ok(`"${query}" is taken for "${meant}"`, got.meant === meant && got.rows[0]?.airport.ident === ident,
      `${got.meant}: ${got.rows[0]?.airport.ident}`);
  }
  ok('a word that is found is not respelt', forgiving('paris').meant === null && forgiving('tokio').meant === null
    && respell('paris').length === 0);
  ok('nonsense stays nothing', forgiving('qqzzxx').rows.length === 0 && forgiving('qqzzxx').meant === null);
  ok('a short word is left alone: four letters only swapped', respell('rmoe').join() === 'rome' && respell('rme').length === 0
    && respell('roma').length === 0 && respell('nomw').length === 0);

  const t4 = performance.now();
  const kinds = typedSurvey(list, everyTown, (query) => forgiving(query).rows, { fields: 12, places: 12 });
  const asked = Object.values(kinds).reduce((sum, kind) => sum + kind.asked, 0);
  for (const [kind, { asked: of, found, missed }] of Object.entries(kinds)) {
    console.log(`  typed, ${kind}: ${found} of ${of} in the first four rows${missed.length ? ` (not: ${missed.slice(0, 3).join(', ')})` : ''}`);
  }
  const share = (kind) => (kinds[kind] ? kinds[kind].found / kinds[kind].asked : 0);
  // Before: 0 %, 4 %, 9 %, 24 %, 3 %, 3 %, and 4 % and 0 % for the two slips.
  ok('code + "airport" finds the airport', share('code + airport') > 0.97);
  ok('town + code finds the airport', share('town + code') > 0.97);
  ok('town + "airport" finds a field there', share('town + airport') > 0.95);
  ok('a word of the name + "airport" finds it', share('name + airport') > 0.85);
  ok('town and name, either way round', share('town + name') > 0.97 && share('name + town') > 0.97);
  ok('a letter left out of a large town still finds it, 7 in 10', share('a letter left out') > 0.7);
  ok('two letters swapped, 8 in 10', share('two letters swapped') > 0.75);
  const eachTyped = (performance.now() - t4) / asked;
  console.log(`  typed: ${eachTyped.toFixed(1)} ms a query over ${asked}, misspelt ones included`);
  ok('…and stays a keystroke', eachTyped < 80, `${eachTyped.toFixed(1)} ms`);
}

// And the towns have to stay a keystroke too.
const t3 = performance.now();
const typed = ['utr', 'utre', 'utrecht', 'santa cruz de la sierra', 'new york', 'par', 'paris', 'qqzzxx'];
for (const query of typed) rowsFor(query);
const eachRows = (performance.now() - t3) / typed.length;
console.log(`  towns: ${landed.toFixed(1)} ms when the file lands, ${firstSearch.toFixed(0)} ms the first search, `
  + `${eachRows.toFixed(1)} ms per keystroke with the airfields`);
ok('the file landing costs no hitch', landed < 100, `${landed.toFixed(1)} ms`);
ok('a keystroke with towns stays under 80 ms', eachRows < 80, `${eachRows.toFixed(1)} ms`);

console.log(failed ? `\n${failed} of ${checks} checks FAILED` : `\ntest:search — ${checks} checks ok`);
process.exit(failed ? 1 : 0);
