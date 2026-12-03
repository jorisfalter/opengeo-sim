// Where the lamps of a runway go, and when the strobes among them fire.
//
// Split out of lights.js for the reason sun.js is split out of sky.js: this
// part is arithmetic on a runway's length, width and heading, with no Cesium
// in it, so it can be checked in Node against the published spacings instead
// of by squinting at a screenshot. lights.js takes what comes out of here
// and turns it into points on a globe.
//
// Positions are in the runway's own frame. `along` is metres from the
// landing threshold, positive down the runway and negative out in front of
// it; `across` is metres right of the centreline. That frame is the whole
// trick: a crossbar is "300 m out, 15 m either side" and not two pages of
// trigonometry.
//
// The figures are the real ones. Runway edge lights at most 60 m apart,
// amber over the last 600 m of a runway long enough to need the warning.
// Approach centreline lights every 30 m for 900 m, with a crossbar at 300.
// Sequenced flashers over the outer 600 m, twice a second.

// Spacings and extents, in metres.
export const EDGE_STEP = 60;
export const APPROACH_STEP = 30;
export const APPROACH_RUN = 900;
export const CROSSBAR_AT = 300;
export const CROSSBAR_HALF = 15;
export const CAUTION_ZONE = 600;
export const CAUTION_MIN_LENGTH = 1800;

// The rabbit occupies the outer part of the system, between the crossbar and
// the far end, which is where ALSF-II puts it.
export const FLASH_FROM = CROSSBAR_AT;
export const FLASH_RUN = APPROACH_RUN;
export const FLASH_STEP = 30;
// Twice a second, and the sweep itself takes a fifth of that: fast enough
// that the eye reads one object moving rather than twenty lamps taking
// turns. Each lamp is lit for sixty milliseconds, which at 60 fps is four
// frames — the shortest flash that cannot fall between two of them.
export const FLASH_PERIOD_MS = 500;
export const FLASH_SWEEP_MS = 190;
export const FLASH_ON_MS = 60;

// The halo: how many pixels across at its widest, and the visibility above
// which there is nothing to see at all, because the air is clear and a lamp
// is a lamp.
export const HALO_PIXELS = 17;
export const HALO_CLEAR_M = 10000;
export const HALO_MAX_ALPHA = 0.34;
// Beyond this there is no point having put them there, and installing them
// costs a terrain probe.
export const RANGE_M = 45000;

const clamp01 = (value) => Math.min(1, Math.max(0, value));

/**
 * Every lamp for one runway, as `{ along, across, colour, flash? }`.
 *
 * `colour` is a name and not a colour, so that this file need not know what
 * a Color is. `flash` is present only on the strobes, and is the order in
 * which they fire: 0 is the lamp furthest from the field, because the sweep
 * runs inwards.
 *
 * @param {{lengthM: number, widthM: number, displacedM?: number}} approach
 */
export function runwayLamps(approach) {
  const out = [];
  const half = Math.max(9, approach.widthM / 2);
  const displaced = approach.displacedM ?? 0;
  // The pavement starts behind the threshold when the threshold is displaced.
  const start = -displaced;
  const finish = approach.lengthM - displaced;
  const caution = approach.lengthM >= CAUTION_MIN_LENGTH ? finish - CAUTION_ZONE : finish;

  for (let along = start; along <= finish + 1; along += EDGE_STEP) {
    out.push({ along, across: -half, colour: along >= caution ? 'amber' : 'white' });
    out.push({ along, across: half, colour: along >= caution ? 'amber' : 'white' });
  }
  // The bars, seven lamps across each, which is what makes them read as a bar
  // rather than as two more edge lights.
  for (let i = 0; i < 7; i += 1) {
    const across = -half + (i * (half * 2)) / 6;
    out.push({ along: 0, across, colour: 'green' });
    out.push({ along: finish, across, colour: 'red' });
  }
  // In front of the threshold.
  for (let along = -APPROACH_STEP; along >= -APPROACH_RUN; along -= APPROACH_STEP) {
    out.push({ along, across: 0, colour: 'white' });
  }
  for (let i = -2; i <= 2; i += 1) {
    if (i === 0) continue;
    out.push({ along: -CROSSBAR_AT, across: (i * CROSSBAR_HALF) / 2, colour: 'white' });
  }
  // The rabbit.
  let order = 0;
  for (let along = -FLASH_RUN; along <= -FLASH_FROM + 1; along += FLASH_STEP) {
    out.push({ along, across: 0, colour: 'flash', flash: order });
    order += 1;
  }
  return out;
}

/**
 * Whether one flasher is alight, at a moment.
 *
 * @param {number} nowMs
 * @param {number} order  0 is the lamp furthest out, which fires first
 * @param {number} total
 */
export function flasherLit(nowMs, order, total) {
  const span = total > 1 ? (order / (total - 1)) * FLASH_SWEEP_MS : 0;
  const since = (nowMs % FLASH_PERIOD_MS) - span;
  return since >= 0 && since < FLASH_ON_MS;
}

/**
 * How much glow a lamp has, and how far away it can still be seen.
 *
 * One function, so that the two can never disagree: a halo that grows while
 * the lamps stay visible to the horizon is a lamp that is in fog and not in
 * fog at the same time.
 *
 * @param {number} visibilityM  what the observation reports
 * @param {number} night        0 by day, 1 after the end of civil twilight
 */
export function murkOf(visibilityM, night) {
  const thick = clamp01((HALO_CLEAR_M - visibilityM) / (HALO_CLEAR_M - 500));
  return {
    // A glow needs something to glow against. In daylight haze a lamp is
    // washed out rather than haloed, so this is mostly a night effect.
    halo: thick * HALO_MAX_ALPHA * (0.3 + 0.7 * clamp01(night)),
    // Lamps carry about half as far again as the reported visibility, because
    // what a METAR reports is the range at which a dark object is lost, and a
    // light is not a dark object.
    reach: Math.min(RANGE_M, Math.max(900, visibilityM * 1.45)),
  };
}
