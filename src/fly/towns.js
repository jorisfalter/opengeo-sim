// A town typed into the search box, and the airfields to fly it from.
//
// The search knew airfields: by code, by name, and by the town OurAirports
// files them under. That is the town an airport is *named for*, which is a
// short list. Measured over GeoNames, with the names file loaded: of the 561
// cities of a million people 123 found no airfield at all (Bekasi, Depok,
// Callao), of the towns of 100,000 to 300,000 six in ten, and a visitor's
// first idea is very often "let me fly over where I live".
//
// So the towns are here too — the 31,807 of 15,000 people and more, from the
// same GeoNames cells the map and the where-am-I card read
// (scripts/build-town-search.mjs) — and a town answers with the airfields
// around it. Asked for at the third letter of the first search and never by
// a visitor who rolls the dice.
//
// A town is in GeoNames under one name, which is mostly the English one, and
// a visitor types their own: "den haag", "bruxelles", "genève", "москва" and
// "東京" found nothing. So a town also carries what else it is called — in the
// languages of its own country, and for a large city in its neighbours' — and
// answers to those as well.
//
// No DOM and no Cesium in here. Like the names file it is optional: a copy of
// the site without it searches the way it always did.
import { asset, fetchData } from '../base.js';
import { bearingFrom, kmTo } from './gazetteer.js';
import { airportTexts, withoutFiller } from './airports.js';
import { isMilitary } from './military.js';

const FT = 0.3048;

// The same folding the airfield search does (accents and punctuation do not
// count), and one thing more: "st gallen", "st. louis" and "saint petersburg"
// are typed every way round, and GeoNames spells each town only one way.
const SHORT = { saint: 'st', sankt: 'st', sint: 'st', sainte: 'ste', mount: 'mt', fort: 'ft' };
const LONG = /\b(?:saint|sankt|sint|sainte|mount|fort)\b/g;
// `keep` is for folding a whole region of the file at once, where `;` and `|`
// are what holds the towns apart.
const fold = (text, keep) => {
  const lower = text.toLowerCase();
  // Plain letters need none of the Unicode work, and that is most of the file.
  const plain = /^[\x20-\x7e]*$/.test(lower)
    ? lower.replace(keep ? /[^a-z0-9;|]+/g : /[^a-z0-9]+/g, ' ')
    : lower
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .replace(keep ? /[^\p{L}\p{N};|]+/gu : /[^\p{L}\p{N}]+/gu, ' ');
  return plain.replace(LONG, (word) => SHORT[word]);
};
export const foldTown = (text) => fold(text, false).trim();

// What people call the two countries whose name nobody types in full.
const ALSO = { US: 'usa america', GB: 'uk britain england scotland wales' };
// "Portland OR", "Paris TX": the fifty states are typed as two letters more
// often than in full.
const STATES = Object.fromEntries(
  ('Alabama AL,Alaska AK,Arizona AZ,Arkansas AR,California CA,Colorado CO,Connecticut CT,Delaware DE,'
    + 'Florida FL,Georgia GA,Hawaii HI,Idaho ID,Illinois IL,Indiana IN,Iowa IA,Kansas KS,Kentucky KY,'
    + 'Louisiana LA,Maine ME,Maryland MD,Massachusetts MA,Michigan MI,Minnesota MN,Mississippi MS,'
    + 'Missouri MO,Montana MT,Nebraska NE,Nevada NV,New Hampshire NH,New Jersey NJ,New Mexico NM,'
    + 'New York NY,North Carolina NC,North Dakota ND,Ohio OH,Oklahoma OK,Oregon OR,Pennsylvania PA,'
    + 'Rhode Island RI,South Carolina SC,South Dakota SD,Tennessee TN,Texas TX,Utah UT,Vermont VT,'
    + 'Virginia VA,Washington WA,West Virginia WV,Wisconsin WI,Wyoming WY,District of Columbia DC')
    .split(',').map((entry) => [entry.slice(0, -3), entry.slice(-2)]),
);
let regionNames;
const countryName = (code) => {
  try {
    regionNames ??= new Intl.DisplayNames(['en'], { type: 'region' });
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
};

// One entry per region of a country, as the file has them, and nothing worked
// out until a search needs it. Splitting 31,807 rows and folding 31,807 names
// when the file lands was a third of a second in which the page did nothing;
// a search reads the regions as text instead, and only takes apart the few
// that have the letters in them.
let places = null;
let folded = false;
let asking = null;

/** For tests and tools with the file in hand: the parsed search.json. */
export function useTowns(data) {
  places = [];
  folded = false;
  for (const [code, regions] of Object.entries(data?.towns ?? {})) {
    for (const [region, raw] of Object.entries(regions)) {
      places.push({ code, region, raw, text: null, towns: null, country: null, where: null });
    }
  }
  return places.length;
}

const countryOf = (place) => (place.country ??= countryName(place.code));
/** Everything after the name that may be typed to say which Springfield. */
const whereOf = (place) =>
  (place.where ??= ` ${foldTown(
    `${place.region} ${place.code === 'US' ? STATES[place.region] ?? '' : ''} ${countryOf(place)} ${place.code} ${ALSO[place.code] ?? ''}`,
  )} `);

const townsOf = (place) => {
  if (!place.towns) {
    const texts = place.text.split('|');
    place.towns = place.raw.split('|').map((row, i) => {
      const [name, lat, lon, size] = row.split(';');
      // Name, position, size, and then whatever else the town is called.
      const [text, , , , ...also] = texts[i].split(';').map((part) => part.trim());
      return { name, lat: lat / 100, lon: lon / 100, size: Number(size), place, text, also };
    });
  }
  return place.towns;
};

/** Every town, for a test that wants to walk them. */
export function allTowns() {
  if (!places) return [];
  for (const place of places) place.text ??= fold(place.raw, true);
  folded = true;
  return places.flatMap(townsOf);
}

export const townsReady = () => places !== null;

/** For a test that wants to load them a second time. */
export function forgetTowns() {
  places = null;
  asking = null;
  folded = false;
}

/**
 * Fetches the towns once. Never rejects: resolves true when they are here,
 * false when they cannot be had — a connection that dropped is asked again at
 * the next keystroke, a copy of the site without the file is not asked twice.
 */
export function loadTowns({ at = asset, fetchImpl, wait } = {}) {
  if (places) return Promise.resolve(places.length > 0);
  asking ??= fetchData(at('places/search.json'), { tries: 2, fetchImpl, wait })
    .then(async (data) => {
      useTowns(data);
      // Folding 778 kB of names is the one expensive thing here, so it is
      // done before anybody searches and a few milliseconds at a time.
      const mine = places;
      let since = performance.now();
      for (const place of mine) {
        place.text ??= fold(place.raw, true);
        if (performance.now() - since > 6) {
          await new Promise((resolve) => { setTimeout(resolve, 0); });
          since = performance.now();
        }
      }
      return mine.length > 0;
    })
    .catch((error) => {
      if (error?.answered) useTowns(null);
      else asking = null;
      return false;
    });
  return asking;
}

/**
 * The towns a query names, best first: "depok", "new york", "st gallen",
 * "springfield illinois", "paris tx", "san jose costa rica".
 *
 * The town comes first in what is typed and whatever follows it has to be
 * found in the region or the country, so the query is cut at every space,
 * longest town name first. A whole name beats a name that begins with the
 * words, that beats a name that begins with the letters, that beats a later
 * word of a name ("moritz"); within each, the larger town.
 */
export const searchTowns = (query, limit = 3) => rankedTowns(query, limit).map((hit) => hit.town);

/**
 * Whether a query is long enough to name a town. Three letters — two only
 * match the start of a code — except in a script that writes a whole town in
 * two signs: 東京, 北京, 서울.
 */
export const namesATown = (query) => {
  const q = foldTown(query ?? '');
  return q.length >= 3 || (q.length === 2 && /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff]/.test(q));
};

// Where a town found by another of its names stands among the towns found by
// their own (0 the whole name, 1 its first words, 2 its first letters, 3 a
// later word). Called this outright goes first: "monaco" is Monaco, and then
// Munich, which is Monaco to an Italian. And the beginning of another name
// goes behind the beginning of a town's own: "pari" is Paris on its way, not
// Porirua, which is Pari-ā-Rua in Māori.
const OTHER_NAME = [0.5, 2.3, 2.6];

/** How well a name answers what was typed: 0 best, null not at all. */
const rankOf = (text, head, headWord, inside) => {
  if (text === head) return 0;
  if (text.startsWith(headWord)) return 1;
  if (text.startsWith(head)) return 2;
  return inside && text.includes(inside) ? 3 : null;
};

function rankedTowns(query, limit) {
  const q = foldTown(query ?? '');
  if (!places || !namesATown(q)) return [];
  if (!folded) {
    // Whatever loadTowns has not got to yet; all of it for useTowns.
    for (const place of places) place.text ??= fold(place.raw, true);
    folded = true;
  }
  const words = q.split(' ');
  for (let cut = words.length; cut >= 1; cut -= 1) {
    const head = words.slice(0, cut).join(' ');
    if (!namesATown(head)) break;
    const headWord = `${head} `;
    const inside = ` ${head}`;
    const tail = words.slice(cut).map((word) => ` ${word}`);
    const found = [];
    for (const place of places) {
      // Nearly every region fails here, on one test.
      if (!place.text.includes(head)) continue;
      if (tail.length && !tail.every((word) => whereOf(place).includes(word))) continue;
      for (const town of townsOf(place)) {
        const rank = rankOf(town.text, head, headWord, inside);
        // What else the town is called: "den haag", "bruxelles", "東京". A
        // later word of one of those is not looked for — forty names for
        // Moscow have a great many later words between them.
        let as = null;
        for (const text of town.also) {
          const one = rankOf(text, head, headWord, null);
          if (one !== null && (as === null || one < as)) as = one;
        }
        if (rank === null && as === null) continue;
        const other = as !== null && (rank === null || OTHER_NAME[as] < rank);
        found.push({ town, rank: other ? OTHER_NAME[as] : rank, other });
      }
    }
    if (found.length) return found.sort((x, y) => x.rank - y.rank || y.town.size - x.town.size).slice(0, limit);
  }
  return [];
}

/** "West Java, Indonesia", to say which Depok; a city state is only its country. */
export const townWhere = (town) =>
  [...new Set([town.place.region, countryOf(town.place)])].filter((part) => part && part !== town.name).join(', ');

const longest = (airport) => Math.max(0, ...(airport.runways ?? []).map((runway) => runway.lengthFt ?? 0));

/**
 * The airfields to offer for a town: `[{ airport, km, from }]`, nearest
 * first, where `from` is "24 km NW of Depok".
 *
 * Nearest is not the whole answer. The field nearest the middle of Utrecht is
 * 700 m of grass, and somebody who typed "utrecht" should be offered
 * Schiphol as well. So distance counts against the length of the runway — the
 * way the where-am-I card lets a city outweigh a nearer village. An air base
 * (the photograph is often blurred, and the dice leave them out for it) and a
 * field the chosen aeroplane cannot use go behind the others, and a field
 * three times worse than the best is not offered at all: the third nearest
 * airport to Leiden is not an answer to "leiden".
 *
 * `nearest(lat, lon, count, km)` is `nearestAirports`; `fits(airport)` says
 * whether the aeroplane can use it, and may be left out.
 */
export function fieldsNear(town, nearest, { count = 3, withinKm = 150, fits = () => true } = {}) {
  const scored = nearest(town.lat, town.lon, 60, withinKm)
    .map((airport) => {
      const km = kmTo(airport, town.lat, town.lon);
      const metres = Math.max(300, longest(airport) * FT);
      const handicap = (fits(airport) ? 1 : 6) * (isMilitary(airport.ident, airport.name) ? 3 : 1);
      return { airport, km, score: ((km + 6) / Math.sqrt(metres / 1000)) * handicap };
    })
    .sort((a, b) => a.score - b.score);
  return scored
    .filter((entry) => entry.score <= 3 * scored[0].score)
    .slice(0, count)
    .sort((a, b) => a.km - b.km)
    .map(({ airport, km }) => ({
      airport,
      km,
      from: km < 1.5 ? `at ${town.name}` : `${Math.round(km)} km ${bearingFrom(town, airport.lat, airport.lon)} of ${town.name}`,
    }));
}

/**
 * The airfields around a visitor who let the browser say where they are:
 * `fieldsNear` for a place called "you", with more rows, because nothing else
 * is in the list. Somebody in the outback or on an island gets the nearest
 * there is rather than an empty list, so the circle grows until it holds one.
 */
export function fieldsNearYou({ lat, lon }, nearest, { count = 6, fits } = {}) {
  const you = { name: 'you', lat, lon };
  for (const withinKm of [150, 600, 2500]) {
    const rows = fieldsNear(you, nearest, { count, withinKm, fits });
    if (rows.length) return rows.map((row) => (row.km < 1.5 ? { ...row, from: 'where you are' } : row));
  }
  return [];
}

/**
 * What the search box shows: the airfields the airfield search found for the
 * query (`airports`, in its order) and the fields around the towns the query
 * names, as `[{ airport, from, town }]` — `from` and `town` only on a field
 * that is there for its town. No field twice.
 *
 * Which comes first matters, because four rows show without scrolling. An
 * airfield that carries the query as a whole word — its code, "Lima" in
 * "Lima, Peru" — is what was asked for and stays on top, in the order it
 * came. A town of exactly that name comes next, before the airfields that
 * merely have the letters in them: "gent" is Ghent, not eight fields from
 * Port-Gentil to Argentina. The first town gets up to three fields, the next
 * ones one each. A town found by a name from another language goes before
 * the airfields elsewhere that carry the word (see `meant` below).
 */
export function searchRows(query, airports, nearest, { limit = 8, fits } = {}) {
  const full = foldTown(query ?? '');
  // "schiphol airport" asks for Schiphol and "paris airport" for Paris: the
  // word for an airport is not part of the name of either.
  const q = withoutFiller(full);
  const coded = (airport) => airport.ident.toLowerCase() === q || (airport.iata ?? '').toLowerCase() === q;
  const whole = ` ${q} `;
  const named = (airport) =>
    coded(airport)
    || ` ${foldTown(`${airport.name} | ${airport.city ?? ''} | ${airport.other ?? ''}`)} `.includes(whole);
  const asTyped = rankedTowns(full, 3);
  const ranked = asTyped.length || q === full ? asTyped : rankedTowns(q, 3);
  const near = (wholeName) => {
    const rows = [];
    ranked.forEach(({ town, rank }, nth) => {
      if ((rank <= 1) !== wholeName) return;
      rows.push(...fieldsNear(town, nearest, { fits }).slice(0, nth === 0 ? 3 : 1).map((row) => ({ ...row, town })));
    });
    return rows;
  };
  // "roma" and "wien" name no town outright, but they are what Rome and
  // Vienna are called at home. The airfields are filed in English, so the
  // ones that carry such a word are the airport of Roma in Queensland and one
  // in Alaska named after Ralph Wien, and they stood above the city that was
  // asked for. Only an airfield at that city stays in front of it — and one
  // whose code is what was typed, which is nobody's town.
  const [best] = ranked;
  const meant = best && best.other && best.rank === OTHER_NAME[0] ? best.town : null;
  const there = (airport) => !meant || coded(airport) || kmTo(airport, meant.lat, meant.lon) <= 150;
  const plain = airports.map((airport) => ({ airport }));
  const seen = new Set();
  const rows = [];
  for (const row of [
    ...plain.filter((row) => named(row.airport) && there(row.airport)),
    ...(meant ? near(true) : []),
    ...plain.filter((row) => named(row.airport) && !there(row.airport)),
    ...(meant ? [] : near(true)),
    ...plain.filter((row) => !named(row.airport)),
    ...near(false),
  ]) {
    if (seen.has(row.airport.ident)) continue;
    seen.add(row.airport.ident);
    rows.push(row);
  }
  return rows.slice(0, limit);
}

// ---------------------------------------------------------------- one slip
//
// "amsterdm", "barcelna", "heatrow": one letter left out, doubled, wrong or
// swapped with its neighbour, and the box said "no airfield or town", which
// reads as "this simulator does not have Amsterdam". Measured over the towns
// of 300,000 people and more, a letter left out of the middle of the name:
// 13 of 339 still found a field near the town, and none of 327 with two
// letters swapped.

// Shorter than this and one letter is too much of the word: "rome" is one
// slip from "nome", "roma", "home" and "rose".
const SLIP_FROM = 5;

/** True when `typed` is `word` with one slip of the finger in it. */
export function oneSlip(typed, word) {
  const a = typed.length;
  const b = word.length;
  if (Math.abs(a - b) > 1 || typed === word) return false;
  let i = 0;
  while (i < a && i < b && typed[i] === word[i]) i += 1;
  if (a < b) return typed.slice(i) === word.slice(i + 1);
  if (a > b) return typed.slice(i + 1) === word.slice(i);
  if (typed.slice(i + 1) === word.slice(i + 1)) return true;
  return typed[i] === word[i + 1] && typed[i + 1] === word[i] && typed.slice(i + 2) === word.slice(i + 2);
}

const sameLetters = (a, b) => [...a].sort().join('') === [...b].sort().join('');

// Every word of a town or an airfield that begins with a given letter. Read
// out of the folded texts a letter at a time, and only once a search has
// found nothing: taking 31,807 towns apart to list their words was half a
// second in which the page stood still.
let spellings = new Map();
let spellingsOf = [];
const wordsFrom = (letter) => {
  const texts = airportTexts();
  if (spellingsOf[0] !== places || spellingsOf[1] !== texts) {
    spellings = new Map();
    spellingsOf = [places, texts];
  }
  let words = spellings.get(letter);
  if (!words) {
    words = new Set();
    // A word ends at a space, or at the `;` and `|` that hold the towns apart.
    const safe = letter.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
    const from = new RegExp(`(?:^|[ ;|])(${safe}[^ ;|]{${SLIP_FROM - 2},})`, 'g');
    const read = (text) => {
      for (const found of text.matchAll(from)) words.add(found[1]);
    };
    for (const text of texts) read(text);
    for (const place of places ?? []) read((place.text ??= fold(place.raw, true)));
    spellings.set(letter, words);
  }
  return words;
};

/**
 * The query with its misspelt words put right: up to three spellings, the
 * likeliest first, and none when there is nothing to put right. A word is
 * only touched when no town or airfield has it, and then it becomes a word
 * one slip away that begins with the same letter — people get the first
 * letter right — the word of the largest town first. Four letters are only
 * ever two swapped ("yrok"). The spellings differ in the first misspelt
 * word: "los angles" is one slip from "angels" as well as from "angeles",
 * and only the search can tell which was meant.
 */
export function respell(query) {
  const typed = foldTown(query ?? '').split(' ');
  let choices = null;
  const words = typed.map((word) => {
    if (word.length < SLIP_FROM - 1) return word;
    const known = wordsFrom(word[0]);
    if (known.has(word)) return word;
    const like = [...known]
      .filter((other) => oneSlip(word, other) && (word.length >= SLIP_FROM || sameLetters(word, other)))
      .map((other) => [other, rankedTowns(other, 1)[0]?.town.size ?? 0])
      .sort((x, y) => y[1] - x[1])
      .slice(0, 3)
      .map(([other]) => other);
    if (!like.length) return word;
    if (choices) return like[0];
    choices = like;
    return null;
  });
  return (choices ?? []).map((choice) => words.map((word) => word ?? choice).join(' '));
}

/**
 * `searchRows`, and when that finds nothing, once more with the spelling put
 * right. `search` is the airfield search (`searchAirports` with its limit).
 * Returns { rows, meant }: `meant` is what was searched for instead, so the
 * page can say so, and null when the query was searched as typed.
 */
export function searchForgiving(query, search, nearest, options) {
  const rows = searchRows(query, search(query), nearest, options);
  if (rows.length) return { rows, meant: null };
  for (const meant of respell(query)) {
    const again = searchRows(meant, search(meant), nearest, options);
    if (again.length) return { rows: again, meant };
  }
  return { rows, meant: null };
}
