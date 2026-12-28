// Which way a compass points, anywhere on earth.
//
// A runway's number is its MAGNETIC heading in tens of degrees, and half the
// runways in the airfield index are known by nothing else: OurAirports has a
// length and a name for them and no end coordinates, so they are laid out
// around the airport position on the heading the number gives. Drawn as a
// true heading that is right in Europe, where a compass points north to
// within a few degrees, and twenty degrees out in Brazil, New Zealand, South
// Africa and Alaska — the strip lies across the one on the photograph, and
// too far off for OpenStreetMap's runway to be recognised as the same one.
//
// This is the World Magnetic Model 2025 (NOAA NCEI and the British
// Geological Survey, public domain): the main field to degree and order 12,
// with its yearly change. Coefficients from WMM.COF of 13 November 2024, in
// the file's own order: for each n = 1..12 and m = 0..n the four numbers
// g, h (nT) and their change per year. `npm run test:magvar` holds it to the
// model's own published test values.

// prettier-ignore
const COEFFICIENTS = [
  -29351.8,0,12,0, -1410.8,4545.4,9.7,-21.5, -2556.6,0,-11.6,0, 2951.1,-3133.6,-5.2,-27.7,
  1649.3,-815.1,-8,-12.1, 1361,0,-1.3,0, -2404.1,-56.6,-4.2,4, 1243.8,237.5,0.4,-0.3,
  453.6,-549.5,-15.6,-4.1, 895,0,-1.6,0, 799.5,278.6,-2.4,-1.1, 55.7,-133.9,-6,4.1,
  -281.1,212,5.6,1.6, 12.1,-375.6,-7,-4.4, -233.2,0,0.6,0, 368.9,45.4,1.4,-0.5,
  187.2,220.2,0,2.2, -138.7,-122.9,0.6,0.4, -142,43,2.2,1.7, 20.9,106.1,0.9,1.9, 64.4,0,-0.2,0,
  63.8,-18.4,-0.4,0.3, 76.9,16.8,0.9,-1.6, -115.7,48.8,1.2,-0.4, -40.9,-59.8,-0.9,0.9,
  14.9,10.9,0.3,0.7, -60.7,72.7,0.9,0.9, 79.5,0,0,0, -77,-48.9,-0.1,0.6, -8.8,-14.4,-0.1,0.5,
  59.3,-1,0.5,-0.8, 15.8,23.4,-0.1,0, 2.5,-7.4,-0.8,-1, -11.1,-25.1,-0.8,0.6,
  14.2,-2.3,0.8,-0.2, 23.2,0,-0.1,0, 10.8,7.1,0.2,-0.2, -17.5,-12.6,0,0.5, 2,11.4,0.5,-0.4,
  -21.7,-9.7,-0.1,0.4, 16.9,12.7,0.3,-0.5, 15,0.7,0.2,-0.6, -16.8,-5.2,0,0.3, 0.9,3.9,0.2,0.2,
  4.6,0,0,0, 7.8,-24.8,-0.1,-0.3, 3,12.2,0.1,0.3, -0.2,8.3,0.3,-0.3, -2.5,-3.3,-0.3,0.3,
  -13.1,-5.2,0,0.2, 2.4,7.2,0.3,-0.1, 8.6,-0.6,-0.1,-0.2, -8.7,0.8,0.1,0.4, -12.9,10,-0.1,0.1,
  -1.3,0,0.1,0, -6.4,3.3,0,0, 0.2,0,0.1,0, 2,2.4,0.1,-0.2, -1,5.3,0,0.1, -0.6,-9.1,-0.3,-0.1,
  -0.9,0.4,0,0.1, 1.5,-4.2,-0.1,0, 0.9,-3.8,-0.1,-0.1, -2.7,0.9,0,0.2, -3.9,-9.1,0,0, 2.9,0,0,0,
  -1.5,0,0,0, -2.5,2.9,0,0.1, 2.4,-0.6,0,0, -0.6,0.2,0,0.1, -0.1,0.5,-0.1,0, -0.6,-0.3,0,0,
  -0.1,-1.2,0,0.1, 1.1,-1.7,-0.1,0, -1,-2.9,-0.1,0, -0.2,-1.8,-0.1,0, 2.6,-2.3,-0.1,0, -2,0,0,0,
  -0.2,-1.3,0,0, 0.3,0.7,0,0, 1.2,1,0,-0.1, -1.3,-1.4,0,0.1, 0.6,0,0,0, 0.6,0.6,0.1,0,
  0.5,-0.1,0,0, -0.1,0.8,0,0, -0.4,0.1,0,0, -0.2,-1,-0.1,0, -1.3,0.1,0,0, -0.7,0.2,-0.1,-0.1,
];
const EPOCH = 2025;
const DEGREE = 12;

// WGS84, and the sphere the coefficients are given on, in kilometres.
const A = 6378.137;
const E2 = (1 / 298.257223563) * (2 - 1 / 298.257223563);
const REFERENCE_KM = 6371.2;
const RAD = Math.PI / 180;

// The recursion's square roots, which depend on nothing but n and m.
const index = (n, m) => (n * (n + 1)) / 2 + m;
const ROOT = new Float64Array(index(DEGREE, DEGREE) + 1);
for (let n = 2; n <= DEGREE; n += 1) {
  for (let m = 0; m < n; m += 1) ROOT[index(n, m)] = Math.sqrt(n * n - m * m);
}
const P = new Float64Array(ROOT.length);
const DP = new Float64Array(ROOT.length);
const COS = new Float64Array(DEGREE + 1);
const SIN = new Float64Array(DEGREE + 1);

/**
 * The year a runway number is read for when nobody says: numbers are
 * repainted every decade or two, so there is no right answer, and the field
 * moves a degree in five to ten years almost everywhere.
 */
export const MAGVAR_YEAR = 2026;

/**
 * Magnetic declination in degrees, east positive: what to ADD to a magnetic
 * heading to get a true one. Null where it means nothing — at the magnetic
 * poles the horizontal field vanishes and a compass points nowhere — and for
 * a position that is not one.
 *
 * At the ground unless a height above the ellipsoid is given, in kilometres:
 * the height of an airfield changes the answer by hundredths of a degree, and
 * the parameter is there because the model's test values are given aloft.
 */
export function declination(lat, lon, year = MAGVAR_YEAR, heightKm = 0) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90) return null;
  const years = year - EPOCH;

  // Geodetic to geocentric: the model is written on a sphere.
  const sinLat = Math.sin(lat * RAD);
  const cosLat = Math.cos(lat * RAD);
  const rc = A / Math.sqrt(1 - E2 * sinLat * sinLat);
  const p = (rc + heightKm) * cosLat;
  const z = (rc * (1 - E2) + heightKm) * sinLat;
  const r = Math.hypot(p, z);
  // Colatitude on the sphere: cos and sin of it.
  const ct = z / r;
  const st = p / r;

  for (let m = 0; m <= DEGREE; m += 1) {
    COS[m] = Math.cos(m * lon * RAD);
    SIN[m] = Math.sin(m * lon * RAD);
  }

  // Schmidt semi-normalised associated Legendre functions and their
  // derivatives to colatitude.
  P[0] = 1;
  DP[0] = 0;
  P[index(1, 0)] = ct;
  DP[index(1, 0)] = -st;
  P[index(1, 1)] = st;
  DP[index(1, 1)] = ct;
  for (let n = 2; n <= DEGREE; n += 1) {
    const k = Math.sqrt(1 - 1 / (2 * n));
    const above = index(n - 1, n - 1);
    P[index(n, n)] = k * st * P[above];
    DP[index(n, n)] = k * (st * DP[above] + ct * P[above]);
    for (let m = 0; m < n; m += 1) {
      const one = index(n - 1, m);
      const two = m <= n - 2 ? index(n - 2, m) : -1;
      const carry = Math.sqrt((n - 1) * (n - 1) - m * m);
      const p2 = two < 0 ? 0 : P[two];
      const dp2 = two < 0 ? 0 : DP[two];
      P[index(n, m)] = ((2 * n - 1) * ct * P[one] - carry * p2) / ROOT[index(n, m)];
      DP[index(n, m)] = ((2 * n - 1) * (ct * DP[one] - st * P[one]) - carry * dp2) / ROOT[index(n, m)];
    }
  }

  // North and east on the sphere, then north turned back to the ellipsoid.
  let north = 0;
  let east = 0;
  let down = 0;
  const ratio = REFERENCE_KM / r;
  let power = ratio * ratio;
  let c = 0;
  for (let n = 1; n <= DEGREE; n += 1) {
    power *= ratio;
    for (let m = 0; m <= n; m += 1, c += 4) {
      const g = COEFFICIENTS[c] + years * COEFFICIENTS[c + 2];
      const h = COEFFICIENTS[c + 1] + years * COEFFICIENTS[c + 3];
      const i = index(n, m);
      const along = g * COS[m] + h * SIN[m];
      north += power * along * DP[i];
      east += power * m * (g * SIN[m] - h * COS[m]) * P[i];
      down -= power * (n + 1) * along * P[i];
    }
  }
  // At the pole of the sphere east/sin(colatitude) has no value; there is no
  // airfield within a kilometre of it.
  if (st < 1e-7) return null;
  east /= st;
  // The angle between the sphere's vertical and the ellipsoid's.
  const tilt = Math.asin(ct) - lat * RAD;
  const x = north * Math.cos(tilt) - down * Math.sin(tilt);
  // A compass needs something to pull it sideways. Under 2,000 nT of
  // horizontal field the model itself calls the direction unreliable.
  if (Math.hypot(x, east) < 2000) return null;
  return Math.atan2(east, x) / RAD;
}

// Where a runway number is NOT magnetic. Canada numbers the runways of its
// Northern Domestic Airspace on true north, because a compass that close to
// the magnetic pole is no use: Resolute Bay's 17T/35T lies on 173 degrees
// true with the compass 15 degrees out. The line below is the southern edge
// of that region as the index itself shows it — drawn between the surveyed
// runways whose number agrees with their true bearing (Paulatuk, Kugluktuk,
// Ekati, Coral Harbour, Cape Dorset, Qikiqtarjuaq) and those whose number
// agrees with the compass (Tuktoyaktuk, Fort Good Hope, Deline, Yellowknife,
// Ivujivik, Kangiqsujuaq) — as [longitude, latitude] corners, west to east.
const CANADA_TRUE_EDGE = [
  [-141, 70.5], [-128, 70.5], [-124, 67], [-117, 66], [-112, 63.6], [-100, 60],
  [-88, 60], [-82, 63.3], [-72, 63.3], [-71.9, 65], [-50, 65],
];

/** Is a Canadian field here numbered on true north? */
function northOfTheCompass(lat, lon) {
  const edge = CANADA_TRUE_EDGE;
  if (lon < edge[0][0] || lon > edge[edge.length - 1][0]) return false;
  for (let i = 1; i < edge.length; i += 1) {
    if (lon > edge[i][0]) continue;
    const [lon0, lat0] = edge[i - 1];
    const [lon1, lat1] = edge[i];
    return lat >= lat0 + ((lat1 - lat0) * (lon - lon0)) / (lon1 - lon0);
  }
  return false;
}

/**
 * The true bearing, in degrees, that a runway's name stands for at a field:
 * ten times its number, with the compass's error there taken out. Null when
 * the name is not a number ("H1", "N/S", "ALL"). Not rounded and not wrapped
 * to 0..360 — what it feeds is a sine and a cosine.
 *
 * A name that says so itself ("17T") is already true, and so is every runway
 * in Arctic Canada and in Antarctica, where a compass is no use either and
 * stations number on true or grid north: read magnetic, McMurdo's skiway
 * turned 140 degrees.
 *
 * Measured on the 17,178 runways of the index whose ends were surveyed, as
 * the angle between this and the line through the two ends: read as a true
 * heading the number is more than 15 degrees out on 2,251 of them, read this
 * way on about two hundred, and the middle error falls from 5.5 to 3.3
 * degrees, which is what rounding to ten degrees leaves.
 */
export function bearingOfNumber(name, lat, lon, country = '') {
  const read = /^\s*(\d{1,2})\s*(T?)/i.exec(name ?? '');
  const number = read ? Number(read[1]) : NaN;
  if (!(number >= 1 && number <= 36)) return null;
  const magnetic = number * 10;
  if (read[2] || country === 'AQ' || (country === 'CA' && northOfTheCompass(lat, lon))) return magnetic;
  return magnetic + (declination(lat, lon) ?? 0);
}

/**
 * Whether directions are given on true north here, for somebody who has a
 * position and no country: Arctic Canada as above, Antarctica, and north of
 * 82 degrees, where airliners switch over as well. Greenland is inside the
 * box Canada's line is drawn in and numbers its runways by the compass, so
 * the strait between the two is a line of its own.
 */
export function trueNorthAt(lat, lon) {
  if (lat < -60 || lat > 82 || declination(lat, lon) === null) return true;
  const strait = lat > 75 ? -74 : -61;
  return lon < strait && northOfTheCompass(lat, lon);
}

/** What to take off a true heading to get the one a pilot reads. */
export const variation = (lat, lon) => (trueNorthAt(lat, lon) ? 0 : declination(lat, lon));
