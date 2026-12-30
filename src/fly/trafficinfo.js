// "Traffic, two o'clock, four miles, crossing left to right, one thousand feet
// above, Boeing 737."
//
// Until 2026-12-30 the controller moved everybody round you and never said
// where they were: an airliner climbing out through your approach was yours
// to find, or to miss. A controller who has you on the frequency points out
// whoever is coming near, in the words ICAO Doc 4444 (12.3.1.6) has for it:
// the clock position off your nose, the distance, which way it is going, how
// much higher or lower, and what it is. You answer that you are looking.
//
// Decides whom to point out and when; tower.js says it on the frequency you
// are on. No Cesium: scripts/test-trafficinfo.mjs flies it.
import { metres } from './ground.js';

const DEG = Math.PI / 180;
const NM = 1852;
const LOOK_S = 2;
export const RANGE_M = 5 * NM; // nearer than this,
export const LEVELS_FT = 1500; // within this of your height,
const AHEAD_DEG = 105; // and where the window is: nine o'clock round to three
const TOO_NEAR_M = 400; // by now you have seen it, or it is too late to say
const MIN_AGL_M = 150; // not in the flare, nor in the first seconds of a climb
const THEIR_AGL_M = 60; // an aeroplane on the runway is not traffic
export const GAP_S = 40; // one call, then room for everything else
export const AGAIN_S = 240; // the same aeroplane is pointed out once
const CLOSING_M = 20; // nearer by this much between two looks: it is coming
const TREND_FT_MIN = 300;

const wrap = (deg) => ((((deg + 180) % 360) + 360) % 360) - 180;

/** The bearing from one point to another, degrees true. */
const bearing = (a, b) => Math.atan2((b.lon - a.lon) * Math.cos(a.lat * DEG), b.lat - a.lat) / DEG;

/** Where to look, as a clock face with twelve on the nose. */
export const clockOf = (relativeDeg) => Math.round((((relativeDeg % 360) + 360) % 360) / 30) % 12 || 12;

const MAKERS = [
  [/^(31|32|33|34|35|38)[0-9A-Z]$/, (t) => `Airbus A${t.slice(0, 2)}${/^(32\d|31[89])$/.test(t) ? t[2] : '0'}`],
  [/^AB[346]$/, () => 'Airbus A300'],
  [/^717$/, () => 'Boeing 717'],
  [/^7[3-8][0-9A-Z]$/, (t) => `Boeing 7${t[1]}7`],
  [/^(E[0-9RM]|EM)[0-9A-Z]*$/, () => 'Embraer'],
  [/^CR[0-9A-Z]$/, () => 'CRJ'],
  [/^AT[R0-9]$/, () => 'ATR'],
  [/^DH[1-48]$/, () => 'Dash 8'],
  [/^M[89][0-9]$/, () => 'MD-80'],
  [/^(F[0-9]{2}|100)$/, () => 'Fokker'],
  [/^SF3$/, () => 'Saab 340'],
  [/^CN/, () => 'Cessna'],
  [/^PA/, () => 'Piper'],
  [/^BE/, () => 'Beechcraft'],
];

/** What a timetable's type code is called on the radio; '' when nobody would know. */
export function typeName(code) {
  const type = String(code ?? '').toUpperCase();
  for (const [like, name] of MAKERS) if (like.test(type)) return name(type);
  return '';
}

/**
 * One aeroplane as seen from another.
 *
 * @param {object} me     { lat, lon, altFt, heading } heading in degrees
 * @param {object} other  { lat, lon, ft, heading, type } heading in degrees
 * @param {number} [trendFtMin]  how fast it is going up, when that is known
 */
export function seenFrom(me, other, trendFtMin = 0) {
  const away = metres(me, other);
  const off = wrap(bearing(me, other) - me.heading);
  const turn = wrap(other.heading - me.heading);
  const above = other.ft - me.altFt;
  return {
    away,
    off,
    above,
    clock: clockOf(off),
    miles: Math.max(1, Math.round(away / NM)),
    going: Math.abs(turn) < 40 ? 'same direction' : Math.abs(turn) > 140 ? 'opposite direction'
      : turn > 0 ? 'crossing left to right' : 'crossing right to left',
    level: Math.abs(above) < 200 ? 'same level' : `${Math.round(Math.abs(above) / 100) * 100} feet ${above > 0 ? 'above' : 'below'}`,
    trend: trendFtMin > TREND_FT_MIN ? 'climbing' : trendFtMin < -TREND_FT_MIN ? 'descending' : '',
    type: typeName(other.type),
  };
}

/** The call, as it is written on the glass (radio.js `spoken` reads it out). */
export const trafficWords = (seen) => [
  'traffic', `${seen.clock} o'clock`, `${seen.miles} mile${seen.miles === 1 ? '' : 's'}`, seen.going,
  seen.level, seen.trend, seen.type,
].filter(Boolean).join(', ');

/**
 * @param {object} o
 * @param {(text: string, back: string) => void} o.say  the call and your answer
 */
export function createTrafficInfo({ say }) {
  let looked = LOOK_S;
  let clock = 0;
  let quietUntil = 0;
  const seen = new Map(); // id to { away, ft, at } as last looked at
  const said = new Map(); // id to when

  return {
    /**
     * @param {number} dt  seconds
     * @param {object} me  { lat, lon, altFt, heading, aglM, onGround }
     * @param {() => object[]} others  everybody else in the air, as
     *   { id, lat, lon, ft, heading, type, aglM? }: asked for only when looked at
     * @param {boolean} listening  whether a controller has you
     * @returns {object|null} what was pointed out, if anything was
     */
    update(dt, me, others, listening = true) {
      clock += dt;
      looked += dt;
      if (looked < LOOK_S) return null;
      looked = 0;
      // On the ground nothing is remembered: what was closing then is not now.
      if (me.onGround || !(me.aglM >= MIN_AGL_M) || !Number.isFinite(me.altFt)) { seen.clear(); return null; }
      let best = null;
      const now = new Map();
      for (const other of others()) {
        if (!Number.isFinite(other.lat) || !Number.isFinite(other.ft) || (other.aglM ?? Infinity) < THEIR_AGL_M) continue;
        const away = metres(me, other);
        if (away > RANGE_M * 1.5) continue;
        const before = seen.get(other.id);
        now.set(other.id, { away, ft: other.ft, at: clock });
        if (!before || away > RANGE_M || away < TOO_NEAR_M || Math.abs(other.ft - me.altFt) > LEVELS_FT) continue;
        if (before.away - away < CLOSING_M) continue;
        if (clock - (said.get(other.id) ?? -Infinity) < AGAIN_S) continue;
        const trend = ((other.ft - before.ft) / Math.max(0.5, clock - before.at)) * 60;
        const view = seenFrom(me, other, trend);
        if (Math.abs(view.off) > AHEAD_DEG) continue;
        if (!best || away < best.view.away) best = { id: other.id, view };
      }
      seen.clear();
      for (const [id, entry] of now) seen.set(id, entry);
      for (const [id, at] of said) if (clock - at > AGAIN_S) said.delete(id);
      if (!best || !listening || clock < quietUntil) return null;
      said.set(best.id, clock);
      quietUntil = clock + GAP_S;
      say(trafficWords(best.view), best.view.away < 2 * NM ? 'Traffic in sight' : 'Looking out');
      return best.view;
    },
  };
}
