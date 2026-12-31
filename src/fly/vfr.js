// Who stays on the ground today.
//
// A light aircraft is flown by looking out of it. Its pilot needs to see the
// ground, the horizon and the other aeroplanes, and the rules say how much:
// under a cloud deck at a few hundred feet, in fog, or after dark on a strip
// without lamps, nobody takes off. The field's own traffic did not know. The
// weather over the field is the real one and is drawn as it is, so on a
// morning of fog the Cessnas went on flying circuits through it, one every
// few minutes, at a grass strip whose far end you could not see.
//
// So this file says, from the report the sky is drawn from and from where the
// sun is, what share of a field's light aircraft fly. The words are the ones
// every pilot briefing uses, with the limits the FAA publishes for them:
//
//   VFR    ceiling over 3,000 ft and more than 5 miles    everybody flies
//   MVFR   1,000 to 3,000 ft, or 3 to 5 miles             circuits, no trips: half
//   IFR    500 to 1,000 ft, or 1 to 3 miles               on instruments only
//   LIFR   under 500 ft, or under a mile                  nobody with a propeller
//
// A ceiling is the lowest layer that is broken or overcast; a few clouds or
// scattered ones are flown round. A business jet is flown on instruments by
// two pilots and goes in all of it down to what an instrument approach
// allows, about 200 ft and 550 m. An airliner is not this file's business.
//
// No Cesium, so scripts/test-vfr.mjs can fly a day of fog in a second.

import { MODEL_VIS_FLOOR_M } from './weather.js';

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** Sky obscured, and no vertical visibility given: fog, as low as it goes. */
const OBSCURED_FT = 100;

/** The lowest broken or overcast layer above the field in feet, or Infinity under an open sky. */
export function ceilingFt(report) {
  const bases = (report?.cloudsFt ?? [])
    .filter((layer) => /^(BKN|OVC|OVX|VV)/.test(layer.cover ?? '') && Number.isFinite(layer.baseFt))
    .map((layer) => layer.baseFt);
  if (!bases.length && report?.cover === 'OVX') return OBSCURED_FT;
  return bases.length ? Math.min(...bases) : Infinity;
}

/**
 * How far you can see in metres, or Infinity where nothing says.
 *
 * A forecast model's visibility is not allowed under eight kilometres
 * (weather.js, `modelVisibility`: its low figures were wrong three times in
 * four), so a model that says exactly that is saying "at least that".
 */
export function seeingM(report) {
  const vis = report?.visM;
  if (!Number.isFinite(vis)) return Infinity;
  return report.source === 'model' && vis <= MODEL_VIS_FLOOR_M ? Infinity : vis;
}

// The limits above, in what a report carries: feet and metres. Three statute
// miles is 4,828 m and five 8,047; a METAR outside America says 5000 and 8000
// for the same two steps, and both are meant to fall on the same side.
const LIMITS = [
  ['LIFR', 500, 1600],
  ['IFR', 1000, 4800],
  ['MVFR', 3000, 8050],
];

/** 'VFR', 'MVFR', 'IFR' or 'LIFR' for a report, and 'VFR' where there is none. */
export function flightCategory(report) {
  const ceiling = ceilingFt(report);
  const vis = seeingM(report);
  // Under a limit is worse than it; on it is not, except that 3,000 ft and
  // five miles exactly are still marginal.
  for (const [name, ft, m] of LIMITS) {
    if (name === 'MVFR' ? ceiling <= ft || vis <= m : ceiling < ft || vis < m) return name;
  }
  return 'VFR';
}

// What of the piston aircraft still flies in each. On instruments it is a
// tenth, the ones training for the rating, and only where there is a paved,
// lit runway long enough to have an approach to it.
const PISTON = { VFR: 1, MVFR: 0.5, IFR: 0.1, LIFR: 0 };
const INSTRUMENT_FT = 3000;
// And a jet goes until an ordinary instrument approach gives out.
const JET_CEILING_FT = 200;
const JET_VIS_M = 550;
const JET_LOW = 0.5; // in LIFR above those minima: the ones that can wait, wait

// Wind. A light single is demonstrated to about 15 knots across the runway
// and flying clubs stop well before the gusts reach its stalling speed: all
// of them fly up to 25 knots of wind or gust, none from 35.
const WIND_FULL_KT = 25;
const WIND_NONE_KT = 35;

// Dark. Flying at night wants runway lights, and most of the world wants a
// rating for it besides: a quarter of the day's rate where a runway is lit,
// nothing where none is. Dusk is the sun's last six degrees, civil twilight,
// which is when the rules call it night.
const DUSK_DEG = 6;
const NIGHT_PISTON = 0.25;

const lit = (field) => (field?.runways ?? []).some((r) => r.lighted);
const instrument = (field) => (field?.runways ?? []).some((r) => r.lighted && r.surface === 'hard' && (r.lengthFt ?? 0) >= INSTRUMENT_FT);
// A thunderstorm or freezing rain at the field (not "in the vicinity"): nobody small goes.
const grounding = (wx) => String(wx ?? '').split(/\s+/).some((group) => !group.startsWith('VC') && /TS|FZRA|FZDZ/.test(group));

/**
 * The share of a field's light aircraft that fly in this weather and this
 * light: its piston aircraft and its business jets, each 0 to 1.
 *
 * @param {object|null} report  weather.js' report, as the sky is drawn from it; null is "not known", and everybody flies
 * @param {object|null} field   the index entry: its runways say whether one is lit
 * @param {number} [sunDeg]     the sun's elevation at the field; daylight when not given
 */
export function lightFlying(report, field, sunDeg = 90) {
  const category = flightCategory(report);
  let piston = PISTON[category];
  if (category === 'IFR' && !instrument(field)) piston = 0;
  let jet = 1;
  if (category === 'LIFR') jet = ceilingFt(report) < JET_CEILING_FT || seeingM(report) < JET_VIS_M ? 0 : JET_LOW;
  const wind = Math.max(report?.windKt ?? 0, report?.gustKt ?? 0);
  piston *= clamp((WIND_NONE_KT - wind) / (WIND_NONE_KT - WIND_FULL_KT), 0, 1);
  if (grounding(report?.wx)) piston = 0;
  // 1 in daylight, 0 from the end of civil twilight.
  const day = clamp((sunDeg + DUSK_DEG) / DUSK_DEG, 0, 1);
  const lamps = lit(field);
  piston *= day + (1 - day) * (lamps ? NIGHT_PISTON : 0);
  jet *= day + (1 - day) * (lamps ? 1 : 0);
  return { category, piston, jet };
}

/**
 * Whether a parked aeroplane may set out, for aerodrome.js: 0 not in this,
 * 2 yes, 1 only when nobody else is due. Without it the next departure is
 * whoever has stood longest, and at an airport with airliners, whose hour is
 * never empty, that was a Cessna into the fog.
 *
 * @param {string} type  'CNJ' is a business jet, anything else has a propeller
 * @param {number} u     in [0, 1), this aeroplane's own
 */
export function mayGo(type, flying, u) {
  const share = type === 'CNJ' ? flying.jet : flying.piston;
  if (!(share > 0)) return 0;
  return u < share ? 2 : 1;
}

/**
 * Whether a field of light aircraft has to be started again: hardly anybody
 * flew in the weather it was made in, and now at least about half do. Not
 * from half to all: that field is flying, and a cloud base going up and down
 * past 3,000 ft would empty and refill the apron every hour.
 *
 * @param {number} was  the piston share in the worst weather since it was made
 * @param {number} now  the piston share now, with the light
 */
export const cleared = (was, now) => was <= PISTON.IFR && now >= 0.4;

/**
 * A field's hour with the weather taken out of it.
 *
 * @param {number} all     movements an hour, as the timetable and the counts have them (movements.js `perHour`)
 * @param {number} light   the light aircraft's share of those (`lightShare`)
 * @param {number} jets    the business jets' share of the light aircraft (`jetShare`)
 * @param {{piston: number, jet: number}} flying  `lightFlying`
 * @returns {{perHour: number, light: number, jets: number}}  the same three, for what still flies
 */
export function hourIn(all, light, jets, flying) {
  const jet = jets * flying.jet;
  const left = jet + (1 - jets) * flying.piston;
  const perHour = all * (1 - light + light * left);
  return {
    perHour,
    light: perHour > 0 ? (all * light * left) / perHour : 0,
    jets: left > 0 ? jet / left : 0,
  };
}
