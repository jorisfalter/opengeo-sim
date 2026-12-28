// Condensation trails: whether an aeroplane up there leaves one, and how long.
//
// The high sky was empty. An airliner at 36,000 ft is four pixels, so the
// traffic up there was left switched off, and with it the thing one does see
// of it from the ground, from forty kilometres round: the white line behind.
//
// Whether there is a line is not a matter of taste. Exhaust is hot and wet,
// and mixing it with the air outside passes through saturation only when that
// air is cold enough: the Schmidt-Appleman criterion, used here in Schumann's
// form (1996). How long the line stays is the humidity's: in dry air the ice
// is gone in half a minute, near saturation over ice it lasts for minutes and
// beyond that it spreads into cirrus. Both come from the forecast aloft.js
// already asks for, so a day with short trails here is one outside as well,
// and over Singapore, where 40,000 ft is not cold enough, there are none.
//
// No Cesium in here: scripts/test-contrails.mjs runs it. air.js draws it.
import { flightState, progressAt } from './movements.js';

/** The most trails at once; and on a phone or tablet. */
export const MOST = 16;
export const MOST_TOUCH = 8;
/** From this high the traffic is flown even with the Traffic button off. */
export const HIGH_FT = 26000;
// A trail begins this far behind the engines, in seconds of flight: the
// exhaust has to mix first. About sixty metres.
const STARTS_S = 0.25;
// How long one lasts: in bone-dry air, and at most (a hundred kilometres of
// it, by which time a real one is no longer a line). Chosen, not measured;
// that it goes with one over the saturation deficit is how ice sublimates.
const DRY_LIFE_S = 20;
export const MOST_LIFE_S = 420;

/** Saturation pressure over water and over ice, in hPa (Magnus). */
export const overWater = (c) => 6.112 * Math.exp((17.62 * c) / (243.12 + c));
export const overIce = (c) => 6.112 * Math.exp((22.46 * c) / (272.62 + c));

/** The standard atmosphere: pressure in hPa and temperature, at a height in metres. */
export const pressureAt = (m) => (m < 11000 ? 1013.25 * (1 - 2.25577e-5 * m) ** 5.25588 : 226.32 * Math.exp((11000 - m) / 6341.62));
export const standardC = (m) => Math.max(-56.5, 15 - 0.0065 * m);

/**
 * The warmest air, in °C, in which a trail forms at this pressure (hPa) and
 * relative humidity over water (0 to 1): a turbofan burning kerosene, a third
 * of the heat going into thrust.
 */
export function criticalC(hPa, rh) {
  // The slope of the mixing line, in Pa per kelvin.
  const g = (1.25 * 1004 * hPa * 100) / (0.622 * 43.2e6 * (1 - 0.33));
  const l = Math.log(g - 0.053);
  const wet = -46.46 + 9.43 * l + 0.72 * l * l; // in saturated air
  const u = Math.min(1, Math.max(0, rh));
  // Drier air has to be colder. By halving: it is somewhere below `wet`.
  let [lo, hi] = [wet - 30, wet];
  for (let i = 0; i < 20; i += 1) {
    const mid = (lo + hi) / 2;
    if (mid > wet - ((overWater(wet) - u * overWater(mid)) * 100) / g) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

/** How many seconds one lasts, from the relative humidity over ice. */
export const lifeS = (rhIce) => (rhIce >= 1 ? MOST_LIFE_S : Math.min(MOST_LIFE_S, DRY_LIFE_S / (1 - Math.max(0, rhIce))));

/**
 * The air at a height: temperature and humidity over water, from the levels
 * of aloft.js' profile that carry them. Without a forecast it is the
 * standard atmosphere, half saturated over ice.
 */
export function airAt(profile, m) {
  const levels = profile?.filter((l) => Number.isFinite(l.tempC) && Number.isFinite(l.rh)) ?? [];
  if (levels.length < 2) return { tempC: standardC(m), rh: 0.3 };
  if (m <= levels[0].altM) return { tempC: levels[0].tempC + (levels[0].altM - m) * 0.0065, rh: levels[0].rh };
  const i = levels.findIndex((l) => l.altM >= m);
  if (i < 0) return levels[levels.length - 1];
  const [a, b] = [levels[i - 1], levels[i]];
  const t = (m - a.altM) / (b.altM - a.altM);
  return { tempC: a.tempC + (b.tempC - a.tempC) * t, rh: a.rh + (b.rh - a.rh) * t };
}

/**
 * Where trails form and how long they last, as one table over height, worked
 * out once per forecast: every trail asks it twenty times a frame.
 */
const STEP_M = 100;
const FROM_M = 5000;
export function trailAir(profile) {
  const lives = [];
  for (let m = FROM_M; m <= 14000; m += STEP_M) {
    const { tempC, rh } = airAt(profile, m);
    lives.push(tempC < criticalC(pressureAt(m), rh) ? lifeS((rh * overWater(tempC)) / overIce(tempC)) : 0);
  }
  /** Seconds a trail made at this height lasts; 0 is no trail. */
  return (m) => lives[Math.round((m - FROM_M) / STEP_M)] ?? 0;
}

/**
 * The trail behind one flight of movements.js, or null.
 *
 * @param {object} table    the route table
 * @param {object} flight   from flightsOn
 * @param {number} seconds  the clock the traffic flies on
 * @param {(m: number) => number} lives  from trailAir
 * @returns {{ head, tail, life: number, phase: number }|null}  `head` and
 *   `tail` as { lat, lon, alt, age }, age in seconds; `phase` is how many
 *   metres it had flown at the head, so that a pattern along the trail stays
 *   where it is in the air while the aeroplane flies on
 */
export function trailOf(table, flight, seconds, lives) {
  const flown = seconds - (flight.offset + flight.n * flight.period);
  const at = (age) => flightState(table, { ...flight, progress: Math.max(0, progressAt(flight, flown - age)) });
  // The life its level gives it; coming down through warm air, what is still
  // up there was made at the top.
  const here = lives(at(0).alt);
  const life = here || lives(flight.top * 0.3048);
  if (!life) return null;
  const forms = (age) => lives(at(age).alt) > 0;
  let from = STARTS_S;
  let to = Math.min(life, flown);
  if (to <= from) return null;
  const [a, b] = [forms(from), forms(to)];
  if (!a && !b) return null;
  if (a !== b) {
    // It climbed into the cold air, or came down out of it: from there.
    let [yes, no] = a ? [from, to] : [to, from];
    for (let i = 0; i < 18; i += 1) {
      const mid = (yes + no) / 2;
      if (forms(mid)) yes = mid; else no = mid;
    }
    if (a) to = yes; else from = yes;
  }
  const place = (age) => { const s = at(age); return { lat: s.lat, lon: s.lon, alt: s.alt, age }; };
  return { head: place(from), tail: place(to), life, phase: progressAt(flight, flown - from) * flight.km * 1000 };
}

/**
 * How strongly each is drawn, nearest first, so that none of them appears or
 * goes in one frame: fading out towards the edge of what the traffic knows,
 * and towards the distance of the first one that no longer fits.
 *
 * @param {number[]} away  kilometres, ascending
 */
export function weights(away, most, rangeKm) {
  const cut = Math.max(1, Math.min(rangeKm, away[most] ?? rangeKm));
  return away.slice(0, most).map((d) => Math.min(1, Math.max(0, (cut - d) / (cut * 0.25))));
}
