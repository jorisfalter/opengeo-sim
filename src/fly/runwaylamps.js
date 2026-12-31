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
// Sequenced flashers over the outer 600 m, twice a second. What lies in the
// runway's own surface, and the rows of red beside the last of the approach,
// is further down: `runwaySystem`.

// Spacings and extents, in metres.
export const EDGE_STEP = 60;
export const APPROACH_STEP = 30;
export const APPROACH_RUN = 900;
export const CROSSBAR_AT = 300;
export const CROSSBAR_HALF = 15;
export const CAUTION_ZONE = 600;
export const CAUTION_MIN_LENGTH = 1800;

// Which runways have anything in front of the threshold at all.
//
// Every lit runway used to get the whole system above — 900 m of centreline,
// a crossbar and the rabbit — so a 900 m strip at a flying club was lit like
// the main runway at Frankfurt, and at night the first thing you saw of it
// was a strobe running in across the fields. That is not what such a field
// has. An approach lighting system belongs to an instrument runway, and the
// one fact the index has that tells an instrument runway from a club strip
// is its length: ICAO's code 4 starts at 1,800 m.
//
// Measured against the only open, runway-by-runway record of what is
// installed, the FAA's NASR file (cycle of 26 November 2026, public domain),
// over the 11,804 ends of lit runways in the United States:
//
//                       ends   any approach lights
//   paved, < 1,200 m    3,116     0.2 %
//   paved, 1,200-1,500  2,064     1.6 %
//   paved, 1,500-1,800  2,342     9 %
//   paved, 1,800-2,400  1,622    30 %
//   paved, >= 2,400     1,292    61 %
//   unpaved, any        1,368     0.9 %
//
// Drawing them at every end was right at 13 % of those ends; this rule is
// right at 84 %.
//
// Below 1,800 m nine ends in ten have nothing, and off the pavement almost
// none do; from 1,800 m up is where they start to be the rule at airports
// with scheduled service, which is most of what the index has at that length
// outside America (2,485 of 2,811 lit runways over 2,400 m have an IATA
// code). The edge lights and the two bars stay on every lit runway: those
// are what `lighted` says is there. What the rule still gets wrong is the
// long runway that has its system at one end only, which in America is most
// of them: the index cannot say which end, so both get one.
export const APPROACH_MIN_LENGTH = 1800;
// The index's surfaces that are not pavement. 'other' is left in, because
// it is "not said" rather than "grass".
const UNPAVED_SURFACES = new Set(['soft', 'snow', 'water']);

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

// How much of itself a lamp shows by day.
//
// Reported from randomlander after a morning's flying at Fiumicino and
// Zürich in sunshine: "our runway is lit like hell, but nothing else is".
// Both halves of that are right. The rest of the aerodrome (nightscape.js)
// switches off at dawn, and the runway did not — it was drawn at full
// opacity at noon, which no runway is. A lamp in sunlight is competing with
// sunlit concrete and loses: from the air a lit runway by day looks exactly
// like an unlit one, which is why a daylight approach is flown on the
// markings and the PAPI and not on the edge lights at all.
//
// Two exceptions, and they are what these numbers are for. Approach lights
// run at a day setting that *is* meant to be seen, faintly, at the top of
// the glide. And in murk the whole system comes back no matter what the hour
// is, because that is the weather it exists for: a CAT II approach at noon
// in 400 m is landed on these lamps.
export const DAY_SHOW_VIS_M = 9000;
export const DAY_RUNWAY_ALPHA = 0;
export const DAY_APPROACH_ALPHA = 0.16;
export const DAY_SIZE = 0.55;
// Below this there is not enough dusk or murk for a strobe to add anything,
// and a flashing lamp in bright sun reads as a fault.
export const FLASH_SHOW_MIN = 0.12;
// Dusk is not half as dark as night at night factor 0.5 — the lamps are
// already doing most of the work by the time the sun is on the horizon, so
// the ramp is bent towards the light rather than straight.
export const DUSK_BEND = 0.65;

// The halo: how many pixels across at its widest, and the visibility above
// which there is nothing to see at all, because the air is clear and a lamp
// is a lamp.
export const HALO_PIXELS = 17;
export const HALO_CLEAR_M = 10000;
// How far the runway's own lamps are drawn in clear air. Beyond this they
// are a row of pixels on the horizon and not a runway, and the terrain under
// them is a guess.
export const LAMP_RANGE_M = 28000;
export const HALO_MAX_ALPHA = 0.34;
// Beyond this there is no point having put them there, and installing them
// costs a terrain probe.
export const RANGE_M = 45000;

// What a big airport's runway has besides its edges, and what a landing there
// after dark is mostly made of: a line of lamps down the middle, a carpet of
// them where the wheels go down, and red rows either side of the last 300 m
// in front of it. ICAO's Annex 14 and the FAA's AIM 2-1-5 give the figures.
//
// Centreline lamps every 15 m; white, then red and white by turns from 900 m
// before the end, then red for the last 300 m.
export const CENTRE_STEP = 15;
export const CENTRE_MIXED = 900;
export const CENTRE_RED = 300;
// Barrettes of three either side of the middle, every 30 m for 900 m, or to
// the middle of a runway too short for that.
export const TOUCHDOWN_STEP = 30;
export const TOUCHDOWN_RUN = 900;
export const TOUCHDOWN_LAMPS = [9, 10.5, 12];
// In front of the threshold: each station is a bar of five lamps rather than
// one, and the crossbar is filled in. With touchdown lights behind it there
// are red rows out to 270 m, in line with them, and a second crossbar at 150.
export const BARRETTE_LAMPS = [1, 2];
export const SIDE_ROW_RUN = 270;
export const INNER_BAR_AT = 150;
// A precision runway's threshold is a line of green, not seven lamps.
export const THRESHOLD_STEP = 3;

// Which runways have the lamps in the surface. Nothing open says so for the
// whole world, but how long a runway is and how many airline routes leave its
// airport (public/airports/routes.json) come close. Against the FAA's NASR
// file (26 November 2026), over the 2,828 ends of lit paved runways of
// 1,800 m or more: 535 have centreline lights and 301 touchdown lights.
//
//                                   drawn at   of which really have them
//   centreline, 2,100 m, 10 routes    488            360
//   touchdown,  2,700 m, 30 routes    238            131
//
// So nearly half of the touchdown carpets in America are one too many: there
// most runways have one at one end, and the index cannot say which.
export const CENTRE_MIN_LENGTH = 2100;
export const CENTRE_MIN_ROUTES = 10;
export const TOUCHDOWN_MIN_LENGTH = 2700;
export const TOUCHDOWN_MIN_ROUTES = 30;
// How far the closely packed lamps are drawn in clear air. They are set in
// the ground and stand metres apart: further out they are one white smear.
export const FINE_RANGE_M = 9000;

const clamp01 = (value) => Math.min(1, Math.max(0, value));

/**
 * Whether a runway has approach lights — the centreline, the crossbar and
 * the rabbit — in front of its threshold. A runway given without a surface
 * is taken as paved, which is what every caller before this one assumed.
 *
 * @param {{lengthM: number, surface?: string}} approach
 */
export function hasApproachLights(approach) {
  // To the whole metre: the index is in feet, and a runway of 1,800 m is
  // 5,905 ft there, which comes back as 1,799.8.
  return Math.round(approach.lengthM) >= APPROACH_MIN_LENGTH && !UNPAVED_SURFACES.has(approach.surface);
}

/**
 * What a runway has beyond its edge lights and bars.
 *
 * @param {{lengthM: number, surface?: string}} approach
 * @param {number|null} [routes]  airline routes leaving the airport, null
 *        while nobody knows: then it is lit as if there were none
 * @returns {{approach: boolean, centreline: boolean, touchdown: boolean}}
 */
export function runwaySystem(approach, routes = null) {
  const front = hasApproachLights(approach);
  const length = Math.round(approach.lengthM);
  const least = (metres, count) => front && length >= metres && (routes ?? 0) >= count;
  return {
    approach: front,
    centreline: least(CENTRE_MIN_LENGTH, CENTRE_MIN_ROUTES),
    touchdown: least(TOUCHDOWN_MIN_LENGTH, TOUCHDOWN_MIN_ROUTES),
  };
}

/** Both sides of the physical pavement, including displaced thresholds. */
export function runwayEdges(approach) {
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
  return out;
}

/**
 * Every lamp for one runway, as `{ along, across, colour, approach?, flash?, fine? }`.
 *
 * `colour` is a name and not a colour, so that this file need not know what
 * a Color is. `flash` is present only on the strobes, and is the order in
 * which they fire: 0 is the lamp furthest from the field, because the sweep
 * runs inwards. `fine` is on the lamps that stand metres apart, which are
 * drawn smaller, nearer and without a glow each.
 *
 * @param {{lengthM: number, widthM: number, displacedM?: number, surface?: string}} approach
 * @param {number|null} [routes]  as for `runwaySystem`
 */
export function runwayLamps(approach, routes = null) {
  const system = runwaySystem(approach, routes);
  const out = runwayEdges(approach);
  const half = Math.max(9, approach.widthM / 2);
  const displaced = approach.displacedM ?? 0;
  // The pavement starts behind the threshold when the threshold is displaced.
  const finish = approach.lengthM - displaced;
  // The bars, seven lamps across each, which is what makes them read as a bar
  // rather than as two more edge lights.
  for (let i = 0; i < 7; i += 1) {
    out.push({ along: finish, across: -half + (i * (half * 2)) / 6, colour: 'red' });
  }
  const gaps = system.approach ? Math.max(6, Math.ceil((half * 2) / THRESHOLD_STEP)) : 6;
  for (let i = 0; i <= gaps; i += 1) {
    out.push({ along: 0, across: -half + (i * (half * 2)) / gaps, colour: 'green' });
  }
  const fine = (along, across, colour) => out.push({ along, across, colour, fine: true });
  const pair = (along, across, colour) => {
    fine(along, -across, colour);
    fine(along, across, colour);
  };
  if (system.centreline) {
    for (let i = 1; i * CENTRE_STEP < finish; i += 1) {
      const left = finish - i * CENTRE_STEP;
      const red = left <= CENTRE_RED || (left <= CENTRE_MIXED && i % 2 === 0);
      fine(i * CENTRE_STEP, 0, red ? 'red' : 'white');
    }
  }
  if (system.touchdown) {
    const run = Math.min(TOUCHDOWN_RUN, finish / 2);
    for (let along = TOUCHDOWN_STEP; along <= run; along += TOUCHDOWN_STEP) {
      for (const across of TOUCHDOWN_LAMPS) pair(along, across, 'white');
    }
  }
  // In front of the threshold.
  // These say so about themselves rather than being recognised by having a
  // negative `along`, because the pavement also starts at a negative `along`
  // when the threshold is displaced: on a runway with four hundred metres of
  // displacement that test called fourteen edge lights approach lights, and
  // they would have kept an approach light's day setting in bright sunshine.
  if (!system.approach) return out;
  for (let along = -APPROACH_STEP; along >= -APPROACH_RUN; along -= APPROACH_STEP) {
    out.push({ along, across: 0, colour: 'white', approach: true });
  }
  for (let i = -2; i <= 2; i += 1) {
    if (i === 0) continue;
    out.push({
      along: -CROSSBAR_AT, across: (i * CROSSBAR_HALF) / 2, colour: 'white', approach: true,
    });
  }
  // What makes a row of dots into bars. These have no day setting: five
  // faint lamps on top of each other at two miles would be a bright one.
  for (let along = -APPROACH_STEP; along >= -APPROACH_RUN; along -= APPROACH_STEP) {
    for (const across of BARRETTE_LAMPS) pair(along, across, 'white');
  }
  for (let across = 4.5; across < CROSSBAR_HALF; across += 1.5) {
    if (across !== CROSSBAR_HALF / 2) pair(-CROSSBAR_AT, across, 'white');
  }
  if (system.touchdown) {
    for (let along = -APPROACH_STEP; along >= -SIDE_ROW_RUN; along -= APPROACH_STEP) {
      for (const across of TOUCHDOWN_LAMPS) pair(along, across, 'red');
    }
    for (const across of [4.5, 6, 7.5]) pair(-INNER_BAR_AT, across, 'white');
  }
  // The rabbit.
  let order = 0;
  for (let along = -FLASH_RUN; along <= -FLASH_FROM + 1; along += FLASH_STEP) {
    out.push({ along, across: 0, colour: 'flash', flash: order, approach: true });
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

/**
 * How far a lamp of a given design range actually carries, in this air.
 *
 * Every kind of lamp has a distance beyond which drawing it is wrong for its
 * own reasons — a taxiway edge light is a few watts behind a blue filter and
 * ten thousand of them at twenty kilometres are a blue stripe along the
 * horizon, while a floodlight mast is genuinely the first thing you see.
 * Those are properties of the lamp. This is the property of the weather, and
 * it applies to both: nothing is visible further than the murk allows.
 *
 * Reported from randomlander, on final at Schiphol in 2.4 km of mist: the
 * runway lamps were correctly murked away and the apron, five kilometres
 * further on, was still at full blaze. You could see the apron and not the
 * runway, which is upside down.
 *
 * There is deliberately no threshold in here. The first version had one, at
 * the 9999 a METAR uses for "ten kilometres or more", on the reasoning that
 * such a report must not be read as a literal ten kilometres. The reasoning
 * was about a number this simulator never sees: weather.js already turns
 * "10+" into forty kilometres (CLEAR_M) before anything else looks at it.
 * What the threshold did do was put a step in the middle of ordinary haze —
 * a fifty-metre climb could take the visibility from 9,500 to 10,028 and
 * jump the apron masts from fourteen kilometres of reach to twenty-six in
 * one frame.
 *
 * @param {number} designM      how far this kind of lamp carries in clear air
 * @param {number} visibilityM  what sky.js has, which is the report corrected
 *                              for being above a shallow fog layer
 */
export function murkRange(designM, visibilityM) {
  if (!Number.isFinite(visibilityM)) return designM;
  return Math.min(designM, murkOf(visibilityM, 1).reach);
}

/**
 * How brightly the runway's own lamps burn, between daylight and night.
 *
 * One number drives it — `show`, from zero in clear sunshine to one at night
 * or in thick murk — and everything else here is that number applied to the
 * things a point primitive has: opacity for the steady lamps, a smaller
 * opacity floor for the approach lights (which have a day setting in life),
 * a size factor so that a lamp in daylight is not just transparent but
 * small, and the strobes' opacity, which is zero until there is something
 * for a strobe to show against.
 *
 * @param {number} visibilityM
 * @param {number} night  0 by day, 1 after the end of civil twilight
 */
/**
 * What the lamps do in a world that has no weather in it.
 *
 * lights.js can be handed no sky at all — it is published for other projects
 * to use, and one of them may not have a sky.js. The documented behaviour
 * there is "steady and clear": every lamp alight, nothing flashing. Without
 * this the no-sky path ran `lampGlow(60000, 0)`, which is a clear noon, and
 * a consumer on the documented path would have lost its runway lighting
 * altogether.
 */
export const STEADY = Object.freeze({
  show: 1, runway: 1, approach: 1, size: 1, flash: 0,
});

export function lampGlow(visibilityM, night) {
  const dark = clamp01(night) ** DUSK_BEND;
  const murky = clamp01((DAY_SHOW_VIS_M - visibilityM) / (DAY_SHOW_VIS_M - 800));
  const show = Math.max(dark, murky);
  return {
    show,
    runway: DAY_RUNWAY_ALPHA + (1 - DAY_RUNWAY_ALPHA) * show,
    approach: DAY_APPROACH_ALPHA + (1 - DAY_APPROACH_ALPHA) * show,
    size: DAY_SIZE + (1 - DAY_SIZE) * show,
    flash: show > FLASH_SHOW_MIN ? 0.45 + 0.55 * show : 0,
  };
}
