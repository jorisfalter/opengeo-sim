// How people type an airfield, measured over the real index: the count that
// `npm run test:search` prints and holds a floor under.
import { kmTo } from '../../src/fly/gazetteer.js';

const GENERIC = new Set(('airport international intl regional municipal field airfield aerodrome air base airbase '
  + 'county city de la le el al of the and san santa st saint new north south east west general').split(' '));
const foldPlain = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Runs the ways a visitor names a large airport through `rowsFor` and counts
 * how often the field (or, for a town, a field within 150 km) is in the first
 * four rows, which is what shows without scrolling.
 */
export function typedSurvey(list, towns, rowsFor, { fields = 3, places = 4 } = {}) {
  const big = list.filter((a) => a.iata && a.city && Math.max(0, ...a.runways.map((r) => r.lengthFt ?? 0)) >= 8000);
  const kinds = {};
  const count = (kind, hit, query) => {
    const k = (kinds[kind] ??= { asked: 0, found: 0, missed: [] });
    k.asked += 1;
    if (hit) k.found += 1;
    else if (k.missed.length < 6) k.missed.push(query);
  };
  const top = (query) => rowsFor(query).slice(0, 4).map((row) => row.airport);
  big.forEach((airport, i) => {
    if (i % fields) return;
    const city = foldPlain(airport.city.replace(/\s*\(.*$/, ''));
    const own = foldPlain(airport.name).split(' ')
      .filter((word) => word.length >= 5 && !GENERIC.has(word) && !city.split(' ').includes(word))
      .sort((a, b) => b.length - a.length)[0];
    const self = (query) => top(query).includes(airport);
    const nearby = (query) => top(query).some((hit) => kmTo(hit, airport.lat, airport.lon) <= 150);
    count('code + airport', self(`${airport.iata} airport`), `${airport.iata} airport`);
    count('town + code', self(`${city} ${airport.iata}`), `${city} ${airport.iata}`);
    count('town + airport', nearby(`${city} airport`), `${city} airport`);
    if (own) {
      count('name + airport', self(`${own} airport`), `${own} airport`);
      count('town + name', self(`${city} ${own}`), `${city} ${own}`);
      count('name + town', self(`${own} ${city}`), `${own} ${city}`);
    }
  });
  // One slip of the finger in a large town's name: a letter left out, two
  // swapped, one doubled.
  const large = towns.filter((town) => town.size >= 55 && /^[a-z ]{7,}$/.test(town.text));
  large.forEach((town, i) => {
    if (i % places) return;
    const t = town.text;
    const at = Math.floor(t.length / 2) + (t[Math.floor(t.length / 2)] === ' ' ? 1 : 0);
    const near = (query) => top(query).some((hit) => kmTo(hit, town.lat, town.lon) <= 150);
    const dropped = t.slice(0, at) + t.slice(at + 1);
    const swapped = t.slice(0, at) + t[at + 1] + t[at] + t.slice(at + 2);
    if (near(t)) {
      count('a letter left out', near(dropped), dropped);
      if (t[at + 1] && t[at + 1] !== ' ' && t[at] !== t[at + 1]) count('two letters swapped', near(swapped), swapped);
    }
  });
  return kinds;
}
