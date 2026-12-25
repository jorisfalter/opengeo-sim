/**
 * The glide path: an approach built out of geometry, not out of radio.
 *
 * There is no ILS in this simulator and there cannot be one. The field index
 * comes from OurAirports, which is public domain and is why it is used; its
 * `navaids` table holds eleven thousand beacons and not one localizer or
 * glideslope. The installations themselves — frequency, course, the angle a
 * particular mountain field steepens its path to — live in databases we may
 * not ship: X-Plane's `earth_nav.dat` is GPL, openAIP needs a key and forbids
 * commercial use. `scripts/build-airport-index.mjs` already refuses apt.dat
 * for the same reason.
 *
 * What we do have is where the pavement is. Eleven French runways and nine
 * Portuguese ones were measured off the orthophoto this month to twenty
 * centimetres, and every other one has a published length, heading and
 * displaced threshold. From that, a standard final approach is arithmetic:
 * a 3° slope to a point fifty feet over the threshold. That is what a PAPI
 * shows you out of the window and what an RNAV approach flies, and neither
 * needs a transmitter on the ground.
 *
 * So the geometry is exact and the thing it describes is named honestly: this
 * is a 3° glide path to a surveyed threshold, not runway 27's ILS.
 *
 * Nothing here touches Cesium or the DOM — see papi.js for the lights and
 * panel.js for the glass.
 */
import { runwayLine, plainLine } from './airports.js';
import { components } from './weather.js';

const M = 111320;
const FT = 0.3048;
const DEG = Math.PI / 180;

/** The slope. Three degrees is the standard everywhere it is not impossible. */
export const GLIDE_DEG = 3;
/** Threshold crossing height: where the path ends, fifty feet over the bar. */
export const TCH_FT = 50;
/** Full-scale localizer deflection, the real ±2.5° of a course sector. */
export const LOC_FULL_DEG = 2.5;
/** Full-scale glideslope deflection, the real ±0.7°. */
export const GS_FULL_DEG = 0.7;
/**
 * The four PAPI units, from the one nearest the runway outwards. The nearest
 * carries the steepest setting, so on a correct 3° path the two nearest the
 * asphalt are red and the two outside them white — that is the picture, and
 * it is this way round because the angles are.
 */
export const PAPI_ANGLES = [3.5, 3.1667, 2.8333, 2.5];
/** How far out the needles come alive: 25 NM, and within 35° of the course. */
export const RANGE_M = 46300;
export const CAPTURE_DEG = 35;
/**
 * The shortest runway worth an approach.
 *
 * Nothing below about six hundred metres carries published approach guidance
 * anywhere, and a glider strip does not have a PAPI beside it. Siegerland is
 * the case that forced the number: beside its 1620 m runway the index lists a
 * 600 m grass strip, a 500 m cross strip and a 300 m glider lane, and standing
 * on the 13 threshold the aeroplane was told it was approaching the glider
 * lane — which was true of the geometry and nonsense in the cockpit.
 */
export const MIN_LENGTH_M = 600;

const metres = (from, to) => ({
  n: (to.lat - from.lat) * M,
  e: (to.lon - from.lon) * M * Math.cos(from.lat * DEG),
});

const wrap = (deg) => {
  let d = deg % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
};

/** One landable direction: where its threshold is and which way it points. */
function end(airport, strip, runway, which, pair = 0) {
  const length = strip.length;
  const rad = strip.heading * DEG;
  const alongN = Math.cos(rad);
  const alongE = Math.sin(rad);
  const low = which === 'le';
  // The displaced threshold is published data and it moves the aiming point,
  // so it moves the path: a glide path to the painted end of the pavement at
  // a field with three hundred metres of displacement is three hundred metres
  // of approach lights you would be landing on.
  const displaced = ((low ? runway.leDisplacedFt : runway.heDisplacedFt) ?? 0) * FT;
  const back = (length / 2 - displaced) * (low ? -1 : 1);
  const scale = Math.cos(airport.lat * DEG);
  // The height the path aims at is the height of *this* threshold, which is
  // not the field elevation: the field's is one number for the whole aerodrome
  // and is usually the highest point of the landing area. OurAirports has both
  // thresholds for twelve thousand runways; where it does not, the field
  // elevation is the only number there is and the path says so.
  const published = low ? runway.leElevationFt : runway.heElevationFt;
  const elevFt = Number.isFinite(published) ? published : (airport.elevationFt ?? 0);
  // How the pavement runs away from this end, in per cent, positive uphill.
  // Both thresholds or nothing: a gradient worked out from one surveyed end
  // and one field elevation is the difference between two different kinds of
  // number, and at a field with any slope at all the field elevation is the
  // high end by definition — which would invent a gradient at every flat
  // field that happens to have one threshold surveyed. 12,166 of the index's
  // 34,829 runways have both; the rest say null and are flown as flat.
  const far = low ? runway.heElevationFt : runway.leElevationFt;
  const slopePct =
    Number.isFinite(published) && Number.isFinite(far) && length > 1
      ? (((far - published) * FT) / length) * 100
      : null;
  return {
    ident: airport.ident,
    name: airport.name,
    runway: (low ? runway.leId : runway.heId) || '?',
    // Which strip this is and which way down it, so that a caller holding one
    // end can find the other one. By name was the obvious way and the wrong
    // way: a runway with no ids has `'?'` at both ends, so the other end of
    // it is itself. Found by review.
    pair,
    low,
    slopePct,
    lat: strip.lat + (back * alongN) / M,
    lon: strip.lon + (back * alongE) / (M * scale),
    course: ((strip.heading + (low ? 0 : 180)) % 360 + 360) % 360,
    elevFt,
    // Whether that height is the threshold's own or the whole field's, because
    // on a sloping runway the difference is the difference between a glide
    // path and a guess, and nothing downstream should have to assume.
    surveyedEnd: Number.isFinite(published),
    // Runway lighting, the one thing OurAirports says about what is installed
    // here. A PAPI is not an edge light, but an unlit runway has neither.
    lighted: Boolean(runway.lighted),
    lengthM: length,
    surface: runway.surface ?? '',
    widthM: Math.max(18, (runway.widthFt ?? 100) * FT),
    displacedM: displaced,
    measured: Boolean(runway.measured),
  };
}

/**
 * Every direction you could land at a field, both ends of every runway.
 *
 * A runway the index could not place is left out rather than approached. When
 * the two end coordinates disagree with the published length by more than a
 * third, `runwayLine` falls back to laying the strip out around the airport
 * point on the heading in its number — good enough to start an aeroplane on,
 * nowhere near good enough to hang a glide path on, because the thing it
 * describes may be a few hundred metres from the real asphalt. A path to a
 * guessed threshold is worse than no path at all: it looks exactly as
 * convincing as a correct one.
 */
export function approachEnds(airport, floorM = MIN_LENGTH_M) {
  if (!airport?.runways?.length) return [];
  const out = [];
  const main = runwayLine(airport);
  if (main && !main.laidOut && main.length >= floorM) {
    const strip = { lat: main.lat, lon: main.lon, heading: main.heading, length: main.length };
    out.push(end(airport, strip, main.runway, 'le', 0), end(airport, strip, main.runway, 'he', 0));
  }
  airport.runways.slice(1).forEach((runway, i) => {
    const strip = plainLine(airport, runway);
    if (strip && strip.length >= floorM) {
      out.push(end(airport, strip, runway, 'le', i + 1), end(airport, strip, runway, 'he', i + 1));
    }
  });
  return out;
}

/**
 * The first field in a nearest-first list that has a runway an approach can
 * be hung on, or null.
 *
 * "The nearest aerodrome" was the answer for the field you are flying over,
 * and the nearest is often a strip nobody can land on: climbing out of Dole
 * to the north-east it is Sermange (400 m) and then Vigearde (220 m), and from
 * 17 km out the ATC panel named itself after them and said it had no runway,
 * while the weather block in the same panel was reading Dole's METAR. The test is the
 * one the panel's runway list already makes — `approachEnds` — so a real
 * small field (600 m of grass with ends the index can place) still counts,
 * and a field the panel would have nothing to say about does not.
 */
export function landableField(fields, floorM = MIN_LENGTH_M) {
  return fields.find((field) => approachEnds(field, floorM).length > 0) ?? null;
}

/**
 * The runway a field is using, in the order a controller would read them out.
 *
 * Takeoff and landing are the same question — which way is the wind — so this
 * is one function and both callers use it. The sort is the one the ATC panel
 * has used all along, and the reasons are the same three:
 *
 * - **Headwind, in half-knot buckets.** The two ends of one runway differ by
 *   a quarter of a degree of course, and that quarter degree is not a reason
 *   to put a 700 m strip above a 2,020 m one.
 * - **Then whether this aeroplane can use it**, from `minRunwayFt`.
 * - **Then length**, which is what settles two parallels.
 *
 * What it cannot know is a noise preference. Schiphol lands on the Polderbaan
 * and departs from its other end; nothing in OurAirports says so, and nothing
 * here invents it. Wind is the part that is in the data, and wind is enough to
 * stop us doing the one thing that is always wrong: lining up downwind.
 */
export function windRunways(airport, report, shortestM = 0, floorM = MIN_LENGTH_M) {
  return approachEnds(airport, floorM)
    .map((end) => ({ end, usable: end.lengthM >= shortestM, ...components(report, end.course) }))
    .sort(
      (a, b) =>
        Math.round(b.head * 2) - Math.round(a.head * 2) ||
        Number(b.usable) - Number(a.usable) ||
        b.end.lengthM - a.end.lengthM,
    );
}

// A gradient at which a runway stops having two usable directions. Two per
// cent is 20 m of climb in a kilometre: on the take-off run it is the
// difference between accelerating and not, and it is far outside what a
// survey error produces over a runway's length. 127 of the index's runways
// are at or past it, from Courchevel's 12% down to Zell am See's 6%.
export const STEEP_PCT = 2;

/**
 * The end to take off from, or null when nothing here can decide it.
 *
 * Two questions, and they are answered by different things.
 *
 * **Which runway** is the wind's to answer, and `windRunways` above answers
 * it. Below four knots, or with a direction a METAR will not commit to
 * (`VRB`), the wind has no opinion worth having and the field's main runway —
 * the one the index lists first — is used, which is what this simulator
 * always did.
 *
 * **Which way down it** is usually the wind's as well, but not always, and
 * this is the part Joris pointed at: plenty of runways are only ever used in
 * one direction. There are two reasons for that and they are not the same
 * kind of fact.
 *
 * - **Gravity**, which is in the data. Courchevel is 537 m at 12% average and
 *   19.6% at its steepest, with a cliff at the bottom: you land uphill and
 *   you take off downhill, in any wind there is, because the alternative is
 *   not flying. Lukla is 11.6% the other way round, Megève 8.3%. That is
 *   measurable from the two threshold elevations and it outranks the wind
 *   here, which is the one place in this file where something does.
 * - **A published restriction**, which is not in the data. Frankfurt's
 *   Landebahn Nordwest takes landings and no departures at all; Schiphol
 *   lands on the Polderbaan's 18R and departs from its 36L. Those are
 *   decisions about noise and layout, written in an AIP, and no amount of
 *   geometry recovers them. This file does not pretend otherwise.
 */
export function departureEnd(airport, report, shortestM = 0, floorM = 0) {
  // No length floor by default, unlike an approach. `MIN_LENGTH_M` keeps a
  // glide path off a 200 m strip, which is right for arriving and wrong for
  // departing:
  // `startFrom` will happily put the aeroplane on any runway there is, and
  // the fields this function most needs to get right are exactly the ones
  // under that floor — Courchevel is 537 m and Lukla 527. With the floor in
  // place this returned null at both of them and the simulator went on using
  // the end the index lists first, which at Lukla is uphill into the
  // mountain. Caught by a test that was passing at Courchevel for the wrong
  // reason: there the first-listed end happens to be the downhill one.
  //
  // A caller that has to hand the answer to something which *does* use the
  // floor passes it in. `offerWindRunway` does: it writes its pick into
  // `atcChoice`, and the glide path then looks that runway up in
  // `approachEnds`, which would not have it. 584 fields in the index can
  // produce such an end in a 12 kt wind.
  const rows = windRunways(airport, report, shortestM, floorM);
  if (!rows.length) return null;
  // The field's own runway, the one the index lists first and the field is
  // named after. If it is not in `rows` this function says nothing at all.
  //
  // That is not caution, it is the measurement: when the main runway's two
  // end coordinates contradict its published length, `runwayLine` lays it out
  // around the airport point instead, `approachEnds` leaves it out for being
  // laid out rather than surveyed, and whatever else is mapped at that field
  // is then the only thing here to choose from. Review checked what that
  // costs against the shipped index: a PC-24 in a 12 kt wind went to a 931 m
  // strip at HKLU instead of the field's 2,000 m runway, and to 2,820 m at
  // UTAM instead of 3,800 m — twelve fields in all. `startFrom`'s own
  // fallback lays the main runway out around the airport point, which
  // airports.js calls good enough to start an aeroplane on, and that is the
  // better of the two answers.
  const first = airport.runways[0];
  const onMain = (row) =>
    row.end.pair === 0 && (row.end.runway === (first?.leId || '?') || row.end.runway === (first?.heId || '?'));
  if (!rows.some(onMain)) return null;
  const windy = Boolean(report) && report.windDeg !== null && report.windKt >= 4;
  const chosen = windy
    ? rows.find((row) => row.usable) ?? rows.find(onMain)
    : rows.find((row) => onMain(row) && row.end.low);
  if (!chosen) return null;
  if (chosen.end.slopePct !== null && Math.abs(chosen.end.slopePct) >= STEEP_PCT) {
    if (chosen.end.slopePct < 0) return chosen.end; // already pointing downhill
    const other = rows.find((row) => row.end.pair === chosen.end.pair && row.end.low !== chosen.end.low);
    return other ? other.end : chosen.end;
  }
  // Nothing to say: no wind worth the name and no slope worth the name. The
  // start keeps the behaviour it has always had.
  if (!windy) return null;
  return chosen.head > 0 ? chosen.end : null;
}

/**
 * The end you are actually arriving at.
 *
 * Two things decide it, the way they decide it in the cockpit: where you are
 * — is this end's extended centreline pointing at you — and where you are
 * heading. Position alone picks nonsense overhead the field, where every end
 * is equally "out there"; heading alone picks the runway you happen to be
 * tracking across the circuit. The sum of the two, with position counting
 * more, picks what a pilot would call downwind for.
 */
export function pickEnd(ends, aircraft) {
  const scored = ends.map((approach) => {
    const d = metres(approach, aircraft);
    const toPlane = (Math.atan2(d.e, d.n) / DEG + 360) % 360;
    // Zero when the aeroplane sits straight out on this end's final.
    const offCourse = Math.abs(wrap(toPlane - ((approach.course + 180) % 360)));
    const heading = aircraft.heading === undefined ? null : (aircraft.heading / DEG + 360) % 360;
    const offHeading = heading === null ? 0 : Math.abs(wrap(heading - approach.course));
    return { score: offCourse + offHeading * 0.6, approach };
  });
  if (!scored.length) return null;
  scored.sort((a, b) => a.score - b.score);
  // Parallel runways are the same geometry twice and score within a degree of
  // each other, so geometry cannot separate them and something else has to:
  // the longer one, which is the one with the approach lights, the longer
  // taxi-off and the published procedure. Fifteen degrees is wide enough to
  // hold two parallels and far too narrow to reach a crossing runway.
  const close = scored.filter((entry) => entry.score <= scored[0].score + 15);
  close.sort((a, b) => b.approach.lengthM - a.approach.lengthM);
  return close[0].approach;
}

// What "lined up" means for `linedUp`: within 6° of the extended centreline
// (2.4 times the localizer's full scale, because this is hand-flown and not
// coupled), pointing down it within 25°, between 400 m and 10 km out, and
// low enough to be on an approach rather than passing over. 2,500 ft above
// the threshold is a 4.3° slope at 10 km, so a steep or high approach still
// counts; a circuit at 1,000 ft crossing the centreline does not, because
// its heading is 90° off.
const LINED_LOC_DEG = 6;
const LINED_HEADING_DEG = 25;
const LINED_FROM_M = 400;
const LINED_TO_M = 10000;
const LINED_HEIGHT_FT = 2500;

/**
 * The end you are unmistakably on final for, or null.
 *
 * Not the same question as `pickEnd`, which always answers and has to, from
 * anywhere in the circuit. This one answers only when the aeroplane itself
 * says which runway it is landing on — on the centreline, pointing down it,
 * low and close — and it is what lets that outrank a runway chosen earlier:
 * the one ATC handed out, or the one the wind put in use. Fly a circuit at
 * Twente after asking for 23 and land on 05, and from six kilometres out the
 * glide path, the PAPI and the lamps were still on 23, the PAPI four red
 * three kilometres behind you. Of several lined-up ends (parallels) the one
 * nearest its centreline.
 */
export function linedUp(ends, aircraft, altFt) {
  if (aircraft.heading === undefined || aircraft.heading === null) return null;
  const heading = (aircraft.heading / DEG + 360) % 360;
  let best = null;
  for (const approach of ends) {
    if (Math.abs(wrap(heading - approach.course)) > LINED_HEADING_DEG) continue;
    const d = deviation(approach, aircraft, altFt);
    if (d.toGo < LINED_FROM_M || d.toGo > LINED_TO_M) continue;
    if (Math.abs(d.locDeg) > LINED_LOC_DEG || d.heightFt > LINED_HEIGHT_FT) continue;
    if (!best || Math.abs(d.locDeg) < best.off) best = { approach, off: Math.abs(d.locDeg) };
  }
  return best?.approach ?? null;
}

/**
 * Where you are relative to the path, in the units a cockpit uses.
 *
 * `locDeg` and `gsDeg` are the angular errors — positive is right of course
 * and above the path — and the dots are those errors over a real full-scale
 * deflection, so one dot here means what one dot means on a PFD rather than
 * whatever looked right on screen. `altFt` is above mean sea level, the same
 * datum the field elevation is published on.
 */
export function deviation(approach, aircraft, altFt) {
  const d = metres(approach, aircraft);
  const rad = approach.course * DEG;
  const along = d.n * Math.cos(rad) + d.e * Math.sin(rad);
  const across = -d.n * Math.sin(rad) + d.e * Math.cos(rad);
  const toGo = -along; // metres still to fly to the threshold; negative is past it
  const heightFt = altFt - (approach.elevFt + TCH_FT);
  // Beyond the threshold there is no approach left to be off, and close in
  // the angles blow up: a hundred metres out, ten metres left is 6°.
  const base = Math.max(toGo, 150);
  const locDeg = (Math.atan2(across, base) / DEG);
  const slopeDeg = Math.atan2(heightFt * FT, base) / DEG;
  const targetFt = approach.elevFt + TCH_FT + (Math.max(toGo, 0) * Math.tan(GLIDE_DEG * DEG)) / FT;
  const live =
    toGo > 200 && toGo < RANGE_M && Math.abs(locDeg) < CAPTURE_DEG && heightFt > -100;
  return {
    toGo,
    across,
    heightFt,
    locDeg,
    gsDeg: slopeDeg - GLIDE_DEG,
    slopeDeg,
    locDots: locDeg / LOC_FULL_DEG,
    gsDots: (slopeDeg - GLIDE_DEG) / GS_FULL_DEG,
    targetFt,
    live,
  };
}

/**
 * Where the PAPI stands, and which way its lamps look.
 *
 * Left of the runway, abeam the aiming point, four units in a row running
 * away from the asphalt — which is where it is at the fields this draws it
 * at. The aiming point is three hundred metres in from the threshold on
 * anything long enough to have one; on a six-hundred-metre strip it is
 * proportional, because three hundred metres would put the lights halfway
 * down it.
 */
export function papiUnits(approach) {
  const rad = approach.course * DEG;
  const alongN = Math.cos(rad);
  const alongE = Math.sin(rad);
  const leftN = Math.sin(rad);
  const leftE = -Math.cos(rad);
  const aim = Math.min(300, Math.max(120, approach.lengthM * 0.25));
  const scale = Math.cos(approach.lat * DEG);
  return PAPI_ANGLES.map((angle, i) => {
    const out = approach.widthM / 2 + 15 + i * 9;
    return {
      angle,
      lat: approach.lat + (aim * alongN + out * leftN) / M,
      lon: approach.lon + (aim * alongE + out * leftE) / (M * scale),
    };
  });
}

/**
 * What a lamp shows from where you are: white above its setting, red below.
 *
 * This is the whole of a PAPI. There is no logic above the four lamps and no
 * picture to look up — each unit is a split beam, and which half of it you
 * are in is a question about one angle.
 */
export function papiColours(approach, aircraft, altFt) {
  const units = papiUnits(approach);
  return units.map((unit) => {
    const d = metres(unit, aircraft);
    const range = Math.hypot(d.n, d.e);
    // The lamp itself sits about a metre over the grass, which matters at a
    // hundred metres and not at all at ten kilometres.
    const lampFt = approach.elevFt + 3.3;
    const angle = Math.atan2((altFt - lampFt) * FT, Math.max(1, range)) / DEG;
    return { ...unit, range, white: angle >= unit.angle };
  });
}
