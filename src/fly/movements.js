// How busy a field is, when, and with what: one answer for the whole world.
//
// The route table (scripts/build-routes.mjs) says who flies where, and nothing
// about how often. Both kinds of other traffic need that number — tower.js for
// the field you are at, traffic.js for the sky between fields — and they used
// to guess it separately: the field from the number of routes, clamped to
// between eight and forty-four an hour; the sky from a hash that flew every
// route about five times a day. So Lilongwe, which sees two dozen movements on
// a whole day, had ten an hour, and the airliner you met at cruise had no
// relation to the ones taking off below it.
//
// Now one number per route, fitted to what real airports do. Over 29 fields,
// from Atlanta to Lilongwe, with their 2019 movement counts as the airports
// report them (rounded, and Lilongwe's an estimate), a route
// record — one airline, one direction — is flown 1.76 times a day, and 2.65
// times that when it is domestic. Domestic is what the fit could not do
// without: Haneda and Denver have half the routes of Frankfurt and as many
// flights, because Sapporo and Chicago are shuttles. Distance added nothing.
// The fit is within 20 % (one standard deviation, in log) over all of them;
// scripts/test-traffic.mjs prints the comparison.
//
// No Cesium, so the test can count a day of the world in a second.

import { propScale } from './airframes.js';

const DEG = Math.PI / 180;
const EARTH_KM = 6371;

/** A route record flown this many times a day, abroad and at home. */
export const PER_ROUTE = 1.76;
export const DOMESTIC = 2.65;

/** A small deterministic hash: the same parts always give the same number in [0, 1]. */
export function hash(...parts) {
  let h = 0x811c9dc5;
  for (const part of parts) {
    const text = String(part);
    for (let i = 0; i < text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
  }
  // FNV alone barely moves its top bits when only the last character
  // changes, so flight 41 and flight 42 came out alike and every registration
  // was PH-OOO. Murmur's finaliser spreads every bit over all of them.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 0xffffffff;
}

// The country an ICAO ident belongs to, from its prefix. Two letters are a
// country nearly everywhere; the big ones have one letter or several pairs.
// Checked against the airport index's own country column over every route:
// 98.4 % agree, and the misses are islands (Jersey and Guernsey counted as
// British, which for a flight from Gatwick is the right answer anyway).
const SAME = [
  [/^(K|P[AHF])/, 'US'], [/^C/, 'CA'], [/^Y/, 'AU'], [/^U[EHILNORSUW]/, 'RU'],
  [/^Z[BGHJLPSUWY]/, 'CN'], [/^S[BDINJSW]/, 'BR'], [/^V[AEIO]/, 'IN'], [/^R[JO]/, 'JP'],
  [/^W[AIRQ]/, 'ID'], [/^W[BM]/, 'MY'], [/^(LE|GC)/, 'ES'],
];
export function region(ident) {
  const id = String(ident ?? '');
  for (const [test, name] of SAME) if (test.test(id)) return name;
  return id.slice(0, 2);
}

/** Flights a day on one route record of the table. */
export function routeDaily(table, index) {
  const route = table.routes[index];
  const home = region(table.airports[route[1]][0]) === region(table.airports[route[2]][0]);
  // Spread over half to one and a half times the fitted figure, the same mean:
  // an airline's route abroad from about once a day to two and a half times,
  // a domestic one from twice to seven times.
  return PER_ROUTE * (home ? DOMESTIC : 1) * (0.5 + hash('f', index));
}

// When in the day it happens, per local hour. An airline field's day, drawn
// by hand rather than fitted to any one airport: almost nothing between
// midnight and five, a bank of departures from six, a flat fifteen hours and a
// tail after ten. The busiest hour is 6.4 % of the day, which gives Schiphol
// 68 an hour at its peak, against a runway capacity of about a hundred.
const AIRLINE_DAY = [0.5, 0.3, 0.2, 0.2, 0.4, 1.2, 3.2, 5.8, 6.4, 6.2, 6.0, 5.8, 5.8, 5.9, 6.0, 6.0, 6.1, 6.2, 6.2, 5.8, 5.2, 4.4, 3.2, 1.6];
// Light aircraft fly in daylight and mostly in the middle of it.
const LIGHT_DAY = [0, 0, 0, 0, 0, 0, 0.2, 1.5, 5, 9, 11, 11, 10, 10, 11, 11, 9, 6, 3.5, 1.5, 0.3, 0, 0, 0];
const share = (day) => {
  const sum = day.reduce((a, b) => a + b, 0);
  return day.map((v) => v / sum);
};
export const DAY = { airline: share(AIRLINE_DAY), light: share(LIGHT_DAY) };
export const PEAK = { airline: Math.max(...DAY.airline), light: Math.max(...DAY.light) };

/**
 * The local hour at a longitude, as the sun has it. Not the civil time zone,
 * which needs a table of borders this project does not carry; the sun is
 * within an hour of it nearly everywhere and is what the day is shaped by.
 */
export const localHour = (lon, utcSeconds) => ((((utcSeconds / 3600 + lon / 15) % 24) + 24) % 24);

/** The share of a day's movements in the hour around this local time, smoothly. */
export function hourShare(hour, kind = 'airline') {
  const day = DAY[kind];
  const h = hour - 0.5;
  const i = Math.floor(h);
  const t = h - i;
  return day[((i % 24) + 24) % 24] * (1 - t) + day[(((i + 1) % 24) + 24) % 24] * t;
}

// A field with no airline is still flown from. Light aircraft movements a
// day, by what the field is: a grass strip, a paved one, or something long
// enough to be an airport that the route table simply does not list.
const GA_DAILY = { grass: 10, paved: 24, long: 40 };

// And a field with airlines is flown from by light aircraft as well. This used
// to be none at all: one weekly airliner took the Cessnas away, and Teterboro,
// with 480 movements a day, had seven. The FAA counts the two apart (Terminal
// Area Forecast, 2019, 324 airports of the route table): beside 5 to 640
// airline movements a day the light ones are what they are at a long runway
// with none, a median of 53 to 96 a day against 58, and past 640 they are 31
// to 40, about 0.6 of it.
const CROWDED = { from: 500, full: 800, left: 0.6 };
// That is the United States. Where hardly anybody flies for themselves an
// airport has the airliners and little else: Lilongwe's whole day is about 25
// movements. No open count says how much less, so the list and the share are
// a judgement: the countries with flying clubs, and a seventh elsewhere.
const CLUBS = new Set(('US PR VI CA AU NZ GB JE GG IM IE FR DE NL BE LU CH AT IT ES PT DK NO SE FI IS '
  + 'PL CZ SK HU SI HR GR BR AR ZA').split(' '));
const NO_CLUBS = 0.15;

// And where somebody counts them, the count. The three figures above are one
// answer for every field of a kind, and fields of a kind are nothing alike:
// over the 3,200 American airports of the FAA's Terminal Area Forecast the
// model was within a factor two at 40 % of them, and of what really flies
// there in a day it flew 42 %. Van Nuys had 40 movements a day and has 900,
// Palo Alto 24 and 410, and more than a fifth of the fields had a third of
// their traffic or less. So public/airports/lightcounts.json
// (scripts/build-lightcounts.mjs) carries, for those fields, what was counted
// in the last full year: general aviation and air taxi movements a day, and
// the jets among the aeroplanes based there.
//
// The count also says how much of the general aviation is local: flown by
// somebody who never leaves the circuit, which a tower counts twice for every
// touch-and-go. Over those fields it is half of everything light where no
// airline flies (the median field: grass 47 %, paved 57 %, a long runway
// 50 %), still 43 % beside up to 40 airline movements a day and 34 % beside
// up to 160, and nothing at a hub (a median of 0 past 500). Where nobody
// counted, that: half, falling to none between 100 and 500 airline movements.
const LOCAL = { share: 0.5, from: 100, none: 500 };
/**
 * A session in the circuit: this many touch-and-goes, each number as likely
 * as the next, between the take-off and the landing to a full stop.
 */
export const SESSION = { least: 2, most: 6 };

// Air taxi is two things in the FAA's books. At Teterboro it is the business
// jets flown for hire, 270 a day; at a hub it is the regional airlines, which
// the route table flies already. So of a field's air taxi only what is left
// over the airline movements here counts as light.
const TAXI_JETS = 0.7; // of the air taxi that is not an airline: jets, the rest turboprops and pistons

/**
 * What a row of lightcounts.json says of a field: movements a day, and the
 * jets among them (or null). Nothing at all, which 44 fields have (Offutt and
 * March among them), is a field nobody reported and not an empty one: null.
 */
function counted([ga, taxi, jetPct, localPct], airline) {
  const hired = Math.max(0, taxi - airline);
  const light = ga + hired;
  if (!(light > 0)) return null;
  const local = Number.isFinite(localPct) ? (ga * (localPct / 100)) / light : null;
  // Where too few aeroplanes are based to say, the general aviation is
  // somebody passing through, and what passes through a field like that
  // (LaGuardia, Atlanta) is a jet as often as the rule below says.
  return { light, local, jets: jetPct >= 0 ? (ga * (jetPct / 100) + hired * TAXI_JETS) / light : null };
}

/** Of the light movements at a field nobody counted, the part that is circuits. */
const localShare = (airline) => LOCAL.share * (1 - Math.min(1, Math.max(0, (airline - LOCAL.from) / (LOCAL.none - LOCAL.from))));

/** Light aircraft movements a day at a field with this many by airlines. */
function lightDaily(field, airline) {
  const alone = GA_DAILY[fieldKind(field)];
  if (!airline) return alone;
  const crowd = Math.min(1, Math.max(0, (airline - CROWDED.from) / (CROWDED.full - CROWDED.from)));
  return alone * (1 - (1 - CROWDED.left) * crowd) * (CLUBS.has(field?.country) ? 1 : NO_CLUBS);
}

/** What kind of light-aircraft field this is, from its index entry. */
export function fieldKind(field) {
  const runways = field?.runways ?? [];
  const longest = runways.reduce((best, r) => Math.max(best, r.lengthFt ?? 0), 0);
  // The index has OurAirports' surfaces folded into hard, soft and other;
  // soft is grass, dirt and gravel.
  const paved = runways.some((r) => r.surface === 'hard' && (r.lengthFt ?? 0) >= 1600);
  if (!paved) return 'grass';
  return longest >= 6000 ? 'long' : 'paved';
}

/**
 * Everything that flies at one field: its routes with their daily frequency,
 * the day's total, and how much of it is light aircraft.
 *
 * @param {number[]|null} [count]  the field's row of lightcounts.json, where it has one
 */
export function fieldTraffic(table, field, count = null) {
  const ident = field?.ident;
  const at = table ? table.airports.findIndex(([code]) => code === ident) : -1;
  const routes = [];
  if (at >= 0) {
    for (let i = 0; i < table.routes.length; i += 1) {
      const route = table.routes[i];
      if (route[1] === at || route[2] === at) routes.push({ index: i, route, daily: routeDaily(table, i) });
    }
  }
  const airline = routes.reduce((sum, r) => sum + r.daily, 0);
  const known = Array.isArray(count) ? counted(count, airline) : null;
  const light = known ? known.light : lightDaily(field, airline);
  return {
    at, routes, airline, light, daily: airline + light, jets: known ? known.jets : null, counted: Boolean(known),
    // Of the light movements, those of somebody who stays in the circuit.
    local: known?.local ?? localShare(airline),
  };
}

// The most light aircraft a field is asked for in an hour. Van Nuys' count is
// a hundred an hour at noon, most of it circuits flown touch-and-go, which
// aerodrome.js does not fly: there every landing leaves the runway and parks.
// Flown that way (sixteen draws of four hours, one runway, three in ten of
// them jets) a field asked for 24 an hour does 17, and one asked for 44 does
// 20 and has, once in those 64 hours, two of them within 300 m of each other
// in the climb; at 24 and under, none.
export const MOST_LIGHT = 24;
// Circuits are flown now, and a touch-and-go is two movements that need no
// taxiway, no stand and half a minute of runway. So the part of a field's
// light traffic that is local may ask for as many again on top: flown that
// way (scripts/measure-circuits.mjs, eight draws of four hours) a field asked
// for 48 with circuits does 30 where it did 20, with up to four in the
// circuit, and what leaves and arrives from elsewhere stays what a field
// asked for 24 has.
export const MOST_LOCAL = 24;

/** Light aircraft movements in the hour at this local time. */
const lightPerHour = (traffic, hour) => {
  const all = traffic.light * hourShare(hour, 'light');
  const local = all * Math.min(1, Math.max(0, traffic.local ?? 0));
  return Math.min(MOST_LIGHT, all - local) + Math.min(MOST_LOCAL, local);
};

/** Movements in the hour at this local time. */
export function perHour(traffic, hour) {
  return traffic.airline * hourShare(hour, 'airline') + lightPerHour(traffic, hour);
}

/** Of the movements at this local hour, the part that is light aircraft. */
export function lightShare(traffic, hour) {
  const all = perHour(traffic, hour);
  return all > 0 ? lightPerHour(traffic, hour) / all : 0;
}

/**
 * Light aircraft standing outside; the rest of them are in the hangar. One
 * for every four movements a day: the FAA's fields have a median of 20
 * aeroplanes based where 27 movements a day are flown and 45 where 66 are,
 * and about a third of those are tied down in the open. Never more than
 * thirty, which is an apron full. (It was three at every field, Van Nuys with
 * its seven hundred as well as a strip of grass.)
 *
 * Beside airliners they stand where an airliner does not fit, and where the
 * map has no such stands the fourth of them would be at a gate: so there no
 * more than `room`, the number of small stands, or the three there always were.
 */
export function lightOutside(traffic, room = Infinity) {
  if (!(traffic.light > 0)) return 0;
  const most = Math.min(30, Math.max(traffic.light >= 10 ? 3 : 1, Math.round(traffic.light / 4)));
  return traffic.airline > 0 ? Math.min(most, Math.max(3, room)) : most;
}

// The jets among the light aircraft of a long runway, where nobody counted:
// a tenth, rising with the airlines to all of them at a hub, where nobody
// gives lessons. That is what is based at the FAA's airports with a runway of
// 6,000 ft: 8 % of the aeroplanes are jets where no airline flies, 13 %
// beside up to 40 airline movements a day, 24 % up to 160, 54 % up to 500,
// and 77 % past 800. (It was every one of them where no airline flies, and
// half of them beside the first airliner.)
const JETS = { alone: 0.1, hub: 1, at: 1000 };
// And no jet at all off a shorter runway than this, or off grass or gravel,
// whatever is based there: a small Citation wants about 3,000 ft of asphalt.
const JET_RUNWAY_FT = 3000;

/** The share of a field's light aircraft that are business jets. */
export function jetShare(traffic, field) {
  if (!(field?.runways ?? []).some((r) => r.surface === 'hard' && r.lengthFt >= JET_RUNWAY_FT)) return 0;
  if (traffic.jets != null) return traffic.jets;
  if (fieldKind(field) !== 'long') return 0;
  return JETS.alone + (JETS.hub - JETS.alone) * Math.min(1, traffic.airline / JETS.at);
}

/**
 * What a light aircraft at this field is, for u in [0, 1): a business jet or
 * something with a propeller. As many jets as are based there where that is
 * counted, and elsewhere as many as a field of its kind has (`jetShare`).
 */
export function lightType(traffic, field, u) {
  return u < jetShare(traffic, field) ? 'CNJ' : 'CNA';
}

/**
 * Of the propeller aircraft that leave a stand at this field, the part that
 * stays in the circuit (aerodrome.js flies it). A session of n touch-and-goes
 * is 2n + 2 movements against the two of somebody who leaves and somebody
 * else who arrives, so where a share L of the movements is local, one
 * departure in L / (L + (1 - L)(n + 1)) is a session: one in six at a field
 * where half of the movements are circuits. Jets fly none of them, so the
 * propellers fly them all.
 */
export function circuitOdds(traffic, field) {
  const local = Math.min(1, Math.max(0, traffic.local ?? 0));
  const props = 1 - jetShare(traffic, field);
  if (!(local > 0) || !(props > 0)) return 0;
  const n = (SESSION.least + SESSION.most) / 2;
  return Math.min(1, local / (local + (1 - local) * (n + 1)) / props);
}

/**
 * How many aeroplanes stand at a field at this local hour.
 *
 * What is on the ground is what landed and has not left yet, so it is the
 * arrivals of the last so many hours — and how many hours depends on the
 * field. A low-cost base turns an aeroplane round in forty minutes; a hub has
 * the long-haul that stays three hours, the spare, the one in maintenance and
 * the one waiting for its bank. So an hour at a field with a few flights a
 * day, rising to three hours from 1200 movements a day up.
 *
 * And at night the count goes up while the traffic goes down: the first wave
 * of the morning leaves on aeroplanes that slept here. An eighth of a small
 * field's arrivals stay the night and a quarter of a hub's, full from eleven
 * to five and gone by eight.
 *
 * Nobody publishes this count, so it is not fitted to one: the two rates are
 * chosen to give what an apron photograph of each kind of field shows. On
 * this model's own movements Schiphol has 90 at noon and 123 in the night,
 * Geneva 28 and 39, Eindhoven 9 and 13, Lilongwe 1. The light aircraft
 * that stand outside (`lightOutside`, with its `room`) come on top of that.
 */
export function onStands(traffic, hour, room = Infinity) {
  const arrivals = traffic.airline / 2;
  const stay = 1 + Math.min(2, traffic.airline / 600);
  let turning = 0;
  for (let h = 0; h < stay; h += 0.5) turning += hourShare(hour - h - 0.25) * Math.min(0.5, stay - h);
  const h = ((hour % 24) + 24) % 24;
  const night = h < 5 ? 1 : h < 8 ? (8 - h) / 3 : h < 20 ? 0 : h < 23 ? (h - 20) / 3 : 1;
  const sleeping = 0.08 + 0.15 * Math.min(1, traffic.airline / 1000);
  return Math.max(1, arrivals * (turning * (1 - night) + sleeping * night) + lightOutside(traffic, room));
}

/** One of a field's routes, picked as often as it is flown. */
export function pickRoute(traffic, u) {
  let left = u * traffic.airline;
  for (const r of traffic.routes) {
    left -= r.daily;
    if (left <= 0) return r;
  }
  return traffic.routes[traffic.routes.length - 1] ?? null;
}

// Registration prefixes, for a light aircraft that is from somewhere. The
// countries with the most light aircraft and the ones this project flies in;
// the rest get their own two letters, which is wrong in an honest way.
const REGISTRATION = {
  US: 'N', NL: 'PH', BE: 'OO', DE: 'D', FR: 'F', GB: 'G', IT: 'I', ES: 'EC', PT: 'CS', CH: 'HB', AT: 'OE',
  SE: 'SE', NO: 'LN', DK: 'OY', FI: 'OH', PL: 'SP', CZ: 'OK', IE: 'EI', CA: 'C', AU: 'VH', NZ: 'ZK',
  JP: 'JA', ZA: 'ZS', MW: '7Q', KE: '5Y', BR: 'PP', AR: 'LV', MX: 'XB', IN: 'VT', CN: 'B', RU: 'RA',
  LU: 'LX', GR: 'SX', HU: 'HA', SI: 'S5', HR: '9A',
};
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** A registration that fits the country: N123AB, PH-ABC, D-EABC, JA4123. */
export function registration(country, n) {
  const prefix = REGISTRATION[country] ?? (country ? String(country).toUpperCase() : 'N');
  const letter = (k) => LETTERS[Math.floor(hash(n, k) * 26) % 26];
  if (prefix === 'N') return `N${100 + Math.floor(hash(n, 'd') * 899)}${letter(1)}${letter(2)}`;
  if (prefix === 'JA') return `JA${1000 + Math.floor(hash(n, 'd') * 8999)}`;
  // Four letters after the prefix where the register has them.
  if (['D', 'F', 'G', 'I', 'C'].includes(prefix)) return `${prefix}-${prefix === 'D' ? 'E' : letter(0)}${letter(1)}${letter(2)}${letter(3)}`;
  return `${prefix}-${letter(1)}${letter(2)}${letter(3)}`;
}

// --- At cruise ------------------------------------------------------------

/** Great-circle course from A to B, in degrees true. */
export function courseDeg(aLat, aLon, bLat, bLon) {
  const la = aLat * DEG;
  const lb = bLat * DEG;
  const dLon = (bLon - aLon) * DEG;
  const c = Math.atan2(Math.sin(dLon) * Math.cos(lb), Math.cos(la) * Math.sin(lb) - Math.sin(la) * Math.cos(lb) * Math.cos(dLon)) / DEG;
  return (c + 360) % 360;
}

// The least a cruise is above the higher of its two fields. A field in the
// mountains is in mountains: between Juliaca and Cusco the ground is higher
// than either runway, and this file does not know the ground, only the two
// elevations at the ends.
export const FLOOR_ABOVE_FT = 6000;

/**
 * The cruising level a flight plan would file: high enough for the distance,
 * and on the side of the semicircle its course is on — odd thousands going
 * east, even going west — so that two aeroplanes on the same airway in
 * opposite directions are a thousand feet apart, which is the whole point of
 * the rule. Turboprops stay under FL250. The hash spreads one city pair over
 * two or three levels, the way a day's flights on it are.
 */
export function cruiseLevel(km, course, kind, spread = 0, floorFt = 0) {
  let top;
  if (km < 200) top = 11000;
  else if (km < 500) top = 23000;
  else if (km < 1200) top = 33000;
  else top = 37000;
  if (kind === 'turboprop') top = Math.min(top, 24000);
  // Up to two thousand feet either way, within what the distance allows, and
  // for a turboprop still under FL250.
  top += Math.round((spread - 0.5) * 4) * 1000;
  if (kind === 'turboprop') top = Math.min(top, 24000);
  const east = course < 180;
  let level = Math.round(top / 1000);
  if ((level % 2 === 1) !== east) level += level * 1000 >= top ? -1 : 1;
  // The levels above are what a field at sea level climbs to. From La Paz,
  // at 13,000 ft, the same short hop would cruise under the runway it left,
  // and be drawn inside the Andes; so never less than FLOOR_ABOVE_FT over
  // the higher of the two fields, on the same side of the semicircle.
  while (level * 1000 < floorFt) level += 2;
  return Math.min(east ? 41000 : 40000, Math.max(east ? 5000 : 6000, level * 1000));
}

// The profile, as a function of the distance flown and the distance left
// rather than of the clock: climbing to ten thousand feet in the first 35 km
// (a jet at 250 knots and 2,500 feet a minute), then at 150 feet per km to the
// top, and coming down on three degrees, which is 172 feet per km and puts
// the top of descent at the familiar three miles per thousand feet.
const CLIMB_LOW_FT_PER_KM = 10000 / 35;
const CLIMB_FT_PER_KM = 150;
const DESCENT_FT_PER_KM = Math.tan(3 * DEG) * 3280.84;

/** Feet above the sea, this far from the start and this far from the end. */
export function profileFt(fromKm, toKm, top, fromFt = 0, toFt = 0) {
  const low = fromFt + 10000;
  const climbLow = fromFt + fromKm * CLIMB_LOW_FT_PER_KM;
  const up = climbLow < low ? climbLow : low + (fromKm - 10000 / CLIMB_LOW_FT_PER_KM) * CLIMB_FT_PER_KM;
  const down = toFt + toKm * DESCENT_FT_PER_KM;
  return Math.max(Math.min(fromFt, toFt), Math.min(top, up, down));
}

/** The kind of aeroplane an IATA type code is, as far as three miles of air can tell. */
const REGIONAL = /^(CR[0-9A-Z]|ER[0-9A-Z]|E7[0-9]|E9[0-9]|EM[0-9]|RJ[0-9]|F[0-9]{2}|AR[0-9]|SU9)/;
const WIDEBODY = /^(7[4-8][0-9A-Z]|L10|D10|M11|3[3-5][0-9A-Z]|38[0-9A-Z]|IL9)/;
export function kindOf(type) {
  const t = String(type ?? '');
  if (/^(CN|PA|BN)/.test(t)) return 'light';
  if (propScale(t)) return 'turboprop';
  if (REGIONAL.test(t)) return 'regional';
  if (WIDEBODY.test(t)) return 'widebody';
  return 'narrowbody';
}

/** Great-circle distance in kilometres. */
export function distanceKm(aLat, aLon, bLat, bLon) {
  const dLat = (bLat - aLat) * DEG;
  const dLon = (bLon - aLon) * DEG;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * DEG) * Math.cos(bLat * DEG) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

// --- A route in the sky -----------------------------------------------------

const KT = 0.514444;
const SPEED = { light: 120 * KT, turboprop: 280 * KT, regional: 420 * KT, narrowbody: 460 * KT, widebody: 480 * KT };
/** Where the sky's traffic stops and the field's begins, in km from either end. */
export const FIELD_KM = 25;
// What share of the evenly spaced candidate departures survive the night: the
// mean of the day curve over its peak.
const ACCEPT = 1 / 24 / PEAK.airline;

/** A point a fraction of the way along the great circle from A to B. */
export function along(aLat, aLon, bLat, bLon, f) {
  const la = aLat * DEG;
  const lo = aLon * DEG;
  const lb = bLat * DEG;
  const lp = bLon * DEG;
  const d = 2 * Math.asin(Math.min(1, Math.sqrt(
    Math.sin((lb - la) / 2) ** 2 + Math.cos(la) * Math.cos(lb) * Math.sin((lp - lo) / 2) ** 2,
  )));
  if (d < 1e-9) return [aLat, aLon];
  const A = Math.sin((1 - f) * d) / Math.sin(d);
  const B = Math.sin(f * d) / Math.sin(d);
  const x = A * Math.cos(la) * Math.cos(lo) + B * Math.cos(lb) * Math.cos(lp);
  const y = A * Math.cos(la) * Math.sin(lo) + B * Math.cos(lb) * Math.sin(lp);
  const z = A * Math.sin(la) + B * Math.sin(lb);
  return [Math.atan2(z, Math.hypot(x, y)) / DEG, Math.atan2(y, x) / DEG];
}

// --- Which routes pass a place ---------------------------------------------
//
// traffic.js asks this of all forty-seven thousand routes each time the
// aeroplane has moved fifteen kilometres: does the line from A to B come
// within range, and along which stretch of it. It used to be asked in
// latitudes and longitudes: a midpoint per route worked out when the table
// arrived (one piece of work of a tenth of a second on a laptop, with the
// page standing still), and then up to sixty-five points along every route
// that might pass, each a great-circle interpolation and a haversine — some
// twenty sines, cosines and arctangents a point. A quarter of a second over
// Europe on a laptop, and a tablet is three or four times slower.
//
// On the unit sphere the same question is arithmetic. A field is a point
// (worked out once per table, 2,681 of them), "within range" is a dot product
// against the cosine of the range, and a point a fraction f along the arc is
// sin((1-f)d)·A + sin(fd)·B over sin d — so its distance to us takes two
// sines, with A·P and B·P worked out once per route. Most routes never get
// that far: one that passes is within half its length plus the range of its
// own middle, and that is two square roots.
//
// The answer is the old one, sample for sample (scripts/test-traffic.mjs
// keeps the old way beside it and compares them round the world).

const onSphere = (lat, lon) => {
  const c = Math.cos(lat * DEG);
  return [c * Math.cos(lon * DEG), c * Math.sin(lon * DEG), Math.sin(lat * DEG)];
};

const fieldPoints = new WeakMap();
/** The table's airports as points on the unit sphere, three numbers each. */
function pointsOf(table) {
  let points = fieldPoints.get(table);
  if (!points) {
    points = new Float64Array(table.airports.length * 3);
    table.airports.forEach((airport, i) => points.set(onSphere(airport[1], airport[2]), i * 3));
    fieldPoints.set(table, points);
  }
  return points;
}

/** Where `routeWindow` is asked from, and how far it looks. */
export function lookout(lat, lon, rangeKm) {
  const [x, y, z] = onSphere(lat, lon);
  return { x, y, z, cos: Math.cos(rangeKm / EARTH_KM), sin: Math.sin(rangeKm / EARTH_KM) };
}

/**
 * The stretch of route `index` that is within range of `eye` (a `lookout`),
 * as two fractions of its length, or null when it does not come near.
 *
 * Sampled every sixty kilometres or so, 8 to 64 steps, and one step added
 * either side because the samples are coarser than the arc: so the stretch
 * may begin before 0 and end after 1.
 */
export function routeWindow(table, index, eye) {
  const route = table.routes[index];
  const points = pointsOf(table);
  const a = route[1] * 3;
  const b = route[2] * 3;
  const ab = Math.max(-1, Math.min(1,
    points[a] * points[b] + points[a + 1] * points[b + 1] + points[a + 2] * points[b + 2]));
  const ap = points[a] * eye.x + points[a + 1] * eye.y + points[a + 2] * eye.z;
  const bp = points[b] * eye.x + points[b + 1] * eye.y + points[b + 2] * eye.z;
  // Further from the route's middle than half its length plus the range:
  // P·(A+B) < |A+B| cos(d/2 + r), with |A+B| = 2 cos(d/2). The hair's breadth
  // is for the rounding, so that this never refuses what the samples accept.
  const cosHalf = Math.sqrt((1 + ab) / 2);
  const sinHalf = Math.sqrt((1 - ab) / 2);
  if (ap + bp < 2 * cosHalf * (cosHalf * eye.cos - sinHalf * eye.sin) - 1e-9) return null;
  const steps = Math.max(8, Math.min(64, Math.ceil(route[4] / 60)));
  const sinD = Math.sqrt(1 - ab * ab);
  // Two fields in one place: every sample is that place.
  if (sinD < 1e-9) return ap >= eye.cos ? [-1 / steps, (steps + 1) / steps] : null;
  const d = Math.atan2(sinD, ab);
  const edge = eye.cos * sinD;
  let first = -1;
  let last = -1;
  for (let i = 0; i <= steps; i += 1) {
    const f = i / steps;
    if (Math.sin((1 - f) * d) * ap + Math.sin(f * d) * bp < edge) continue;
    if (first < 0) first = i;
    last = i;
  }
  if (first < 0) return null;
  return [(first - 1) / steps, (last + 1) / steps];
}

/**
 * Everything a route needs to be flown, worked out once: how often, how long
 * each flight takes, and which way it is going for the semicircle rule.
 *
 * The departures are candidates evenly spaced at a fraction of the daily
 * interval, and each survives with the probability the day curve gives its
 * local hour at the origin, from a hash, so the mean over a day is
 * `routeDaily` and almost nothing leaves at three in the morning.
 */
export function routeSchedule(table, index) {
  const route = table.routes[index];
  const km = route[4];
  const kind = kindOf(table.equipment[route[3]]);
  const speed = SPEED[kind];
  const from = table.airports[route[1]];
  const to = table.airports[route[2]];
  const period = (86400 * ACCEPT) / routeDaily(table, index);
  const duration = (km * 1000) / speed + 900; // plus a quarter hour of climb and descent
  return {
    index,
    route,
    km,
    kind,
    speed,
    course: courseDeg(from[1], from[2], to[1], to[2]),
    duration,
    pace: paceOf(km, duration, from[3], to[3]),
    period,
    offset: hash('o', index) * period,
    // The part of the route that is the sky's: away from both fields.
    window: [Math.max(0.02, FIELD_KM / km), Math.min(0.98, 1 - FIELD_KM / km)],
  };
}

// Below ten thousand feet an aeroplane flies 250 knots at most: the rule in
// Europe and America, and what a controller asks for nearly everywhere else.
// Every flight used to be one speed from end to end, its distance over its
// duration, so a jet coming down through 6,000 ft fifty kilometres from its
// runway passed at 360 knots, the average of a whole trip. Now the stretch
// of the profile under 10,000 ft (the first 35 km of a climb from a field at
// the sea, the last 58 km of a descent onto one) is flown at 250 and the
// cruise makes up the time, so the duration, and with it how many are in the
// air at once and when they land, is what it was.
const LOW_FT = 10000;
const LOW_SPEED = 250 * KT;

/**
 * Where the slow stretches end, as fractions of the route, and how fast each
 * part is flown; null when the whole route is flown at or under 250 knots
 * anyway (short hops, propellers), which is then one speed as it was.
 */
function paceOf(km, duration, fromFt = 0, toFt = 0) {
  const D = km * 1000;
  const up = Math.min(D, (Math.max(0, LOW_FT - fromFt) / CLIMB_LOW_FT_PER_KM) * 1000);
  const down = Math.min(D, (Math.max(0, LOW_FT - toFt) / DESCENT_FT_PER_KM) * 1000);
  const slowS = (up + down) / LOW_SPEED;
  if (D / duration <= LOW_SPEED || up + down >= D || slowS >= duration) return null;
  const cruise = (D - up - down) / (duration - slowS);
  if (cruise <= LOW_SPEED) return null;
  return { a: up / D, b: 1 - down / D, slow: LOW_SPEED, cruise, ta: up / LOW_SPEED, tb: up / LOW_SPEED + (D - up - down) / cruise };
}

/** How far along its route (0 to 1) a flight is this many seconds after it left. */
export function progressAt(entry, seconds) {
  const { pace } = entry;
  if (!pace) return seconds / entry.duration;
  const D = entry.km * 1000;
  if (seconds <= pace.ta) return (seconds * pace.slow) / D;
  if (seconds <= pace.tb) return pace.a + ((seconds - pace.ta) * pace.cruise) / D;
  return pace.b + ((seconds - pace.tb) * pace.slow) / D;
}

/** The other way round: how many seconds after it left a flight is this far along. */
export function secondsAt(entry, progress) {
  const { pace } = entry;
  if (!pace) return progress * entry.duration;
  const D = entry.km * 1000;
  if (progress <= pace.a) return (progress * D) / pace.slow;
  if (progress <= pace.b) return pace.ta + ((progress - pace.a) * D) / pace.cruise;
  return pace.tb + ((progress - pace.b) * D) / pace.slow;
}

/** Its speed over the ground there, in m/s. */
export function speedAt(entry, progress) {
  const { pace } = entry;
  if (!pace) return (entry.km * 1000) / entry.duration;
  return progress < pace.a || progress > pace.b ? pace.slow : pace.cruise;
}

/** Whether candidate n on this route is flown at all, by the hour it leaves. */
export function flown(table, entry, n) {
  const start = entry.offset + n * entry.period;
  const from = table.airports[entry.route[1]];
  return hash('d', entry.index, n) < hourShare(localHour(from[2], start)) / PEAK.airline;
}

/** Every flight on one route that is in the air, inside a window of its progress, now. */
export function flightsOn(table, entry, now, window = entry.window) {
  const { duration, period, offset } = entry;
  const out = [];
  if (window[0] > window[1]) return out;
  const floorFt = Math.max(table.airports[entry.route[1]][3], table.airports[entry.route[2]][3]) + FLOOR_ABOVE_FT;
  const first = Math.floor((now - duration - offset) / period) + 1;
  const last = Math.floor((now - offset) / period);
  for (let n = first; n <= last; n += 1) {
    const progress = progressAt(entry, now - (offset + n * period));
    if (progress < window[0] || progress > window[1]) continue;
    if (!flown(table, entry, n)) continue;
    out.push({ ...entry, n, progress, top: cruiseLevel(entry.km, entry.course, entry.kind, hash('l', entry.index, n), floorFt) });
  }
  return out;
}

/** Where that flight is, how high, and how it is sitting. */
export function flightState(table, flight) {
  const { route, progress, km, top } = flight;
  const from = table.airports[route[1]];
  const to = table.airports[route[2]];
  const [lat, lon] = along(from[1], from[2], to[1], to[2], progress);
  const ftAt = (p) => profileFt(p * km, (1 - p) * km, top, from[3], to[3]);
  const ft = ftAt(progress);
  // Feet a minute: the profile's slope times the distance covered in one.
  const speed = speedAt(flight, progress);
  const dp = (60 * speed) / (km * 1000);
  const rate = ftAt(Math.min(1, progress + dp / 2)) - ftAt(Math.max(0, progress - dp / 2));
  const vsFt = Math.abs(rate) < 1 ? 0 : rate;
  const ahead = along(from[1], from[2], to[1], to[2], Math.min(1, progress + 0.002));
  return {
    lat,
    lon,
    alt: ft * 0.3048,
    ft,
    vsFt,
    heading: courseDeg(lat, lon, ahead[0], ahead[1]) * DEG,
    pitch: Math.atan2((vsFt * 0.3048) / 60, speed),
  };
}
