#!/usr/bin/env node
// Does a weather module that could not reach a station ask again?
//
// Found by photographing the same point over JFK twice. The first frame read
// the real KJFK observation four kilometres away; the second read "model".
// A curl against the same bounding box seconds later answered with fourteen
// stations, KJFK among them. One request that did not come back had put
// forecast weather on the glass, marked it fresh for ten minutes, and told
// the pilot there was no station nearby — which was false, and was the one
// sentence that would have sent someone looking.
//
// Three things are checked here, and the first two are the fix:
//
//   1. after a failed request, a minute later it asks again and gets the
//      station;
//   2. inside that minute it does not ask again, so a flaky proxy is not
//      hammered;
//   3. after an *empty* answer — the service saying there is genuinely no
//      station in this box — a minute later it does NOT ask again, because
//      that answer is a fact about the place and keeps for the full ten.
//
// Run: node scripts/test-weather-retry.mjs
import { createWeather, MODEL_VIS_FLOOR_M } from '../src/fly/weather.js';

const AT = { lat: 40.64, lon: -73.78 };

const METAR_ROW = {
  icaoId: 'KJFK', name: 'John F Kennedy Intl, NY, US',
  lat: 40.64, lon: -73.76, elev: 3, reportTime: '2026-12-06T14:51:00.000Z',
  wdir: 50, wspd: 14, altim: 1027, temp: 6.7, dewp: 1.1, visib: '10+',
  clouds: [{ cover: 'BKN', base: 2600 }],
};

const MODEL = {
  latitude: 40.64, longitude: -73.78, elevation: 3,
  current: {
    time: '2026-12-06T14:50', wind_speed_10m: 8.2, wind_direction_10m: 79,
    wind_gusts_10m: 12, pressure_msl: 1025, temperature_2m: 6.7,
    dew_point_2m: 3.3, cloud_cover: 90, cloud_cover_low: 90,
    cloud_cover_mid: 10, cloud_cover_high: 30, visibility: 23500,
    precipitation: 0, snowfall: 0,
  },
};

const ok = (body) => ({ ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body });
const empty = { ok: true, status: 204, text: async () => '', json: async () => null };

let now = Date.parse('2026-12-06T14:51:00Z');
const realNow = Date.now;
Date.now = () => now;
// Put the clock back whatever happens. Restoring it only on the way out of a
// clean run means that the first unexpected throw — a stub shape that drifts
// away from fromModel, say — loses both the clock and the summary, and leaves
// a bare unhandled rejection where a list of failed checks should be. Found
// by review.
process.on('exit', () => { Date.now = realNow; });

let asked = [];
let metarAnswer = 'fail';
globalThis.fetch = async (url) => {
  const where = String(url).startsWith('/metar') ? 'metar' : 'model';
  asked.push(where);
  if (where === 'model') return ok(MODEL);
  if (metarAnswer === 'fail') throw new Error('network is gone');
  if (metarAnswer === 'empty') return empty;
  return ok([METAR_ROW]);
};

const fails = [];
const check = (what, got, want) => {
  const good = got === want;
  console.log(`${good ? 'ok  ' : 'FOUT'}  ${what}: ${got}${good ? '' : ` (verwacht ${want})`}`);
  if (!good) fails.push(what);
};

// 1. The station cannot be reached, so the model stands in — and says why.
const weather = createWeather({});
await weather.refresh(AT.lat, AT.lon, { force: true });
check('na een mislukte waarneming is de bron', weather.report?.source, 'model');
check('en de reden staat erbij', typeof weather.metarTrouble, 'string');

// 2. Half a minute later it does not ask again.
metarAnswer = 'ok';
now += 30 * 1000;
asked = [];
await weather.refresh(AT.lat, AT.lon);
check('binnen de minuut opnieuw gevraagd', asked.length, 0);
check('en de bron is nog steeds', weather.report?.source, 'model');

// 3. A minute and a half in, it asks again and gets the station.
now += 60 * 1000;
asked = [];
await weather.refresh(AT.lat, AT.lon);
check('na een minuut wel opnieuw gevraagd', asked.filter((a) => a === 'metar').length, 1);
check('en de bron is nu', weather.report?.source, 'metar');
check('het station is', weather.report?.station, 'KJFK');
check('en de reden is weg', weather.metarTrouble, null);

// 4. An empty answer is a fact about the place: it keeps for the full ten
//    minutes, so a field with no aerodrome near it is not asked about again
//    every minute for the whole flight.
const quiet = createWeather({});
metarAnswer = 'empty';
await quiet.refresh(AT.lat, AT.lon, { force: true });
check('een leeg antwoord geeft de bron', quiet.report?.source, 'model');
check('zonder reden, want dit is geen storing', quiet.metarTrouble, null);
metarAnswer = 'ok';
now += 90 * 1000;
asked = [];
await quiet.refresh(AT.lat, AT.lon);
check('en na anderhalve minuut niet opnieuw gevraagd', asked.length, 0);

// 5. And with *both* sources down nothing is adopted, so nothing advances the
//    clock that the clauses above are anchored on. Without a second anchor on
//    the attempt itself, the retry clause is then true on every tick — and the
//    caller is a five-second tick, which is 24 requests a minute to each of
//    two services, for ever. Measured in review on a harness with the real
//    tick: 48 requests per two minutes of flight.
const dark = createWeather({});
metarAnswer = 'ok';
await dark.refresh(AT.lat, AT.lon, { force: true });
check('eerst een echt station', dark.report?.source, 'metar');
metarAnswer = 'fail';
const modelWas = globalThis.fetch;
globalThis.fetch = async (url) => {
  const where = String(url).startsWith('/metar') ? 'metar' : 'model';
  asked.push(where);
  throw new Error('network is gone');
};
now += 11 * 60 * 1000; // past FRESH_MS, so it is genuinely time to ask
asked = [];
// Two minutes of flight at the real five-second tick.
for (let tick = 0; tick < 24; tick += 1) {
  await dark.refresh(AT.lat, AT.lon);
  now += 5 * 1000;
}
check('twee minuten met beide bronnen plat: pogingen', asked.length, 4);
check('en het station staat er nog', dark.report?.station, 'KJFK');
globalThis.fetch = modelWas;

// 6. A model's fog is not fog. Against a thousand METARs taken at the same
//    minute, the model's "under 5 km" was ten kilometres or more at two
//    stations in five and its fog was fog at five in forty-three (see
//    `modelVisibility` in weather.js), so below the floor its figure is read
//    as the floor. Above it the figure is the model's own, and a station that
//    reports fog is still believed to the metre.
const visOf = async ({ model, metar }) => {
  const was = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).startsWith('/metar')) return metar ? ok([{ ...METAR_ROW, visib: metar }]) : empty;
    return ok({ ...MODEL, current: { ...MODEL.current, visibility: model } });
  };
  const fresh = createWeather({});
  await fresh.refresh(AT.lat, AT.lon, { force: true });
  globalThis.fetch = was;
  return `${fresh.report?.source} ${fresh.report?.visM}`;
};
check('mist van 260 m uit het model wordt', await visOf({ model: 260 }), `model ${MODEL_VIS_FLOOR_M}`);
check('4,9 km uit het model wordt', await visOf({ model: 4900 }), `model ${MODEL_VIS_FLOOR_M}`);
check('12 km uit het model blijft', await visOf({ model: 12000 }), 'model 12000');
check('een model zonder zicht blijft zonder', await visOf({ model: null }), 'model null');
check('mist van een kwart mijl van een station blijft', await visOf({ model: 30000, metar: 0.25 }), 'metar 402');
check('de vloer ligt in de heiigheid, niet in de mist', MODEL_VIS_FLOOR_M >= 5000 && MODEL_VIS_FLOOR_M <= 10000, true);

if (fails.length) {
  console.error(`\n${fails.length} van de controles faalde.`);
  process.exit(1);
}
console.log('\nAlles goed.');
