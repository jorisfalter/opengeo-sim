// `?time=` and `?cloud=` read the way a pilot writes them.
//
//   npm run test:pilotparams      seconds, no network
//
// `?time=22:30` is half past ten on the field's clock, whichever zone the
// browser is in; `?time=22:30Z` is UTC. `?cloud=OVC013` is a METAR, thirteen
// hundred feet; `?cloud=SCT2500` is feet written out, as every documented
// link has it. The zone lookup is faked here: what is checked is the
// arithmetic and the fallback, not Open-Meteo.
import { readFileSync } from 'node:fs';

import {
  DEFAULT_TIME, askZone, cloudsFromParam, fieldInstant, lightInstant, morningInstant, nauticalOffset, parseClock, zoneOffset,
} from '../src/fly/pilotparams.js';
import { hourShare, localHour } from '../src/fly/movements.js';
import { sunPosition } from '../src/fly/sun.js';

let bad = 0;
const is = (what, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) bad += 1;
  console.log(`${ok ? '  ok ' : '  XX '} ${what}: ${JSON.stringify(got)}${ok ? '' : ` (verwacht ${JSON.stringify(want)})`}`);
};
const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
const at = (clock, field, now) => iso(fieldInstant(parseClock(clock), field, Date.parse(now)));

console.log('Wat als klok gelezen wordt');
is('22:30', parseClock('22:30'), { hours: 22, minutes: 30, utc: false });
is('7:05', parseClock('7:05'), { hours: 7, minutes: 5, utc: false });
is('22:30Z', parseClock('22:30Z'), { hours: 22, minutes: 30, utc: true });
is('24:00 is geen klok', parseClock('24:00'), null);
is('now is geen klok', parseClock('now'), null);
is('een ISO-tijd is geen klok', parseClock('2026-06-21T20:10:00Z'), null);

console.log('De zone van het veld');
// Jackson Hole in winter, MST, asked at eleven in the morning there.
is('KJAC 22:30', at('22:30', { zone: 'America/Denver', lon: -110.74 }, '2026-12-24T18:00:00Z'), '2026-12-25T05:30:00Z');
is('KJAC 22:30 zonder zone (lengtegraad)', at('22:30', { lon: -110.74 }, '2026-12-24T18:00:00Z'), '2026-12-25T05:30:00Z');
// Schiphol in summer: CEST, not the nautical +1 its longitude gives.
is('EHAM 22:30 in juli', at('22:30', { zone: 'Europe/Amsterdam', lon: 4.76 }, '2026-07-01T10:00:00Z'), '2026-07-01T20:30:00Z');
// Without the zone the fallback is the nautical one, which here is UTC.
is('EHAM zonder zone is twee uur mis', at('22:30', { lon: 4.76 }, '2026-07-01T10:00:00Z'), '2026-07-01T22:30:00Z');
// India is on the half hour.
is('VABB 06:00', at('06:00', { zone: 'Asia/Kolkata', lon: 72.87 }, '2026-12-24T12:00:00Z'), '2026-12-24T00:30:00Z');
// Already the 25th in Tokyo while it is the 24th in UTC: "today" is the field's.
is('RJTT 22:30, vandaag is daar al morgen', at('22:30', { zone: 'Asia/Tokyo', lon: 139.78 }, '2026-12-24T20:00:00Z'), '2026-12-25T13:30:00Z');
// The night the clocks go forward: asked at 01:30 CET, ten o'clock is CEST.
is('EHAM 10:00 op de ochtend van de zomertijd', at('10:00', { zone: 'Europe/Amsterdam', lon: 4.76 }, '2026-03-29T00:30:00Z'), '2026-03-29T08:00:00Z');
is('22:30Z is UTC, waar ook', at('22:30Z', { zone: 'America/Denver', lon: -110.74 }, '2026-12-24T18:00:00Z'), '2026-12-24T22:30:00Z');
is('een onbekende zone valt terug op de lengtegraad', at('12:00', { zone: 'Mars/Olympus', lon: 30 }, '2026-12-24T09:00:00Z'), '2026-12-24T10:00:00Z');
is('UTC zelf', zoneOffset('UTC', Date.parse('2026-12-24T00:00:00Z')), 0);
is('nautische zone bij -110,74', nauticalOffset(-110.74), -420);

console.log('Wat het aan de zon doet');
// The TODO's own example: ?time=22:00 on an American field. Read in a
// browser in Amsterdam it was 21:00Z, two in the afternoon in Wyoming.
const kjac = { lat: 43.607, lon: -110.738 };
const elevation = (ms) => sunPosition(new Date(ms), kjac.lat, kjac.lon).elevationDeg;
const before = elevation(Date.parse('2026-12-24T21:00:00Z'));
const after = elevation(fieldInstant(parseClock('22:00'), { zone: 'America/Denver', lon: kjac.lon }, Date.parse('2026-12-24T18:00:00Z')));
console.log(`      KJAC ?time=22:00: zon was ${before.toFixed(1)}°, is nu ${after.toFixed(1)}°`);
is('KJAC 22:00 is nacht (zon onder -18°)', after < -18, true);
is('en was dag', before > 10, true);

console.log('Zonder ?time=: dezelfde ochtend op elk veld');
// The default was one instant for the whole world: morning at Chambéry,
// twenty past two at night at Jackson Hole.
const base = Date.parse(DEFAULT_TIME);
const sunAt = (ms, lat, lon) => sunPosition(new Date(ms), lat, lon).elevationDeg;
is('Chambéry houdt zijn eigen ochtend', iso(morningInstant(5.8802)), iso(base));
is('Schiphol: vier en een halve minuut later', Math.round((morningInstant(4.76) - base) / 1000), 269);
is('geen lengtegraad: de oude tijd', morningInstant(undefined), base);
is('KJAC was nacht', sunAt(base, kjac.lat, kjac.lon) < -18, true);
const kjacSun = sunAt(morningInstant(kjac.lon), kjac.lat, kjac.lon);
console.log(`      KJAC zonder ?time=: zon was ${sunAt(base, kjac.lat, kjac.lon).toFixed(1)}°, is nu ${kjacSun.toFixed(1)}°`);
is('KJAC is nu ochtend (zon boven 20°)', kjacSun > 20, true);
is('over de datumgrens geen dag verschil', Math.abs(morningInstant(179.9) - morningInstant(-179.9)) < 60000, true);
is('360° verder is hetzelfde veld', morningInstant(365.8802), base);
{
  // Every field in the index: where the sun stands and how busy the hour is.
  const { airports } = JSON.parse(readFileSync(new URL('../public/airports/index.json', import.meta.url), 'utf8'));
  const count = (instantOf) => {
    let night = 0; let low = 0; let quiet = 0;
    for (const [, , lat, lon] of airports) {
      const ms = instantOf(lon);
      const sun = sunAt(ms, lat, lon);
      if (sun < -6) night += 1;
      if (sun < 10) low += 1;
      if (hourShare(localHour(lon, ms / 1000)) < 0.03) quiet += 1;
    }
    return { night, low, quiet };
  };
  const was = count(() => base);
  const now = count(morningInstant);
  console.log(`      ${airports.length} velden: nacht ${was.night} -> ${now.night}, zon onder 10° ${was.low} -> ${now.low}, `
    + `minder dan half zo druk als de ochtend ${was.quiet} -> ${now.quiet}`);
  is('de helft van de velden begon in het donker', was.night > airports.length * 0.45, true);
  is('nu geen enkel', now.night, 0);
  // Above 72° north or south the sun of late September is low all day.
  is('zon onder 10° alleen nog bij de polen', now.low < airports.length * 0.002, true);
  is('en overal het verkeer van de ochtend', now.quiet, 0);

  console.log('De knoppen van het startmenu: ochtend, zonsondergang, nacht');
  is('ochtend is de standaard', lightInstant('morning', kjac.lat, kjac.lon), morningInstant(kjac.lon));
  const suns = (light) =>
    airports.map(([, , lat, lon]) => sunAt(lightInstant(light, lat, lon), lat, lon));
  // Bar the south pole, where the sun goes round at three degrees that day.
  const low = suns('sunset');
  is('zonsondergang: de zon staat overal tussen 1,5° en 2°',
    low.filter((sun) => !(sun > 1.5 && sun <= 2)).length <= 1, true);
  const dark = suns('night').filter((sun) => sun >= -6).length;
  console.log(`      nacht: ${dark} velden niet donker`);
  is('nacht is overal nacht, op een handvol poolvelden na', dark < 10, true);
  is('met nog verkeer in de lucht', airports.every(([, , lat, lon]) =>
    hourShare(localHour(lon, lightInstant('night', lat, lon) / 1000)) > 0.03), true);
  is('zonder plaats geen eindeloze lus', Number.isFinite(lightInstant('sunset', undefined, undefined)), true);
}

console.log('?cloud=');
is('OVC013 is METAR: 1300 ft', cloudsFromParam('OVC013'), [{ cover: 'OVC', baseFt: 1300 }]);
is('BKN003', cloudsFromParam('BKN003'), [{ cover: 'BKN', baseFt: 300 }]);
is('SCT2500,OVC28000 blijft voeten', cloudsFromParam('SCT2500,OVC28000'), [
  { cover: 'SCT', baseFt: 2500 },
  { cover: 'OVC', baseFt: 28000 },
]);
is('OVC1300 (docs) blijft 1300', cloudsFromParam('OVC1300'), [{ cover: 'OVC', baseFt: 1300 }]);
is('sct035, ovc100', cloudsFromParam('sct035, ovc100'), [
  { cover: 'SCT', baseFt: 3500 },
  { cover: 'OVC', baseFt: 10000 },
]);
is('BKN25 is twee-vijf: 2500', cloudsFromParam('BKN25'), [{ cover: 'BKN', baseFt: 2500 }]);
is('cloud=0 is niets', cloudsFromParam('0'), []);
is('geen parameter', cloudsFromParam(null), []);

console.log('De zone opvragen');
const answer = (body, ok = true) => async () => ({ ok, json: async () => body });
is('Open-Meteo antwoordt', await askZone(43.6, -110.7, { fetch: answer({ timezone: 'America/Denver' }) }), 'America/Denver');
is('onzin-zone', await askZone(43.6, -110.7, { fetch: answer({ timezone: 'Nergens/Niets' }) }), null);
is('HTTP 429', await askZone(43.6, -110.7, { fetch: answer({}, false) }), null);
is('netwerkfout', await askZone(43.6, -110.7, { fetch: async () => { throw new Error('offline'); } }), null);
const hang = (url, { signal }) =>
  new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
const t0 = Date.now();
is('hangt: geeft op', await askZone(43.6, -110.7, { fetch: hang, timeoutMs: 200 }), null);
is('binnen de tijd', Date.now() - t0 < 1000, true);
is('geen positie', await askZone(NaN, 0, { fetch: answer({ timezone: 'UTC' }) }), null);

if (bad) {
  console.log(`\n${bad} fout`);
  process.exit(1);
}
console.log('\nalles goed');
