// Where the concrete is, and where the paint on it goes.
//
// The arithmetic half of pavement.js, with no Cesium in it, for the reason
// runwaylamps.js is split out of lights.js: a centreline turned into a
// forty-five metre ribbon is geometry on paper, and a wrong ribbon looks
// exactly like a right one until you are standing on it.
//
// Why this exists at all. Everything this simulator shows of the ground is a
// photograph draped over terrain, and that is fine from the air and useless
// at eye height. Standing on the concrete with the eye five metres up, the
// line of sight meets the ground at about one and a half degrees, so a
// twenty-five centimetre texel covers some ten metres in the viewing
// direction — stretched by a factor of forty. No sharper photograph fixes
// that, because the problem is not the resolution but the angle. Reported
// from randomlander, where following an airliner to the gate turned the
// world into a flat brown smear, and reproduced here at Schiphol at forty-
// seven feet.
//
// The fix is the one every serious simulator uses: at eye height, stop
// showing the photograph and show the surface. Runways, taxiways and aprons
// as flat geometry with crisp edges and the markings painted on.
//
// The outlines come from OpenStreetMap through randomlander's finder, which
// already fetches a bounding box per aerodrome and keeps it on disk. Half of
// what comes back is a line with a width — a taxiway centreline — and the
// other half is an outline, which is what an apron is.
//
// Everything here works in a local metric frame around the first point, so
// that "eleven metres left of the centreline" is eleven metres and not two
// pages of spherical trigonometry. Over an aerodrome, which is at most a few
// kilometres across, that frame is accurate to centimetres.

const M_PER_DEG = 111320;
const DEG = Math.PI / 180;

// Annex 14 and the FAA's AC 150/5340-1, rounded to what can be seen.
export const CENTRELINE_STRIPE_M = 30;
export const CENTRELINE_GAP_M = 20;
export const CENTRELINE_WIDTH_M = 0.9;
// A runway threshold is a set of longitudinal bars, and how many there are
// says how wide the runway is: eight bars for thirty metres, twelve for
// forty-five, sixteen for sixty. That is a code a pilot can read from the
// air, which is why the number is computed and not chosen.
export const THRESHOLD_BAR_M = 1.8;
export const THRESHOLD_GAP_M = 1.8;
export const THRESHOLD_LENGTH_M = 30;
export const THRESHOLD_FROM_M = 6;
// The aiming point: two broad bars abreast, far enough down the runway to
// be what you are looking at in the flare.
export const AIMING_FROM_M = 400;
export const AIMING_LENGTH_M = 45;
export const AIMING_WIDTH_M = 6;
export const AIMING_OFFSET_M = 11;
export const AIMING_MIN_RUNWAY_M = 1500;
// Taxiway centrelines are a continuous yellow line, and narrower than a
// runway's. Painted at 15 cm in life, which at any useful distance is less
// than a pixel, so it is drawn wider — the one deliberate lie in this file.
export const TAXI_LINE_M = 0.5;

const lonScale = (lat) => M_PER_DEG * Math.cos(lat * DEG);

/**
 * A local metric frame around a latitude.
 *
 * `to` turns [lat, lon] into metres east and north of the origin; `from`
 * turns them back.
 */
export function frameAt(lat0, lon0) {
  const ew = lonScale(lat0);
  return {
    to: ([lat, lon]) => [(lon - lon0) * ew, (lat - lat0) * M_PER_DEG],
    from: ([x, y]) => [lat0 + y / M_PER_DEG, lon0 + x / ew],
  };
}

/** Total length of a line, in metres, in a metric frame. */
export function lengthOf(xy) {
  let total = 0;
  for (let i = 1; i < xy.length; i += 1) {
    total += Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]);
  }
  return total;
}

/**
 * The point at a distance along a line, and the direction there.
 *
 * @returns {{x: number, y: number, dx: number, dy: number}|null}
 */
export function alongLine(xy, distance) {
  if (xy.length < 2) return null;
  let left = distance;
  for (let i = 1; i < xy.length; i += 1) {
    const dx = xy[i][0] - xy[i - 1][0];
    const dy = xy[i][1] - xy[i - 1][1];
    const leg = Math.hypot(dx, dy);
    if (leg <= 0) continue;
    if (left <= leg || i === xy.length - 1) {
      const t = Math.max(0, Math.min(1, left / leg));
      return {
        x: xy[i - 1][0] + dx * t,
        y: xy[i - 1][1] + dy * t,
        dx: dx / leg,
        dy: dy / leg,
      };
    }
    left -= leg;
  }
  return null;
}

/**
 * A centreline widened into a surface.
 *
 * Both sides are walked and the far one is reversed, which gives a ring that
 * goes round the outside once — a polygon, not a bow tie. Corners are mitred
 * by averaging the directions of the two legs that meet there; on the bends
 * a taxiway actually has, which are gentle, that is indistinguishable from
 * the real fillet and it cannot produce the spike a true mitre produces at a
 * hairpin.
 *
 * @param {Array<[number, number]>} xy  the centreline, in metres
 * @param {number} widthM
 * @returns {Array<[number, number]>} a closed ring, in metres
 */
export function ribbon(xy, widthM) {
  const half = widthM / 2;
  const points = xy.filter((p, i) => i === 0
    || Math.hypot(p[0] - xy[i - 1][0], p[1] - xy[i - 1][1]) > 0.01);
  if (points.length < 2) return [];
  const left = [];
  const right = [];
  for (let i = 0; i < points.length; i += 1) {
    const before = i > 0 ? i - 1 : 0;
    const after = i < points.length - 1 ? i + 1 : points.length - 1;
    let dx = points[after][0] - points[before][0];
    let dy = points[after][1] - points[before][1];
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    // Normal to the direction of travel: ninety degrees to port.
    const nx = -dy * half;
    const ny = dx * half;
    left.push([points[i][0] + nx, points[i][1] + ny]);
    right.push([points[i][0] - nx, points[i][1] - ny]);
  }
  return left.concat(right.reverse());
}

/**
 * A rectangle of paint lying along a line.
 *
 * @param {{x: number, y: number, dx: number, dy: number}} at
 * @param {number} lengthM  along the direction
 * @param {number} widthM   across it
 * @param {number} offsetM  to the left of the line (negative is right)
 */
export function patch(at, lengthM, widthM, offsetM = 0) {
  const { dx, dy } = at;
  const nx = -dy;
  const ny = dx;
  const cx = at.x + nx * offsetM;
  const cy = at.y + ny * offsetM;
  const ax = (dx * lengthM) / 2;
  const ay = (dy * lengthM) / 2;
  const bx = (nx * widthM) / 2;
  const by = (ny * widthM) / 2;
  return [
    [cx - ax - bx, cy - ay - by],
    [cx + ax - bx, cy + ay - by],
    [cx + ax + bx, cy + ay + by],
    [cx - ax + bx, cy - ay + by],
  ];
}

/**
 * A broken line along a centreline: stripe, gap, stripe.
 *
 * @returns {Array<Array<[number, number]>>} one ring per stripe
 */
export function dashes(xy, { stripeM, gapM, widthM, fromM = 0, toM = null }) {
  const total = toM === null ? lengthOf(xy) : toM;
  const out = [];
  for (let s = fromM; s + stripeM <= total; s += stripeM + gapM) {
    const at = alongLine(xy, s + stripeM / 2);
    if (!at) break;
    out.push(patch(at, stripeM, widthM));
  }
  return out;
}

/**
 * Everything painted on one runway.
 *
 * Both ends get a threshold and an aiming point, because a runway is two
 * runways and which one is in use is not this file's business.
 *
 * @param {Array<[number, number]>} xy  the runway centreline, in metres
 * @param {number} widthM
 * @returns {Array<Array<[number, number]>>} rings of white paint
 */
export function runwayPaint(xy, widthM) {
  const out = [];
  const total = lengthOf(xy);
  if (total < 100) return out;

  // The centreline, which starts and ends well inside the thresholds.
  out.push(...dashes(xy, {
    stripeM: CENTRELINE_STRIPE_M,
    gapM: CENTRELINE_GAP_M,
    widthM: CENTRELINE_WIDTH_M,
    fromM: THRESHOLD_FROM_M + THRESHOLD_LENGTH_M + 12,
    toM: total - (THRESHOLD_FROM_M + THRESHOLD_LENGTH_M + 12),
  }));

  // The threshold bars. How many is the published code for the width, and
  // they are laid symmetrically about the centreline with a gap in the
  // middle, which is why the count is even and the centre is skipped.
  const bars = Math.max(4, Math.round(widthM / 3.75 / 2) * 2);
  const reversed = [...xy].reverse();
  for (const line of [xy, reversed]) {
    const at = alongLine(line, THRESHOLD_FROM_M + THRESHOLD_LENGTH_M / 2);
    if (!at) continue;
    const pitch = THRESHOLD_BAR_M + THRESHOLD_GAP_M;
    for (let i = 0; i < bars; i += 1) {
      // Half the bars either side, the innermost one standing clear of the
      // centreline by a bar's width.
      const rank = i < bars / 2 ? i - bars / 2 : i - bars / 2 + 1;
      out.push(patch(at, THRESHOLD_LENGTH_M, THRESHOLD_BAR_M, rank * pitch));
    }
    if (total >= AIMING_MIN_RUNWAY_M) {
      const aim = alongLine(line, AIMING_FROM_M + AIMING_LENGTH_M / 2);
      if (aim) {
        out.push(patch(aim, AIMING_LENGTH_M, AIMING_WIDTH_M, AIMING_OFFSET_M));
        out.push(patch(aim, AIMING_LENGTH_M, AIMING_WIDTH_M, -AIMING_OFFSET_M));
      }
    }
  }
  return out;
}

/**
 * How wide a surface is, when the data does not say.
 *
 * randomlander's finder fills the width in from the OSM tag where there is
 * one and from OurAirports for a runway. What is left is a taxiway nobody
 * has measured, and the figures below are what a taxiway is built to:
 * twenty-three metres takes a widebody, fifteen is a taxilane between
 * stands.
 */
export function widthOf(surface) {
  if (surface.width > 0) return surface.width;
  switch (surface.kind) {
    case 'runway': return 45;
    case 'taxiway': return 23;
    case 'taxilane': return 15;
    case 'stopway': return 45;
    case 'blast_pad': return 60;
    default: return 20;
  }
}

/**
 * Which surfaces are drawn, and in what order.
 *
 * Later wins where they overlap, and they overlap constantly: a taxiway
 * centreline runs across the apron it serves, and every runway has taxiways
 * ending on it. The order is the order they were built in life.
 */
export const LAYERS = ['blast_pad', 'stopway', 'apron', 'taxilane', 'taxiway', 'runway'];

export function sortSurfaces(surfaces) {
  const rank = (s) => {
    const i = LAYERS.indexOf(s.kind);
    return i < 0 ? -1 : i;
  };
  return [...surfaces]
    .filter((s) => rank(s) >= 0 && Array.isArray(s.points) && s.points.length >= 2)
    .sort((a, b) => rank(a) - rank(b));
}
