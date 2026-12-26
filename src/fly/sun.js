// Where the sun is, which is the only thing that decides whether it is night.
//
// Everything that happens after dark hangs off one number: how far the sun is
// below the horizon at the place you are flying over. Lights come on at dusk
// and not at a clock time; the ground goes dark over about twenty minutes and
// not at once; and an aeroplane at 10,000 ft sees a sun the ground lost a
// while ago, because the horizon drops away as you climb.
//
// The algorithm is the low-precision one from the Astronomical Almanac, good
// to about a hundredth of a degree over this century — four hundred times
// better than this needs, since dusk takes twenty minutes to move six
// degrees. It is pure arithmetic on a date and a position, so it can be
// checked against published sunrise tables without a browser, which is what
// scripts/test-sun.mjs does.

const DEG = Math.PI / 180;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/**
 * The sun's elevation and azimuth, in degrees, as seen from a place.
 *
 * Elevation is above the true horizon and ignores refraction, which lifts the
 * disc by about half a degree at the horizon. That matters for the printed
 * minute of sunrise and not at all for how dark it is.
 *
 * @param {Date|number} when
 * @param {number} latDeg
 * @param {number} lonDeg  east positive
 */
export function sunPosition(when, latDeg, lonDeg) {
  const ms = when instanceof Date ? when.getTime() : when;
  // Days since J2000.0 (2000-01-01 12:00 UTC).
  const n = ms / 86400000 + 2440587.5 - 2451545.0;

  const meanLongitude = 280.46 + 0.9856474 * n;
  const meanAnomaly = (357.528 + 0.9856003 * n) * DEG;
  // The equation of the centre: the orbit is an ellipse, so the sun runs
  // ahead of the mean in January and behind it in July.
  const lambda = (meanLongitude + 1.915 * Math.sin(meanAnomaly)
    + 0.02 * Math.sin(2 * meanAnomaly)) * DEG;
  const obliquity = (23.439 - 0.0000004 * n) * DEG;

  const declination = Math.asin(Math.sin(obliquity) * Math.sin(lambda));
  const rightAscension = Math.atan2(
    Math.cos(obliquity) * Math.sin(lambda),
    Math.cos(lambda),
  );

  // Greenwich mean sidereal time, in hours. The sky turns once per sidereal
  // day, which is four minutes short of a solar one; that difference is the
  // whole of why a star rises earlier each night.
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  const localSidereal = (gmst + lonDeg / 15) * 15 * DEG;
  const hourAngle = localSidereal - rightAscension;

  const lat = latDeg * DEG;
  const elevation = Math.asin(
    Math.sin(lat) * Math.sin(declination)
    + Math.cos(lat) * Math.cos(declination) * Math.cos(hourAngle),
  );
  const azimuth = Math.atan2(
    -Math.sin(hourAngle),
    Math.tan(declination) * Math.cos(lat) - Math.sin(lat) * Math.cos(hourAngle),
  );

  return {
    elevationDeg: elevation / DEG,
    azimuthDeg: ((azimuth / DEG) % 360 + 360) % 360,
  };
}

/**
 * How far below the horizon the sun has to be before it is dark *here*.
 *
 * From a cockpit the horizon is not level: at height you look down at it, so
 * the sun is still up for you when it has set for the field below. The dip is
 * 1.758 minutes of arc for each square root of a metre of height — the
 * geometric figure is 1.93, and refraction bends the rest back over the edge.
 * At 35,000 ft that comes to 3.0 degrees, which near sunset at our latitudes
 * is a quarter of an hour of extra daylight: the reason a westbound evening
 * flight seems to hang in the sunset.
 */
export const horizonDipDeg = (heightM) => (heightM > 0 ? 0.0293 * Math.sqrt(heightM) : 0);

// Civil twilight is the sun six degrees down: the moment the published tables
// call the end of useful daylight, when the brightest stars appear and street
// lighting is fully on. Above +2 nothing is lit; the ramp between is the
// twenty minutes of dusk, and it is the only part of this file anybody will
// actually look at.
const LIGHTS_ON_DEG = 2;
const FULL_DARK_DEG = -6;

/**
 * One number for the whole of night: 0 in daylight, 1 when it is properly
 * dark, and the dusk ramp in between.
 *
 * @param {number} elevationDeg  the sun's elevation, horizon dip already added
 */
export const nightFactor = (elevationDeg) =>
  clamp((LIGHTS_ON_DEG - elevationDeg) / (LIGHTS_ON_DEG - FULL_DARK_DEG), 0, 1);

// The star map is six photographs a thousand pixels square: 0.87 MB to fetch
// and 25 MB of texture once it is on the graphics card, and by day the sky is
// drawn over every one of them. So it is asked for when it is about to be
// seen and not before (`holdStars` in sky.js). Four degrees up is two above
// where the first lamp comes on and ten above where the first star does. On
// the equator, where the sun goes down fastest, that is eight minutes before
// the lamps and forty before the stars (scripts/test-sun.mjs), and longer
// everywhere else.
const STARS_DEG = 4;

/**
 * Whether it is late enough to want the stars.
 *
 * @param {number} elevationDeg  the sun's elevation, horizon dip already added
 */
export const starsOut = (elevationDeg) => elevationDeg < STARS_DEG;

/**
 * How dark it is where you are, from a time and a place.
 *
 * Returns the sun's elevation corrected for your own height, and the night
 * factor that follows from it. Everything that switches on after dark —
 * street lighting, lit windows, the taxiway, the landing lights — reads this
 * and nothing else, so that they all come on together and at the right
 * moment, which is what makes dusk look like dusk rather than like a switch.
 */
export function darkness(when, latDeg, lonDeg, heightM = 0) {
  const { elevationDeg, azimuthDeg } = sunPosition(when, latDeg, lonDeg);
  const seen = elevationDeg + horizonDipDeg(heightM);
  return { elevationDeg: seen, azimuthDeg, night: nightFactor(seen) };
}
