// Clear night, one view per place, no network. Give the old renderer the
// benefit of always having selected a lighted runway if one is in range.
import { readFileSync, readdirSync } from 'node:fs';
import { useAirports, nearestAirports } from '../src/fly/airports.js';
import { approachEnds } from '../src/fly/approach.js';

import { nearbyRunways } from '../src/fly/lights.js';
import { LAMP_RANGE_M, runwayEdges } from '../src/fly/runwaylamps.js';

const read = path => JSON.parse(readFileSync('public/' + path));
const fields = useAirports(read('airports/index.json').airports, null, read('airports/runwayfixes.json').fields);
const towns = readdirSync('public/places').sort().filter(file => /^-?\d+_.*json$/.test(file))
  .flatMap(file => read('places/' + file).places)
  .filter(row => row[3] >= 15000)
  .map(([name, lat, lon, , , country]) => ({ name, lat, lon, country }));
let seed = 162;
function sample(pool) {
  return Array.from({length: 50}, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return pool.splice(Math.floor(seed / 2 ** 32 * pool.length), 1)[0];
  });
}
for (const countries of ['CA US MX', 'BR AR CL CO PE', 'FR DE IT ES GB PL', 'ZA KE TZ EG NG DZ MA', 'IN JP CN TH ID PH KR']) {
  const local = p => countries.split(' ').includes(p.country);
  for (const pool of [fields.filter(f => local(f) && !f.runways.some(r => r.lengthFt > 8000)
    && approachEnds(f).some(e => e.lighted)), towns.filter(local)]) {
    const places = sample(pool);
    let total = 0, before = 0, multiple = 0, after = 0, points = 0, sameField = 0;
    let example;
    for (const place of places) {
      const near = nearestAirports(place.lat, place.lon, 60, LAMP_RANGE_M / 1000);
      const strips = near.flatMap(f => approachEnds(f, 0).filter(e => e.low && e.lighted));
      const extra = nearbyRunways(place, strips[0], LAMP_RANGE_M);
      after += Math.min(1, strips.length) + extra.length;
      sameField += extra.filter(e => e.ident === strips[0]?.ident).length;
      points += extra.reduce((n, e) => n + runwayEdges(e).length, 0);
      total += strips.length;
      before += Math.min(1, strips.length);
      if (strips.length > 1) {
        multiple++;
        example ??= [place.ident ?? place.name, place.lat, place.lon, strips.map(e => e.ident + '/' + e.runway).join(',')];
      }
    }
    console.log(countries, places[0].ident ? 'fields' : 'towns', {total, before, multiple, after, sameField, points}, example);
  }
}
