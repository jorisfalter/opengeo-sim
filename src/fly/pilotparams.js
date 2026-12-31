// The clock and the sky the way a pilot writes them in a URL.
//
// `?time=22:30` is half past ten at the field, not in whatever zone the
// browser happens to be in: a link to a night approach at Jackson Hole opened
// in Amsterdam used to land at half past two in the afternoon. `?time=22:30Z`
// is that time in UTC, which is how a flight plan or a METAR states it.
//
// The field's zone is a real civil zone — daylight saving, Spain an hour
// ahead of its sun, India on the half hour — looked up once from Open-Meteo,
// which the weather already uses and which answers any coordinate with its
// IANA name. The browser's own Intl does the arithmetic. When that answer
// does not come, the clock falls back to the nautical zone, longitude over
// fifteen, which is never more than an hour or two off and is the honest
// guess for a point at sea.
//
// No Cesium in here, so `npm run test:pilotparams` runs it under node.

import { sunPosition } from './sun.js';

const OPEN_METEO = 'https://api.open-meteo.com/v1/forecast';
const MINUTE = 60 * 1000;

/**
 * `22:30` or `22:30Z` as hours and minutes, or null for anything else (an
 * ISO instant, `now`, `default`, nonsense).
 */
export function parseClock(value) {
  const match = /^(\d{1,2}):(\d{2})(Z?)$/i.exec(String(value ?? '').trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return { hours, minutes, utc: match[3] !== '' };
}

/** The nautical zone at a longitude, in minutes east of UTC. */
export const nauticalOffset = (lon) => (Number.isFinite(lon) ? Math.round(lon / 15) * 60 : 0);

/**
 * How far an IANA zone is ahead of UTC at an instant, in minutes, or null if
 * the browser does not know the zone.
 */
export function zoneOffset(zone, ms) {
  if (!zone) return null;
  try {
    const text = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' })
      .formatToParts(new Date(ms))
      .find((part) => part.type === 'timeZoneName')?.value;
    if (text === 'GMT' || text === 'UTC') return 0;
    const match = /^(?:GMT|UTC)([+-])(\d{1,2})(?::?(\d{2}))?$/.exec(text ?? '');
    if (!match) return null;
    return (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3] ?? 0));
  } catch {
    return null;
  }
}

/**
 * The instant, in milliseconds, at which a field's clock reads `clock` today
 * — today as the field counts it.
 *
 * `field` is `{ zone, lon }`; the zone wins when the browser knows it, the
 * longitude is the fallback. A clock time on the morning the clocks change is
 * read with the offset in force at that time, not the one in force now.
 */
export function fieldInstant(clock, field = {}, now = Date.now()) {
  const offsetAt = (ms) =>
    clock.utc ? 0 : (zoneOffset(field.zone, ms) ?? nauticalOffset(field.lon));
  const here = new Date(now + offsetAt(now) * MINUTE);
  const wall = Date.UTC(here.getUTCFullYear(), here.getUTCMonth(), here.getUTCDate(), clock.hours, clock.minutes);
  const first = wall - offsetAt(now) * MINUTE;
  return wall - offsetAt(first) * MINUTE;
}

/**
 * The clock a flight starts on when the link names none: a late September
 * morning at Chambéry, sun 26° up in the south-east.
 */
export const DEFAULT_TIME = '2026-09-30T10:20:00+02:00';
const DEFAULT_LON = 5.8802;

/**
 * The instant, in milliseconds, at which the sun stands over `lon` where it
 * stands over Chambéry at the default time: the same morning, anywhere.
 *
 * The default used to be that one instant for the whole world, which is a
 * morning in Europe and Africa only: twenty past two at night at Jackson
 * Hole, twenty past five in Mendoza, after dark in New Zealand. Two fields
 * in three opened in the dark, every one in North America among them, with
 * the traffic of three in the morning.
 *
 * It follows the sun and not the civil clock on purpose. What the default is
 * for is the light, and the sun needs no zone, so no request and no table:
 * four minutes a degree. The date moves by at most half a day and the sun's
 * declination with it by a fifth of a degree. At Chambéry it is the default
 * itself, to the millisecond.
 */
export function morningInstant(lon) {
  const base = Date.parse(DEFAULT_TIME);
  if (!Number.isFinite(lon)) return base;
  // Into -180..180 of Chambéry, so two fields either side of the date line
  // get the same morning and not mornings a day apart.
  const east = ((((lon - DEFAULT_LON + 180) % 360) + 360) % 360) - 180;
  return base - Math.round(east * 4 * MINUTE);
}

/**
 * The light a visitor can ask for without knowing a clock or a zone: the
 * buttons of the start menu, and `?time=sunset` and `?time=night`.
 */
export const LIGHTS = ['morning', 'sunset', 'night'];

const HOUR = 60 * MINUTE;
// Where the sun stands in a sunset flight, from beginning to end: the scene's
// clock does not run (`shouldAnimate: false` in scene.js), so this is not the
// start of a dusk but the whole of the light. Up, so that there is a sun to
// see, and just about where the first lamp comes on (+2 degrees, sun.js).
const SUNSET_DEG = 2;

/**
 * The instant, in milliseconds, of a light at a place, on the day of the
 * default morning. That day is a week past the equinox, so there is an
 * evening and a dark night at every airfield on earth, which today does not
 * promise: in June a sunset at Tromsø is six weeks off.
 */
export function lightInstant(light, lat, lon) {
  // The sun is at about twenty to nine here, by the sun's own time.
  const morning = morningInstant(lon);
  // Twenty to ten in the evening: dark, and the airlines still flying.
  if (light === 'night') return morning + 13 * HOUR;
  if (light !== 'sunset') return morning;
  const place = Number.isFinite(lon) ? lon : DEFAULT_LON;
  // From just past noon to the minute it is that low.
  let at = morning + 4 * HOUR;
  while (at < morning + 13 * HOUR && sunPosition(at, lat, place).elevationDeg > SUNSET_DEG) at += MINUTE;
  return at;
}

/**
 * The IANA zone at a point, or null. One small request; never throws, never
 * waits longer than `timeoutMs`.
 */
export async function askZone(lat, lon, { fetch: get = globalThis.fetch, timeoutMs = 4000 } = {}) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || typeof get !== 'function') return null;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), timeoutMs);
  try {
    const query = `?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&timezone=auto&forecast_days=1`;
    const response = await get(OPEN_METEO + query, { signal: controller?.signal });
    if (!response.ok) return null;
    const zone = (await response.json())?.timezone;
    return typeof zone === 'string' && zoneOffset(zone, Date.now()) !== null ? zone : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * `?cloud=` as layers: `BKN013,OVC030` or `SCT2500,OVC28000`.
 *
 * Three digits is a METAR: hundreds of feet, so `OVC013` is thirteen hundred
 * feet above the field. Four or more is feet written out, which is what this
 * parameter always read and what every documented link uses — no METAR base
 * has four digits, so the two never collide. One or two digits is the spoken
 * short form ("broken two-five") and also hundreds.
 */
export function cloudsFromParam(value) {
  return String(value ?? '')
    .split(',')
    .map((part) => /^(FEW|SCT|BKN|OVC)(\d+)$/.exec(part.trim().toUpperCase()))
    .filter(Boolean)
    .map((match) => ({
      cover: match[1],
      baseFt: Number(match[2]) * (match[2].length <= 3 ? 100 : 1),
    }));
}
