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
// How far inside the edge of the pavement paint stops. The bars above are
// sized for a 45 m runway, and drawn as they are on a narrow one they hang
// over the side: the aiming point stands eleven metres out and reaches
// fourteen, so on 18 m of asphalt both blocks lay in the grass, and the
// threshold bars of a 15, 23 or 30 m runway reached past the edge as well.
// That is common since every field got pavement, because an index runway
// with no width is drawn 18 m wide. The touchdown zone already stopped a
// metre short; now everything does, by squeezing rather than by dropping,
// since the threshold's bar count is the width code and the aiming point is
// what you look at in the flare.
export const PAINT_EDGE_M = 1;
// Before a displaced threshold (Annex 14, figure 5-2). Less than this is the
// index and OpenStreetMap disagreeing about where the asphalt stops.
export const DISPLACED_MIN_M = 45;
export const THRESHOLD_LINE_M = 1.8;
export const ARROW_EVERY_M = 60;
export const ARROW_HEAD_M = 10;
export const ARROW_HALF_M = 2.4;
export const ARROW_SHAFT_M = 20;
// Touchdown zone (Annex 14, pattern A): pairs of bar groups every 150 m from
// the threshold, three bars, three, two, two, one, one, each 22.5 m long and
// 3 m wide with 1.5 m between (5.2.6.7; 1.8 m is the threshold bar, not
// this). How many pairs a runway gets depends on its length, and the aiming
// point takes the place of the third pair (a two) — so a 2,400 m runway has
// six in all: 3, 3, aiming point, 2, 1, 1. Corrected by review.
export const TDZ_BAR_LENGTH_M = 22.5;
export const TDZ_BAR_M = 3;
export const TDZ_BAR_GAP_M = 1.5;
// How close to the centreline the innermost bar of a group may stand.
//
// Without a floor the group is pushed inwards on a narrow runway until it
// crosses the centreline: at 18 m the two innermost bars are both centred on
// offset zero, which is two identical polygons in the same GroundPrimitive —
// the exact stencil fight the white-and-yellow split in pavement.js was made
// to stop — and at 15 m the pair comes out inside out. Found by review,
// measured at 2,000 m by 18 and by 15. Below that width the group is cut
// short from the outside instead, by the pavement test in the loop.
export const TDZ_INNER_MIN_M = 1.5;
// No touchdown zone on a runway too short to have one. Annex 14's table
// starts at a pair for anything under 900 m, which is about a landing
// distance and not about a stub: OpenStreetMap splits a runway into pieces
// and tags each piece aeroway=runway, so without this the 579 m and 451 m
// fragments of Schiphol's 18R each collected twelve bars in the middle of
// pavement that is nowhere near anybody's touchdown zone. 24 spurious bars
// on the one baked field, found by review.
export const TDZ_MIN_RUNWAY_M = 900;
export const TDZ_GROUPS = [
  { at: 150, bars: 3 },
  { at: 300, bars: 3 },
  { at: 600, bars: 2 },
  { at: 750, bars: 1 },
  { at: 900, bars: 1 },
];
export const tdzPairs = (lengthM) => (lengthM < 900 ? 1 : lengthM < 1200 ? 2 : lengthM < 1500 ? 3 : lengthM < 2400 ? 4 : 6);
// The designator: the number twelve metres past the threshold bars, nine
// metres tall, with the L, C or R nearer the threshold so that an approaching
// pilot reads the number over the letter. Drawn in strokes, which from the
// cockpit is what painted figures look like anyway.
export const DESIGNATOR_GAP_M = 12;
export const GLYPH_HEIGHT_M = 9;
export const GLYPH_WIDTH_M = 4;
export const GLYPH_STROKE_M = 0.9;
export const GLYPH_SPACING_M = 2;
export const GLYPH_LINE_GAP_M = 6;
// Taxiway centrelines are a continuous yellow line, and narrower than a
// runway's. Painted at 15 cm in life, which at any useful distance is less
// than a pixel, so it is drawn wider — the one deliberate lie in this file.
export const TAXI_LINE_M = 0.5;
// The side stripes: a white line down each edge of a paved runway, its outer
// edge on the edge of the pavement (Annex 14, 5.2.7). 0.9 m wide on a runway
// of 30 m or more, 0.45 m on a narrower one. They are what makes a runway a
// long thin rectangle from five kilometres out, when the asphalt itself is
// the colour of the dry ground beside it. Everything else on the runway stops
// PAINT_EDGE_M short of the edge, so on a straight runway the two never
// touch: a stripe is at most 0.9 m wide and the rest stays a metre in.
export const SIDE_STRIPE_M = 0.9;
export const SIDE_STRIPE_NARROW_M = 0.45;
export const SIDE_STRIPE_WIDE_FROM_M = 30;
// How finely a stripe is cut where another runway crosses it.
const SIDE_STEP_M = 2;

// What a surface is made of, and what that does to the concrete shader.
//
// These three tables used to sit in pavement.js keyed on a bare word, and
// that was wrong in a way no screenshot showed. OSM qualifies a surface
// value with a colon: a runway cast in precast slabs is `concrete:plates`,
// not `concrete`. Delhi has ninety-five such surfaces and two
// `concrete:tiles`, and every one of them missed all three tables at once —
// so a concrete runway was painted the fallback grey for an unknown runway
// (darker than asphalt), given half the joint strength of concrete, and then
// given asphalt's bay spacing, which has no cross joints at all. The result
// was a runway with no slab grid in a colour no runway has: reported from
// another machine as "almost uniformly dark", which is exactly what it is.
//
// Hence the lookup below, which falls back on the word before the colon. It
// matters that the fallback is a *rule* and not four more rows: OSM has
// `concrete:lanes` too, and whatever it gets next.
//
// These were measured off aerial photography and were too dark, and the
// reason is worth keeping because it caught two of us out.
//
// The photographs are right: new asphalt is nearly black. But a runway in
// service is not new asphalt — it is a surface bleached by years of sun,
// and it is the bleached tone that a pilot sees. Worse, a dark base makes
// the variation on top of it invisible: the patches are a relative amount,
// so a third of #343537 is a handful of units out of 255, under what a
// tablet's gamma or a JPEG passes through. Drawing weathered tones instead
// of new ones costs nothing in truth and buys back the whole pattern.
//
// Lightened to the range measured on sunlit asphalt rather than fresh, on
// the ordering that still has to hold: concrete paler and bluer than
// asphalt, rubber at a touchdown zone darker than either.
export const SURFACE_SHADES = {
  asphalt: '#525357',
  concrete: '#6a6a6e',
  paved: '#5a5b5f',
  gravel: '#6b6459',
  grass: '#4a5a3a',
};

// Used when the surface is unknown or absent, by what the thing is. The
// runway tone is the one that showed up as "almost uniformly dark" at the
// two fields whose surface value fell through the table above.
export const KIND_SHADES = {
  runway: '#4e4f53',
  taxiway: '#55565a',
  taxilane: '#5a5b60',
  apron: '#616267',
  stopway: '#5e5447',
  blast_pad: '#5e5447',
};

// How much of a joint pattern a material has. Concrete is cast in bays and
// has them; asphalt is laid in passes and has the seams between those, which
// are fainter; grass and gravel have none.
export const SURFACE_JOINTS = { concrete: 1, asphalt: 0.5, paved: 0.6, gravel: 0, grass: 0 };

// The spacing of those joints, along the strip and across it, in metres.
// Concrete has both; asphalt has only the seam between two laying passes,
// which runs along the strip.
//
// The colon variants get concrete's own spacing and not a guess of their
// own. A precast plate is a different size from a cast bay and from a tile,
// but that size is a number to measure off a photograph, and nobody has
// measured it. Giving all three the bay of cast concrete is wrong by the
// size of a slab; giving them asphalt's is wrong by the whole pattern.
export const SURFACE_BAYS = { concrete: [5.0, 4.5], asphalt: [0, 3.9], paved: [0, 4.2] };

// OSM is typed in by people, and some of them type in their own language.
// All three runways at Le Bourget are tagged `surface=asfalt;beton`, which
// is Dutch, and which fell through exactly as `concrete:plates` did. These
// are the words that actually occur in the baked fields, not a translation
// table on spec: a new one shows up as a failing check in test-paving.mjs
// with the value printed, which is the moment to add it.
const SURFACE_WORDS = { asfalt: 'asphalt', beton: 'concrete' };

/**
 * The word a surface value is a kind of: `concrete:plates` is concrete, and
 * `asfalt;beton` is asphalt.
 *
 * A semicolon is OSM's separator for a surface that is more than one thing,
 * most important first, so the first value is the one to draw. A colon
 * qualifies the material — cast, in plates, in tiles — and the material is
 * what these tables are about.
 *
 * Empty for a missing value, so that a caller's own fallback takes over
 * rather than a table row for the string "undefined".
 */
export const surfaceBase = (value) => {
  if (typeof value !== 'string') return '';
  const word = value.split(';', 1)[0].split(':', 1)[0].trim().toLowerCase();
  return SURFACE_WORDS[word] ?? word;
};

/** Look a surface up in one of the tables above, by value then by base word. */
export const surfaceLook = (table, value) => {
  if (typeof value === 'string' && Object.hasOwn(table, value)) return table[value];
  const base = surfaceBase(value);
  return base && Object.hasOwn(table, base) ? table[base] : undefined;
};

/** The hex colour of one surface: by material, else by what it is. */
export const shadeFor = (surface) =>
  surfaceLook(SURFACE_SHADES, surface?.surface)
    ?? KIND_SHADES[surface?.kind]
    ?? '#45464a';

/**
 * How strongly to draw its joints.
 *
 * Only a runway is asked. Every other surface here has no direction this
 * module can know — a stopway is a two-point ribbon with no ref, an apron is
 * an outline — and a grid laid out north-up on a strip at 067° is worse than
 * a plain surface. An earlier version gave them one. Found by review.
 */
export const jointsFor = (surface) => surfaceLook(SURFACE_JOINTS, surface?.surface) ?? 0.5;

/** The bay spacing, along the strip and across it, in metres. */
export const baysFor = (surface) => surfaceLook(SURFACE_BAYS, surface?.surface) ?? [0, 3.9];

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

/** Whether non-neighbouring edges of a polygon ring cross or overlap. */
export function ringCrossesItself(ring) {
  const EPSILON = 1e-9;
  const side = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1])
    - (b[1] - a[1]) * (p[0] - a[0]);
  const onSegment = (a, b, p) => Math.abs(side(a, b, p)) <= EPSILON
    && p[0] >= Math.min(a[0], b[0]) - EPSILON
    && p[0] <= Math.max(a[0], b[0]) + EPSILON
    && p[1] >= Math.min(a[1], b[1]) - EPSILON
    && p[1] <= Math.max(a[1], b[1]) + EPSILON;
  const intersects = (a, b, c, d) => {
    const abC = side(a, b, c);
    const abD = side(a, b, d);
    const cdA = side(c, d, a);
    const cdB = side(c, d, b);
    if (((abC > EPSILON && abD < -EPSILON) || (abC < -EPSILON && abD > EPSILON))
      && ((cdA > EPSILON && cdB < -EPSILON) || (cdA < -EPSILON && cdB > EPSILON))) return true;
    return onSegment(a, b, c) || onSegment(a, b, d)
      || onSegment(c, d, a) || onSegment(c, d, b);
  };
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    for (let j = i + 2; j < ring.length; j += 1) {
      // The first and last edges are neighbours too.
      if (i === 0 && j === ring.length - 1) continue;
      const c = ring[j];
      const d = ring[(j + 1) % ring.length];
      if (intersects(a, b, c, d)) return true;
    }
  }
  return false;
}

/**
 * A centreline as paint-safe polygon rings.
 *
 * `ribbon` is one cheap polygon for an ordinary line. A mapped taxi route can
 * double back tightly, though, making that outline cross itself. Polygon
 * triangulators are free to connect a self-crossing outline in surprising
 * ways; at VTBS those connections appeared as loose yellow fragments beside
 * the taxiway. Only in that exceptional case, use one rectangle per leg and
 * a small square over every joint. Each ring is simple and their overlap is
 * the same colour, so the visible line remains continuous without invented
 * triangles.
 */
export function paintRibbons(xy, widthM) {
  const points = xy.filter((p, i) => i === 0
    || Math.hypot(p[0] - xy[i - 1][0], p[1] - xy[i - 1][1]) > 0.01);
  const whole = ribbon(points, widthM);
  if (!ringCrossesItself(whole)) return whole.length ? [whole] : [];

  const out = [];
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lengthM = Math.hypot(dx, dy);
    if (lengthM <= 0.01) continue;
    out.push(patch({
      x: (a[0] + b[0]) / 2,
      y: (a[1] + b[1]) / 2,
      dx: dx / lengthM,
      dy: dy / lengthM,
    }, lengthM, widthM));
    if (i < points.length - 1) {
      out.push(patch({ x: b[0], y: b[1], dx: 1, dy: 0 }, widthM, widthM));
    }
  }
  return out;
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

// Strokes of each figure in a 4 x 9 box: u across from the pilot's left, v
// up the runway away from the threshold. A seven-segment set for the digits;
// letters from the same strokes, the R with a diagonal leg.
const W = GLYPH_WIDTH_M;
const H = GLYPH_HEIGHT_M;
const MID = H / 2;
const SEG = {
  a: [[0, H], [W, H]],
  b: [[W, H], [W, MID]],
  c: [[W, MID], [W, 0]],
  d: [[0, 0], [W, 0]],
  e: [[0, MID], [0, 0]],
  f: [[0, H], [0, MID]],
  g: [[0, MID], [W, MID]],
};
const DIGIT = {
  0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc',
  5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg',
};
export const GLYPHS = {
  ...Object.fromEntries(Object.entries(DIGIT).map(([k, segs]) => [k, [...segs].map((c) => SEG[c])])),
  // A one is a single stroke down the middle of its box, not the right edge
  // of a seven-segment display: painted, '16' reads as one-six, not ' 16'.
  1: [[[W / 2, H], [W / 2, 0]]],
  L: [SEG.f, SEG.e, SEG.d],
  C: [SEG.a, SEG.f, SEG.e, SEG.d],
  R: [SEG.f, SEG.e, SEG.a, SEG.b, SEG.g, [[W * 0.35, MID], [W, 0]]],
};

/** A stroke between two points as a ring, in the frame of `at`. */
function stroke(at, [u0, v0], [u1, v1], widthM) {
  // u to starboard of the direction of travel, v along it.
  const rx = at.dy;
  const ry = -at.dx;
  const p = (u, v) => [at.x + rx * u + at.dx * v, at.y + ry * u + at.dy * v];
  const du = u1 - u0;
  const dv = v1 - v0;
  const len = Math.hypot(du, dv) || 1;
  // Lengthened by half a stroke at each end so the corners close.
  const eu = (du / len) * (widthM / 2);
  const ev = (dv / len) * (widthM / 2);
  const nu = (-dv / len) * (widthM / 2);
  const nv = (du / len) * (widthM / 2);
  return [
    p(u0 - eu + nu, v0 - ev + nv),
    p(u1 + eu + nu, v1 + ev + nv),
    p(u1 + eu - nu, v1 + ev - nv),
    p(u0 - eu - nu, v0 - ev - nv),
  ];
}

/**
 * A line of text painted across the runway, centred on the centreline,
 * its baseline `fromM` along the line `at` points.
 */
export function paintText(text, at, widthM = GLYPH_STROKE_M) {
  const chars = [...text].filter((c) => GLYPHS[c]);
  const total = chars.length * GLYPH_WIDTH_M + (chars.length - 1) * GLYPH_SPACING_M;
  const out = [];
  chars.forEach((c, i) => {
    const left = -total / 2 + i * (GLYPH_WIDTH_M + GLYPH_SPACING_M);
    for (const [a, b] of GLYPHS[c]) {
      out.push(stroke(at, [left + a[0], a[1]], [left + b[0], b[1]], widthM));
    }
  });
  return out;
}

/** Bearing of a line in the metric frame, degrees true. */
const bearingOf = (xy) => {
  const a = xy[0];
  const b = xy[xy.length - 1];
  return ((Math.atan2(b[0] - a[0], b[1] - a[1]) / DEG) + 360) % 360;
};

/**
 * Which designator belongs at the start of the line (landing in its
 * direction) and which at the end, from an OSM ref like '09R/27L'.
 *
 * Matched on the number against the line's true bearing, so the order the
 * ref is written in does not matter; magnetic variation is under 20 degrees
 * almost everywhere airliners land, and the two candidates are 180 apart.
 *
 * @returns {[string, string]|null}  [at the start, at the end]
 */
export function designators(ref, bearingDeg) {
  const parts = String(ref ?? '').toUpperCase().split('/').map((p) => p.trim());
  if (parts.length !== 2 || !parts.every((p) => /^\d{1,2}[LCR]?$/.test(p))) return null;
  const heading = (p) => (Number.parseInt(p, 10) * 10) % 360;
  const off = (p) => Math.abs(((heading(p) - bearingDeg + 540) % 360) - 180);
  const [a, b] = parts;
  return off(a) <= off(b) ? [a, b] : [b, a];
}

/** The part of a line between two distances along it. */
export function alongPart(xy, fromM, toM) {
  const start = alongLine(xy, fromM);
  const end = alongLine(xy, toM);
  if (!start || !end || toM <= fromM) return [];
  const out = [[start.x, start.y]];
  let run = 0;
  for (let i = 1; i < xy.length - 1; i += 1) {
    run += Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]);
    if (run > fromM + 0.5 && run < toM - 0.5) out.push(xy[i]);
  }
  out.push([end.x, end.y]);
  return out;
}

/**
 * The pavement before a displaced threshold: white arrows down the middle
 * that point at where landing starts, arrowheads abreast in front of it, and
 * a line right across (Annex 14, 5.2.4.9 and figure 5-2). No bars, no number,
 * no aiming point: those stand at the threshold.
 */
export function displacedPaint(xy, displacedM, widthM) {
  const out = [];
  if (displacedM < DISPLACED_MIN_M) return out;
  // An arrow whose point is `tipM` along the line and `side` off its middle.
  const arrow = (tipM, side, shaftM) => {
    const at = alongLine(xy, tipM);
    if (!at) return;
    const spot = (back, off) => [
      at.x - at.dx * back - at.dy * (side + off),
      at.y - at.dy * back + at.dx * (side + off),
    ];
    out.push([spot(0, 0), spot(ARROW_HEAD_M, ARROW_HALF_M), spot(ARROW_HEAD_M, -ARROW_HALF_M)]);
    if (shaftM > 0) {
      const w = CENTRELINE_WIDTH_M / 2;
      out.push([
        spot(ARROW_HEAD_M, w), spot(ARROW_HEAD_M + shaftM, w),
        spot(ARROW_HEAD_M + shaftM, -w), spot(ARROW_HEAD_M, -w),
      ]);
    }
  };
  const line = alongLine(xy, displacedM - THRESHOLD_LINE_M / 2);
  if (line) out.push(patch(line, THRESHOLD_LINE_M, widthM - 2 * PAINT_EDGE_M, 0));
  const heads = Math.max(2, Math.round(widthM / 15) * 2 - 1);
  const gap = (widthM - 2 * PAINT_EDGE_M) / heads;
  for (let i = 0; i < heads; i += 1) {
    arrow(displacedM - THRESHOLD_LINE_M - 2, (i - (heads - 1) / 2) * gap, 0);
  }
  for (let tip = displacedM - ARROW_EVERY_M / 2; tip - ARROW_HEAD_M - ARROW_SHAFT_M > 3; tip -= ARROW_EVERY_M) {
    arrow(tip, 0, ARROW_SHAFT_M);
  }
  return out;
}

/**
 * The runways whose paint is laid once over all their pieces.
 *
 * OpenStreetMap cuts a runway where something about it changes, and paint per
 * piece gave each its own thresholds: Fuerteventura 01 had piano keys on the
 * end of the asphalt, a kilometre before the place where landing starts.
 * Joris, 2026-12-28. A name whose pieces are not in one line (two grass
 * strips both called 09/27) is left to be painted piece by piece.
 *
 * @param {Map} runways  from runwaysOf
 * @param {Array<object>} surfaces
 * @param {Function} to
 * @returns {{lines: Array<{ref, xy, width, before}>, painted: Set<object>}}
 */
export function paintLines(runways, surfaces, to) {
  const lines = [];
  const painted = new Set();
  for (const [ref, { axis, ends, thresholds }] of runways) {
    const own = surfaces.filter((s) => s.kind === 'runway' && !s.area && s.ref === ref);
    const [ux, uy] = axis.unit;
    const [cx, cy] = axis.centre;
    const spans = [];
    let straight = true;
    for (const s of own) {
      const along = [];
      for (const p of s.points.map(to)) {
        if (Math.abs(-(p[0] - cx) * uy + (p[1] - cy) * ux) > SAME_RUNWAY_M) straight = false;
        along.push((p[0] - cx) * ux + (p[1] - cy) * uy);
      }
      spans.push([Math.min(...along), Math.max(...along)]);
    }
    // Pieces that leave a gap between them, or lie over one another, are not
    // one strip either.
    spans.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < spans.length; i += 1) {
      if (Math.abs(spans[i][0] - spans[i - 1][1]) > PIECE_GAP_M) straight = false;
    }
    if (!straight || !own.length) continue;
    // Along the pieces' own points, so that a runway with a kink of a few
    // metres in it keeps its paint in the middle.
    const xy = [...own, ...(ends.pieces ?? [])].flatMap((s) => s.points.map(to))
      .map((p) => [(p[0] - cx) * ux + (p[1] - cy) * uy, p])
      .sort((a, b) => a[0] - b[0])
      .filter(([m], i, all) => i === 0 || m - all[i - 1][0] > 1)
      .map(([, p]) => p);
    lines.push({
      ref,
      xy,
      width: Math.min(...own.map(widthOf)),
      before: [Math.max(0, thresholds[0] - ends.lo), Math.max(0, ends.hi - thresholds[1])],
    });
    for (const s of own) painted.add(s);
    for (const s of ends.pieces ?? []) painted.add(s);
  }
  return { lines, painted };
}

/** A line moved sideways by `offsetM` (to port), each point along the same normal `ribbon` uses. */
function offsetLine(points, offsetM) {
  return points.map((p, i) => {
    const before = i > 0 ? i - 1 : 0;
    const after = i < points.length - 1 ? i + 1 : points.length - 1;
    const dx = points[after][0] - points[before][0];
    const dy = points[after][1] - points[before][1];
    const len = Math.hypot(dx, dy) || 1;
    return [p[0] - (dy / len) * offsetM, p[1] + (dx / len) * offsetM];
  });
}

/** Whether a point is inside a ring (even-odd). */
function insideRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    // Indexed, not destructured: this runs a million times at a big field.
    const p = ring[i];
    const q = ring[j];
    if ((p[1] > y) !== (q[1] > y) && x < ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1]) + p[0]) inside = !inside;
  }
  return inside;
}

/**
 * The two side stripes of a runway, cut where another runway's pavement is.
 *
 * At a crossing the more important runway keeps its markings and the other
 * one's are interrupted (Annex 14, 5.2.1): `over` is the runways that win
 * over this one, as centrelines with a width, and a stripe stops where it
 * would run onto one of them. That is also what keeps a runway that
 * OpenStreetMap carries twice from getting its stripes twice. A taxiway does
 * not cut it: the stripe runs on past every taxiway entry, with the yellow
 * line crossing it, as it does in life.
 *
 * @param {Array<[number, number]>} xy  the runway centreline, in metres
 * @param {number} widthM  the width of the pavement drawn on that line
 * @param {Array<{xy: Array<[number, number]>, width: number}>} [over]
 * @returns {Array<Array<[number, number]>>} rings of white paint
 */
export function sideStripes(xy, widthM, over = []) {
  const points = xy.filter((p, i) => i === 0
    || Math.hypot(p[0] - xy[i - 1][0], p[1] - xy[i - 1][1]) > 0.01);
  const total = lengthOf(points);
  if (points.length < 2 || total < 100 || !(widthM >= 2 * (PAINT_EDGE_M + 1))) return [];
  // A way that comes back to where it began is the runway's outline mapped
  // without `area=yes` (SASQ 18/36), not its centreline: it has no two sides.
  const last = points[points.length - 1];
  if (Math.hypot(last[0] - points[0][0], last[1] - points[0][1]) < widthM) return [];
  const stripe = widthM >= SIDE_STRIPE_WIDE_FROM_M ? SIDE_STRIPE_M : SIDE_STRIPE_NARROW_M;
  const half = widthM / 2;
  const others = over
    .map((o) => ribbon(o.xy, o.width))
    .filter((ring) => ring.length >= 3)
    .map((ring) => ({
      ring,
      box: ring.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)],
        [Infinity, Infinity, -Infinity, -Infinity]),
    }));
  const covered = (x, y) => others.some(({ ring, box }) => x > box[0] && y > box[1] && x < box[2] && y < box[3]
    && insideRing(ring, x, y));
  const out = [];
  // The runway every two metres, walked once and used for both sides
  // rather than looked up from the start for every sample.
  const samples = [];
  if (others.length) {
    const steps = Math.ceil(total / SIDE_STEP_M);
    let i = 1;
    let done = 0;
    let leg = Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1]);
    for (let k = 0; k <= steps; k += 1) {
      const s = Math.min(total, k * SIDE_STEP_M);
      while (s - done > leg && i < points.length - 1) {
        done += leg;
        i += 1;
        leg = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
      }
      const dx = (points[i][0] - points[i - 1][0]) / leg;
      const dy = (points[i][1] - points[i - 1][1]) / leg;
      const m = Math.min(leg, s - done);
      samples.push({ s, x: points[i - 1][0] + dx * m, y: points[i - 1][1] + dy * m, dx, dy });
    }
  }
  for (const side of [1, -1]) {
    const middle = side * (half - stripe / 2);
    // The stretches of this side that are clear, sampled every two metres
    // along the runway at the middle of the stripe.
    const runs = [];
    let from = others.length ? null : 0;
    for (const at of samples) {
      const blocked = covered(at.x - at.dy * middle, at.y + at.dx * middle);
      if (!blocked && from === null) from = Math.max(0, at.s - SIDE_STEP_M / 2);
      if (blocked && from !== null) {
        runs.push([from, at.s - SIDE_STEP_M / 2]);
        from = null;
      }
    }
    if (from !== null) runs.push([from, total]);
    for (const [a, b] of runs) {
      if (b - a < 5) continue;
      const part = a <= 0 && b >= total ? points : alongPart(points, a, b);
      if (part.length < 2) continue;
      const outer = offsetLine(part, side * half);
      const inner = offsetLine(part, side * (half - stripe));
      const ring = outer.concat(inner.reverse());
      // A crossing outline triangulates into loose fragments (see
      // paintRibbons); better no stripe there than white shards.
      if (!ringCrossesItself(ring)) out.push(ring);
    }
  }
  return out;
}

/**
 * All the white paint on an aerodrome's runways, in metres.
 *
 * A runway is painted once along all its pieces where they lie in one line
 * (paintLines), and a piece that does not on its own. Each gets its side
 * stripes cut by the longer runways it crosses, so at a crossing the
 * shorter one's are interrupted and a runway carried twice gets one pair.
 *
 * @param {Map} runways  from runwaysOf
 * @param {Array<object>} surfaces  the aerodrome's surfaces; unpaved ones,
 *   areas and anything not a runway are passed over
 * @param {Function} to  [lat, lon] to metres
 * @returns {Array<Array<[number, number]>>} rings of white paint
 */
export function runwayMarks(runways, surfaces, to) {
  const paved = surfaces.filter((s) => !unpaved(s));
  const { lines, painted } = paintLines(runways, paved, to);
  const pieces = paved.filter((s) => s.kind === 'runway' && !s.area && !painted.has(s));
  const strips = [
    ...lines.map((line) => ({ key: line, xy: line.xy, width: line.width })),
    ...pieces.map((s) => ({ key: s, xy: s.points.map(to), width: widthOf(s) })),
  ].map((strip) => ({ ...strip, length: lengthOf(strip.xy) }))
    .sort((a, b) => b.length - a.length);
  const rank = new Map(strips.map((strip, i) => [strip.key, i]));
  const over = (key) => strips.slice(0, rank.get(key));
  const out = [];
  for (const line of lines) out.push(...runwayPaint(line.xy, line.width, line.ref, line.before, over(line)));
  for (const s of pieces) out.push(...runwayPaint(s.points.map(to), widthOf(s), s.ref, [0, 0], over(s)));
  return out;
}

/**
 * How far up the runway the designator reaches, from the threshold.
 *
 * The centreline has to start past it. It did not: the first dash runs from
 * 48 m to 78 m at 45 cm either side of the centre, and the two digits sit at
 * 62.5 to 72.4 m with a 1.1 m gap between them — so every runway with a ref
 * got a white bar painted down the middle of its own number, and through the
 * middle of the L or the R below it. Seven of Schiphol's eleven painted
 * runway ways. Found by review and measured before it was believed.
 */
export function designatorRun(name) {
  if (!name) return 0;
  const letter = /[LCR]$/.test(name);
  const base = THRESHOLD_FROM_M + THRESHOLD_LENGTH_M + DESIGNATOR_GAP_M;
  const top = base + (letter ? GLYPH_HEIGHT_M + GLYPH_LINE_GAP_M : 0);
  return top + GLYPH_HEIGHT_M + GLYPH_STROKE_M / 2;
}

/**
 * Everything painted on one runway.
 *
 * Both ends get a threshold and an aiming point, because a runway is two
 * runways and which one is in use is not this file's business.
 *
 * @param {Array<[number, number]>} xy  the runway centreline, in metres
 * @param {number} widthM
 * @param {string|null} ref  the OSM ref, '09R/27L'; numbers only with one
 * @param {[number, number]} [before]  metres of pavement in front of the
 *   threshold at the start and at the end of the line: where you may roll
 *   and take off but not touch down
 * @param {Array<{xy, width}>|null} [over]  the runways that cross this one
 *   and win, for the side stripes (see sideStripes); null paints none
 * @returns {Array<Array<[number, number]>>} rings of white paint
 */
export function runwayPaint(xy, widthM, ref = null, before = [0, 0], over = []) {
  const out = [];
  // Down the whole length, the pavement before a displaced threshold too.
  if (over) out.push(...sideStripes(xy, widthM, over));
  if (before[0] >= DISPLACED_MIN_M || before[1] >= DISPLACED_MIN_M) {
    const [a, b] = before.map((m) => (m >= DISPLACED_MIN_M ? m : 0));
    const whole = lengthOf(xy);
    const between = alongPart(xy, a, whole - b);
    if (between.length < 2) return [];
    out.push(...displacedPaint(xy, a, widthM));
    out.push(...displacedPaint([...xy].reverse(), b, widthM));
    out.push(...runwayPaint(between, widthM, ref, [0, 0], null));
    return out;
  }
  const total = lengthOf(xy);
  if (total < 100) return out;

  const names = designators(ref, bearingOf(xy));

  // The centreline, which starts and ends well inside the thresholds — and,
  // where there is a designator, past the far end of it. Both ends of the
  // runway are measured and the longer wins, because one line serves both.
  const clear = names
    ? Math.max(designatorRun(names[0]), designatorRun(names[1])) + CENTRELINE_GAP_M / 2
    : 0;
  const lineFrom = Math.max(THRESHOLD_FROM_M + THRESHOLD_LENGTH_M + 12, clear);
  out.push(...dashes(xy, {
    stripeM: CENTRELINE_STRIPE_M,
    gapM: CENTRELINE_GAP_M,
    widthM: CENTRELINE_WIDTH_M,
    fromM: lineFrom,
    toM: total - lineFrom,
  }));

  // The threshold bars. How many is the published code for the width, and
  // they are laid symmetrically about the centreline with a gap in the
  // middle, which is why the count is even and the centre is skipped.
  const bars = Math.max(4, Math.round(widthM / 3.75 / 2) * 2);
  const edge = widthM / 2 - PAINT_EDGE_M;
  // Where the outermost bar would pass the edge, the bars close up: the
  // count stays, the gaps between them shrink. On 45 m that is 3.43 m from
  // bar to bar instead of 3.6, on 15 m it is 2.8. Below 14.6 m the gaps
  // would close, so from there they stay at half a bar and the bars
  // themselves get thinner, rather than overlapping in one primitive.
  let pitch = Math.min(
    THRESHOLD_BAR_M + THRESHOLD_GAP_M,
    (edge - THRESHOLD_BAR_M / 2) / (bars / 2),
  );
  let barWidth = THRESHOLD_BAR_M;
  if (pitch - barWidth < THRESHOLD_BAR_M / 2) {
    pitch = (edge + THRESHOLD_BAR_M / 4) / (bars / 2 + 0.5);
    barWidth = pitch - THRESHOLD_BAR_M / 2;
  }
  // The aiming point moves in until its outer edge is on the paint edge,
  // and narrows only once its inner edge would come closer to the
  // centreline than a touchdown-zone bar may. 30 m and up are unchanged.
  const aimWidth = Math.min(AIMING_WIDTH_M, edge - TDZ_INNER_MIN_M);
  const aimOffset = Math.min(AIMING_OFFSET_M, edge - aimWidth / 2);
  const reversed = [...xy].reverse();
  const pairs = tdzPairs(total);
  // The bars stand outside the aiming point's inner edge, as far from the
  // centreline as the runway allows.
  const tdzInner = Math.max(
    TDZ_INNER_MIN_M,
    Math.min(aimOffset - aimWidth / 2, widthM / 2 - 3 * (TDZ_BAR_M + TDZ_BAR_GAP_M)),
  );
  for (const [end, line] of [xy, reversed].entries()) {
    const at = alongLine(line, THRESHOLD_FROM_M + THRESHOLD_LENGTH_M / 2);
    if (!at) continue;
    for (let i = 0; i < bars; i += 1) {
      // Half the bars either side, the innermost one standing clear of the
      // centreline by a bar's width.
      const rank = i < bars / 2 ? i - bars / 2 : i - bars / 2 + 1;
      if (barWidth > 0.3) out.push(patch(at, THRESHOLD_LENGTH_M, barWidth, rank * pitch));
    }
    const aiming = total >= AIMING_MIN_RUNWAY_M && aimWidth > 0;
    if (aiming) {
      const aim = alongLine(line, AIMING_FROM_M + AIMING_LENGTH_M / 2);
      if (aim) {
        out.push(patch(aim, AIMING_LENGTH_M, aimWidth, aimOffset));
        out.push(patch(aim, AIMING_LENGTH_M, aimWidth, -aimOffset));
      }
    }

    // Touchdown zone. Only in the first half of the runway, since the other
    // half is the other end's, and the aiming point counts as one pair.
    const groups = total < TDZ_MIN_RUNWAY_M ? []
      : TDZ_GROUPS.slice(0, Math.max(0, pairs - (aiming ? 1 : 0)))
        .filter((g) => g.at + TDZ_BAR_LENGTH_M < total / 2);
    for (const g of groups) {
      const at = alongLine(line, g.at + TDZ_BAR_LENGTH_M / 2);
      if (!at) continue;
      for (let k = 0; k < g.bars; k += 1) {
        const off = tdzInner + TDZ_BAR_M / 2 + k * (TDZ_BAR_M + TDZ_BAR_GAP_M);
        // A bar that would hang over the edge is not drawn. On a 45 m runway
        // nothing is cut; on an 18 m one the outermost of the three is, which
        // is the honest answer to a group that does not fit.
        if (off + TDZ_BAR_M / 2 > edge) break;
        out.push(patch(at, TDZ_BAR_LENGTH_M, TDZ_BAR_M, off));
        out.push(patch(at, TDZ_BAR_LENGTH_M, TDZ_BAR_M, -off));
      }
    }

    // The designator: letter, then number further up the runway.
    if (names && total >= 400) {
      const name = names[end];
      const number = name.replace(/[LCR]$/, '').padStart(2, '0');
      const letter = (name.match(/[LCR]$/) ?? [''])[0];
      let from = THRESHOLD_FROM_M + THRESHOLD_LENGTH_M + DESIGNATOR_GAP_M;
      if (letter) {
        const at = alongLine(line, from);
        if (at) out.push(...paintText(letter, at));
        from += GLYPH_HEIGHT_M + GLYPH_LINE_GAP_M;
      }
      const at = alongLine(line, from);
      if (at) out.push(...paintText(number, at));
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

// ---- a runway that is not paved --------------------------------------------

// Grass, gravel, earth: more than half the fields in the index have a runway
// of it (15,575 of 29,460), and nobody paints on it. OpenStreetMap gives such
// a strip the same `aeroway=runway` as Heathrow's, so until 2026-12-27 it was
// drawn as one: a flat dark-green slab with piano keys, a centreline, touchdown
// bars and two-figure numbers, lying beside the asphalt at every club field
// that has both. What is there in life is the grass itself, which the
// photograph already shows, and a row of white markers down each side.
//
// The words OpenStreetMap uses for it, by the base word (`grass:mown` is
// grass). `unpaved` is also what osmpaving.js calls a `soft` runway of the
// index, which does not say which of these it is.
export const UNPAVED = new Set([
  'grass', 'turf', 'gravel', 'fine_gravel', 'compacted', 'pebblestone', 'dirt', 'earth', 'ground',
  'soil', 'mud', 'sand', 'clay', 'unpaved', 'grass_paver', 'snow', 'ice',
]);

/** Whether a surface is grass, gravel or earth: drawn by its markers, not as a slab. */
export const unpaved = (surface) => UNPAVED.has(surfaceBase(surface?.surface));

// The markers. ICAO Annex 14, 5.5.3 (edge markers for unpaved runways): flat
// and rectangular, at least 1 m by 3 m, the long side along the runway. The
// Annex leaves the spacing open; the British CAP 168 says no more than 90 m,
// and fields that set them out by hand use less. Sixty, so that from the seat
// there are always three or four in front of the nose on either side.
//
// Drawn at twice that minimum, 2 m by 6 m, and that is this file's second
// deliberate lie after the taxi line. At the minimum they were photographed
// from the seat of a PC-24 on a 60 m strip (LFAP) as specks of eight pixels
// by four: lying flat, seen from two metres up, a marker thirty metres away
// is foreshortened to nearly nothing, which is why fields that can afford it
// use cones and boards that stand up. These cannot stand up — everything
// here is draped on the ground — so they are larger instead.
export const STRIP_MARKER_LENGTH_M = 6;
export const STRIP_MARKER_WIDTH_M = 2;
export const STRIP_MARKER_SPACING_M = 60;
// A strip nobody gave a width: what a grass runway is mown to, not the 45 m
// of an unknown paved one.
export const STRIP_WIDTH_M = 25;

/** How wide an unpaved runway is, when the data does not say. */
export const stripWidthOf = (surface) => (surface.width > 0 ? surface.width : STRIP_WIDTH_M);

/**
 * The markers of an unpaved runway: a row down each side, just outside the
 * edge, and an L round each of the four corners.
 *
 * @param {Array<[number, number]>} xy  the centreline, in metres
 * @param {number} widthM
 * @returns {Array<Array<[number, number]>>} rings of white
 */
export function stripMarkers(xy, widthM) {
  const out = [];
  const total = lengthOf(xy);
  if (total < 100 || !(widthM > 0)) return out;
  const L = STRIP_MARKER_LENGTH_M;
  const W = STRIP_MARKER_WIDTH_M;
  // The inner edge of every marker is the edge of the strip.
  const off = widthM / 2 + W / 2;
  const gaps = Math.max(2, Math.ceil(total / STRIP_MARKER_SPACING_M));
  for (let i = 1; i < gaps; i += 1) {
    const at = alongLine(xy, (total * i) / gaps);
    if (!at) continue;
    out.push(patch(at, L, W, off), patch(at, L, W, -off));
  }
  for (const [distance, inward] of [[0, 1], [total, -1]]) {
    const end = alongLine(xy, distance);
    if (!end) continue;
    const shifted = (by) => ({ ...end, x: end.x + end.dx * inward * by, y: end.y + end.dy * inward * by });
    for (const side of [1, -1]) {
      // One arm along the side from the corner, one across the end from it.
      out.push(patch(shifted(L / 2), L, W, side * off));
      out.push(patch(shifted(-W / 2), W, L, side * (widthM / 2 + W - L / 2)));
    }
  }
  return out;
}

// ---- the strip itself --------------------------------------------------------

// The markers say where a strip is to somebody standing on it. From the air
// they are specks, and the strip is what a pilot looks for: the band where
// the grass is mown short or the earth is worn bare, paler than what lies
// either side of it. On a photograph of ten metres to the pixel a strip
// eighteen metres wide is two pixels and more often than not nothing at
// all: read across 48 unpaved strips on six continents, the photograph
// shows 20 of them (scripts/strip-survey.py; docs/flight-view.md, "The
// strip itself").
//
// So the band is drawn, but not as a slab: a wash over the photograph, thin
// enough that the ground still shows through it and keeps its own colour.
// Red earth stays red and becomes lighter; a meadow stays green and becomes
// the yellower green of mown grass. The middle, where the wheels run, is
// worn harder than the sides, and the edge is not a ruled line.
//
// Colour and strength by what the strip is made of. `strength` is the alpha
// of the middle; the sides are STRIP_SIDE of it and the fringe STRIP_FRINGE.
export const STRIP_WASHES = {
  grass: { colour: '#b4bc7c', strength: 0.34 },
  earth: { colour: '#b49270', strength: 0.52 },
  gravel: { colour: '#aaa294', strength: 0.52 },
  sand: { colour: '#d6c4a0', strength: 0.52 },
  // The index's `soft`, which does not say which of these it is: between
  // grass and earth, and thin enough to be wrong about either.
  unknown: { colour: '#bab08a', strength: 0.4 },
};
const WASH_OF = {
  grass: 'grass', turf: 'grass', grass_paver: 'grass',
  dirt: 'earth', earth: 'earth', ground: 'earth', soil: 'earth', mud: 'earth', clay: 'earth',
  gravel: 'gravel', fine_gravel: 'gravel', compacted: 'gravel', pebblestone: 'gravel',
  sand: 'sand',
  unpaved: 'unknown',
};
/** The share of the width that is the worn middle. */
export const STRIP_MIDDLE = 0.4;
export const STRIP_SIDE = 0.62;
export const STRIP_FRINGE = 0.25;
/** How far the fringe reaches beyond the edge, in metres. */
export const STRIP_FRINGE_M = 3;

/**
 * The wash of an unpaved runway, or null where none is drawn: a paved
 * surface, and snow and ice, which are the colour of what lies around them.
 *
 * @returns {{key: string, colour: string, strength: number}|null}
 */
export function stripWash(surface) {
  const key = WASH_OF[surfaceBase(surface?.surface)];
  return key ? { key, ...STRIP_WASHES[key] } : null;
}

/**
 * The band of an unpaved runway, as five rings side by side that do not
 * overlap: fringe, side, middle, side, fringe. Side by side rather than one
 * over the other, because two washes over each other are a darker wash and
 * the join would move with the order they are drawn in.
 *
 * @param {Array<[number, number]>} xy  the centreline, in metres
 * @param {number} widthM
 * @returns {Array<{part: 'middle'|'side'|'fringe', ring: Array<[number, number]>}>}
 */
export function stripBands(xy, widthM) {
  const points = xy.filter((p, i) => i === 0
    || Math.hypot(p[0] - xy[i - 1][0], p[1] - xy[i - 1][1]) > 0.01);
  if (points.length < 2 || lengthOf(points) < 100 || !(widthM > 0)) return [];
  // The normal at each point, ninety degrees to port: ribbon()'s own rule.
  const normals = points.map((_, i) => {
    const before = points[Math.max(0, i - 1)];
    const after = points[Math.min(points.length - 1, i + 1)];
    const len = Math.hypot(after[0] - before[0], after[1] - before[1]) || 1;
    return [-(after[1] - before[1]) / len, (after[0] - before[0]) / len];
  });
  const half = widthM / 2;
  const inner = half * STRIP_MIDDLE;
  // Each edge is worked out once and used by the ring on either side of it,
  // so neighbours share their points exactly.
  const edges = [half + STRIP_FRINGE_M, half, inner, -inner, -half, -half - STRIP_FRINGE_M]
    .map((off) => points.map((p, i) => [p[0] + normals[i][0] * off, p[1] + normals[i][1] * off]));
  const parts = ['fringe', 'side', 'middle', 'side', 'fringe'];
  return parts.map((part, i) => ({ part, ring: edges[i].concat([...edges[i + 1]].reverse()) }));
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

// ---- where a runway's thresholds are --------------------------------------

/**
 * The axis of a runway: the two points furthest apart in all of one
 * runway's centreline pieces, in metres. n is a few dozen, so the pair is
 * found by looking at all of them.
 *
 * @returns {{centre: [number, number], unit: [number, number], lengthM: number, headingDeg: number}}
 */
export function axisOf(points) {
  let best = 0;
  let from = points[0];
  let to = points[0];
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      const dx = points[j][0] - points[i][0];
      const dy = points[j][1] - points[i][1];
      const d = dx * dx + dy * dy;
      if (d > best) { best = d; from = points[i]; to = points[j]; }
    }
  }
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const lengthM = Math.hypot(dx, dy);
  return {
    headingDeg: (Math.atan2(dx, dy) * 180) / Math.PI,
    lengthM,
    centre: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2],
    unit: lengthM > 0 ? [dx / lengthM, dy / lengthM] : [0, 1],
  };
}

// How far off a runway's axis a piece without a ref may lie and still be
// part of that runway, and how big a gap along it still joins two pieces.
// Parallel runways are at least 120 m apart; a crossing taxiway leaves the
// axis within a few metres of where it meets it.
const SAME_RUNWAY_M = 20;
const PIECE_GAP_M = 30;

/** '09' and '9' are the same end. */
export const endName = (name) => String(name ?? '').trim().toUpperCase().replace(/^0+(?=\d)/, '');

/**
 * The pieces without a ref that continue a runway, and where its pavement
 * really ends.
 *
 * OpenStreetMap often maps the displaced part of a runway as a way of its
 * own, without the ref: Delhi's 11R/29L is 2,328 m of ref and 4,426 m of
 * pavement, Le Bourget's 07/25 is 1,799 and 2,997. Measured over the baked
 * fields, the ref'd pieces plus the ones lying on their axis come to the
 * published length within ten metres almost everywhere; the ref'd pieces
 * alone are short by up to two kilometres.
 *
 * @param {object} axis  from axisOf, over the ref'd pieces only
 * @param {Array<Array<[number, number]>>} loose  runway centrelines with no ref, in metres
 * @returns {{lo: number, hi: number, joined: number[]}}  along the axis from its centre
 */
export function runwayEnds(axis, loose) {
  let lo = -axis.lengthM / 2;
  let hi = axis.lengthM / 2;
  const joined = [];
  const [ux, uy] = axis.unit;
  const [cx, cy] = axis.centre;
  const spans = loose.map((xy) => {
    let min = Infinity;
    let max = -Infinity;
    for (const [x, y] of xy) {
      if (Math.abs(-(x - cx) * uy + (y - cy) * ux) > SAME_RUNWAY_M) return null;
      const along = (x - cx) * ux + (y - cy) * uy;
      min = Math.min(min, along);
      max = Math.max(max, along);
    }
    return xy.length ? [min, max] : null;
  });
  // Chained: the piece beyond a piece is joined once the first one is.
  for (let changed = true; changed;) {
    changed = false;
    spans.forEach((span, i) => {
      if (!span || joined.includes(i)) return;
      if (span[0] > hi + PIECE_GAP_M || span[1] < lo - PIECE_GAP_M) return;
      joined.push(i);
      lo = Math.min(lo, span[0]);
      hi = Math.max(hi, span[1]);
      changed = true;
    });
  }
  return { lo, hi, joined };
}

/**
 * Where a runway's two thresholds are, along its axis from the centre: the
 * one at the start of the axis first.
 *
 * That is where landing starts, so it is where the rubber is measured from.
 * Without the displacements this is the two ends of the ref'd pieces, which
 * is what it always was. With them — `displaced` is metres per runway end,
 * from the index — it is the end of the pavement plus the displacement.
 * Neither alone is right: at Schiphol 18R the ref'd way carries its 270 m
 * of displacement, at Delhi 11R the 645 m are a way of their own.
 *
 * @param {object} axis  from axisOf
 * @param {{lo: number, hi: number}} ends  from runwayEnds
 * @param {string|null} ref
 * @param {Object<string, number>|null} displaced  keyed by endName
 * @returns {[number, number]}
 */
export function thresholdsOf(axis, ends, ref, displaced) {
  const plain = [-axis.lengthM / 2, axis.lengthM / 2];
  const names = designators(ref, axis.headingDeg);
  if (!displaced || !names) return plain;
  const at = (name) => {
    const m = Number(displaced[endName(name)]);
    return Number.isFinite(m) && m >= 0 ? m : null;
  };
  const first = at(names[0]);
  const second = at(names[1]);
  const lo = first === null ? plain[0] : ends.lo + first;
  const hi = second === null ? plain[1] : ends.hi - second;
  // A displacement that leaves less than half the pavement between the two
  // thresholds is a row of the index that does not describe this runway.
  return hi - lo >= (ends.hi - ends.lo) / 2 ? [lo, hi] : plain;
}

/**
 * Every runway at a field, from all its pieces at once.
 *
 * The axis is the ref'd pieces': OpenStreetMap splits a runway wherever a
 * taxiway meets it, and each piece on its own would lay its rubber at its
 * own ends. The thresholds are where the rubber is counted from, and
 * OpenStreetMap does not say where they are. Where the payload carries the
 * index's displacements they are the end of the pavement plus that, and the
 * end of the pavement includes the pieces without a ref that continue the
 * runway — which is how Delhi and Le Bourget map their displaced parts.
 * Without, they are the ends of the ref'd pieces, as before.
 *
 * A continuing piece of the same surface and width also belongs to the
 * runway (`runwayOf`), so that it is drawn with the runway's joints, rubber
 * and edge instead of as a plain slab: at Delhi 29L that is 1,191 m of
 * asphalt, and most of 29L's touchdown zone lies on it.
 *
 * @param {Array<object>} surfaces  the payload's
 * @param {Function} to  [lat, lon] to metres, frameAt's
 * @param {Object<string, number>|null} displaced  metres per runway end
 * @returns {{runways: Map<string, {axis: object, ends: object, thresholds: [number, number]}>,
 *   runwayOf: Map<object, string>}}
 */
export function runwaysOf(surfaces, to, displaced = null) {
  // Only what is drawn: a piece whose ribbon degenerates must not be allowed
  // to decide where the runway's middle is. Found by review, when this was
  // still worked out from the drawn instances.
  const lines = surfaces.filter((s) => s.kind === 'runway' && !s.area
    && Array.isArray(s.points) && ribbon(s.points.map(to), widthOf(s)).length >= 3);
  const loose = lines.filter((s) => !s.ref);
  const looseXY = loose.map((s) => s.points.map(to));
  const runways = new Map();
  const runwayOf = new Map();
  for (const ref of new Set(lines.filter((s) => s.ref).map((s) => s.ref))) {
    const own = lines.filter((s) => s.ref === ref);
    const axis = axisOf(own.flatMap((s) => s.points.map(to)));
    const ends = runwayEnds(axis, looseXY);
    ends.pieces = ends.joined.map((i) => loose[i]);
    for (const i of ends.joined) {
      const piece = loose[i];
      // One primitive has one colour and one edge.
      if (!runwayOf.has(piece) && piece.surface === own[0].surface
        && widthOf(piece) === widthOf(own[0])) runwayOf.set(piece, ref);
    }
    runways.set(ref, { axis, ends, thresholds: thresholdsOf(axis, ends, ref, displaced) });
  }
  return { runways, runwayOf };
}

// ---- where you stop before the runway ---------------------------------------

// The runway-holding position marking (ICAO Annex 14, 5.2.10, pattern A; the
// FAA's AC 150/5340-1 is the same picture): four yellow lines across the
// taxiway, two solid on the side you wait on and two dashed on the runway
// side. It is the one marking every taxiway that meets a runway has, the
// one a pilot is told to stop at, and from the seat on the way to the runway
// it is the band you watch slide under the nose. Until 2026-12-31 not one
// was drawn anywhere: the yellow centreline ran straight onto the runway.
//
// OpenStreetMap maps the spot as a node (`aeroway=holding_position`) at some
// fields and not at most, and the paving payload does not carry it, so the
// place is worked out from what every field has: the taxiway's line and the
// runway's axis. The bars go where the taxiway's centreline comes within a
// set distance of the runway's centreline. Annex 14, table 3-2: 90 m for an
// instrument runway of code 3 or 4, 75 m for a visual one, 60 and 40 m for
// the small codes; the FAA's 250 ft (76 m) and 200 ft (61 m) lie between.
// The data says nothing about the code but the width does, near enough.
//
// Each line is 0.15 m wide with 0.15 m between in life, and drawn at twice
// that, for the reason the taxi line is (TAXI_LINE_M): flat on the ground and
// seen from three metres up, a 15 cm line is gone a few metres ahead.
export const HOLD_LINE_M = 0.3;
export const HOLD_GAP_M = 0.3;
export const HOLD_DASH_M = 1;
// How far from the edge of the taxiway the lines stop.
export const HOLD_EDGE_M = 0.5;
// Below this angle to the runway a taxiway is running alongside it, not
// coming on to it: the bars are only laid where it turns in.
export const HOLD_MIN_ANGLE_DEG = 20;
// Many small fields have their parallel taxiway nearer the runway than the
// table's distance (Scottsdale 76 m, San Carlos 42 m). The table's line would
// then lie on that taxiway or on the apron side of it, and the entries from
// it would have none. There the lines go this far inside its edge instead.
// Only a taxiway that runs alongside for a while counts, not a bend.
export const HOLD_CLEAR_M = 3;
const PARALLEL_SINE = 0.15;
const PARALLEL_MIN_M = 60;
// Past the end of the parallel stretch, where it curves on to the runway.
const PARALLEL_REACH_M = 60;
// Two crossings on one runway whose lines would overlap are one entry: a
// taxiway mapped twice, or the fillets of a junction mapped as taxiways of
// their own (Delhi 27 had four sets of lines within 72 m, at two angles).
// The first is kept.

/** How far from a runway's centreline its holding position is, by the runway's width. */
export function holdDistanceOf(runwayWidthM) {
  const w = runwayWidthM > 0 ? runwayWidthM : 45;
  const by = w >= 40 ? 90 : w >= 30 ? 75 : w >= 23 ? 60 : 40;
  // Never on the runway's own pavement, whatever it was mapped as.
  return Math.max(by, w / 2 + 15);
}

/**
 * The four lines of one holding position, across a taxiway.
 *
 * @param {{x: number, y: number, dx: number, dy: number}} at  on the taxiway's
 *   centreline, `dx, dy` pointing towards the runway
 * @param {number} taxiwayWidthM
 * @returns {Array<Array<[number, number]>>} rings of yellow
 */
export function holdBars(at, taxiwayWidthM) {
  const span = Math.max(2, taxiwayWidthM - 2 * HOLD_EDGE_M);
  const out = [];
  // From the waiting side to the runway side: solid, solid, dashed, dashed.
  // `at` is the middle of the pattern.
  const step = HOLD_LINE_M + HOLD_GAP_M;
  const first = -1.5 * step;
  const nx = -at.dy;
  const ny = at.dx;
  for (let k = 0; k < 4; k += 1) {
    const s = first + k * step;
    const line = { x: at.x + at.dx * s, y: at.y + at.dy * s, dx: nx, dy: ny };
    if (k < 2) {
      out.push(patch(line, span, HOLD_LINE_M));
      continue;
    }
    // A dash on the centreline, and as many either side as fit.
    const pitch = 2 * HOLD_DASH_M;
    const each = Math.floor((span / 2 - HOLD_DASH_M / 2) / pitch);
    for (let j = -each; j <= each; j += 1) {
      out.push(patch({ ...line, x: line.x + nx * j * pitch, y: line.y + ny * j * pitch }, HOLD_DASH_M, HOLD_LINE_M));
    }
  }
  return out;
}

/**
 * The stretches of taxiway alongside a runway that lie nearer than its
 * holding distance, and the distance that keeps the lines clear of each.
 */
function parallelsOf(band, lines) {
  const out = [];
  for (const { surface, off } of lines) {
    let run = null;
    const close = () => {
      if (run && run.hi - run.lo >= PARALLEL_MIN_M) {
        // Whole metres, so that one taxiway in twenty ways is one distance.
        const hold = Math.floor(run.near - widthOf(surface) / 2 - HOLD_CLEAR_M);
        if (hold < band.hold && hold >= band.half + 12) out.push({ side: run.side, lo: run.lo, hi: run.hi, hold });
      }
      run = null;
    };
    for (let i = 1; i < off.length; i += 1) {
      const [a0, c0] = off[i - 1];
      const [a1, c1] = off[i];
      const side = c0 + c1 >= 0 ? 1 : -1;
      if (Math.abs(c1 - c0) > PARALLEL_SINE * Math.hypot(a1 - a0, c1 - c0)) { close(); continue; }
      if (run && run.side !== side) close();
      run ??= { side, lo: Infinity, hi: -Infinity, near: Infinity };
      run.lo = Math.min(run.lo, a0, a1);
      run.hi = Math.max(run.hi, a0, a1);
      run.near = Math.min(run.near, Math.abs(c0), Math.abs(c1));
    }
    close();
  }
  return out;
}

/**
 * Where each taxiway comes on to a runway, and the holding position there.
 *
 * A taxiway's centreline crosses the line `holdDistanceOf` from the runway's
 * axis, between its ends, at a real angle, and carries on towards the
 * runway: it reaches the runway's edge, or it ends inside the band (where a
 * way of its own takes it on). A taxiway that crosses the line and turns
 * away again is a parallel one wandering, and gets nothing. A taxiway across
 * the runway gets a holding position on each side, as in life. None is laid
 * on another runway's pavement. Beside a parallel taxiway that lies nearer
 * than the line would, the line moves in to the runway side of it.
 *
 * @param {Map} runways  from runwaysOf
 * @param {Array<object>} surfaces  the aerodrome's; only paved taxiway
 *   centrelines are read, and paved runway lines for the widths
 * @param {Function} to  [lat, lon] to metres
 * @returns {Array<{ref: string, x: number, y: number, dx: number, dy: number,
 *   width: number, distanceM: number}>}  the middle of each pattern, `dx, dy`
 *   towards the runway
 */
export function holdingPositions(runways, surfaces, to) {
  const runwayLines = surfaces.filter((s) => s.kind === 'runway' && !s.area && !unpaved(s));
  const bands = [];
  for (const [ref, { axis, ends }] of runways) {
    const own = runwayLines.filter((s) => s.ref === ref || (ends.pieces ?? []).includes(s));
    const width = own.length ? Math.max(...own.map(widthOf)) : 45;
    bands.push({ ref, axis, ends, half: width / 2, hold: holdDistanceOf(width) });
  }
  // Across the axis and along it, from the runway's middle.
  const local = (band, [x, y]) => {
    const [ux, uy] = band.axis.unit;
    const rx = x - band.axis.centre[0];
    const ry = y - band.axis.centre[1];
    return [rx * ux + ry * uy, -rx * uy + ry * ux];
  };
  const onRunway = (p) => bands.some((band) => {
    const [along, across] = local(band, p);
    return along >= band.ends.lo && along <= band.ends.hi && Math.abs(across) <= band.half + 3;
  });
  const out = [];
  // Into metres once, not once per runway.
  const taxiways = surfaces.filter((s) => s.kind === 'taxiway' && !s.area && !unpaved(s)
    && Array.isArray(s.points) && s.points.length >= 2)
    .map((surface) => ({ surface, xy: surface.points.map(to) }));
  for (const band of bands) {
    const found = [];
    const lines = taxiways.map(({ surface, xy }) => ({ surface, xy, off: xy.map((p) => local(band, p)) }));
    const beside = parallelsOf(band, lines);
    // The distance that holds at a place, and every distance there is.
    const holdAt = (side, along) => beside.reduce((least, p) => (p.side === side && p.hold < least
      && along >= p.lo - PARALLEL_REACH_M && along <= p.hi + PARALLEL_REACH_M ? p.hold : least), band.hold);
    const tries = [1, -1].flatMap((side) => [...new Set([band.hold,
      ...beside.filter((p) => p.side === side).map((p) => p.hold)])].map((hold) => [side, hold]));
    for (const { surface, xy, off } of lines) {
      // Most of a field's taxiways never come near this runway.
      if (off.every(([, across]) => across > band.hold) || off.every(([, across]) => across < -band.hold)
        || off.every(([along]) => along < band.ends.lo) || off.every(([along]) => along > band.ends.hi)) continue;
      // Each side of the runway on its own (`side` is +1 or -1), so that one
      // long leg straight across the runway is found on both.
      const reaches = (side, hold, from, dir) => {
        for (let i = from; i >= 0 && i < off.length; i += dir) {
          const across = side * off[i][1];
          if (across > hold) return false;
          if (across <= band.half + 10) return true;
        }
        return true; // it ends inside the band
      };
      for (let i = 1; i < xy.length; i += 1) {
        for (const [side, hold] of tries) {
          const a = side * off[i - 1][1] - hold;
          const b = side * off[i][1] - hold;
          // Outside to inside, one way or the other; a point exactly on the
          // line counts as inside, so a crossing at a node is found once.
          let outer;
          let inner;
          if (a > 0 && b <= 0) { outer = i - 1; inner = i; } else if (b > 0 && a <= 0) { outer = i; inner = i - 1; } else continue;
          const da = side * off[outer][1] - hold;
          const db = side * off[inner][1] - hold;
          const t = da / (da - db);
          const along = off[outer][0] + (off[inner][0] - off[outer][0]) * t;
          if (along < band.ends.lo || along > band.ends.hi || holdAt(side, along) !== hold) continue;
          const ex = xy[inner][0] - xy[outer][0];
          const ey = xy[inner][1] - xy[outer][1];
          const leg = Math.hypot(ex, ey);
          if (leg <= 0) continue;
          const [ux, uy] = band.axis.unit;
          const sine = Math.abs(ex * uy - ey * ux) / leg;
          if (sine < Math.sin((HOLD_MIN_ANGLE_DEG * Math.PI) / 180)) continue;
          if (!reaches(side, hold, inner, inner > outer ? 1 : -1)) continue;
          const x = xy[outer][0] + ex * t;
          const y = xy[outer][1] + ey * t;
          if (onRunway([x, y])) continue;
          const width = widthOf(surface);
          if (found.some((f) => Math.hypot(f.x - x, f.y - y) < (f.width + width) / 2)) continue;
          found.push({ ref: band.ref, x, y, dx: ex / leg, dy: ey / leg, width, distanceM: hold });
        }
      }
    }
    out.push(...found);
  }
  return out;
}
