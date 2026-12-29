// Sports pitches on the ground, anywhere on earth.
//
// Measured 2026-12-29 at 48 paved airfields drawn at random, eight in each of
// six regions: 30 have sports pitches within about 6 km, 823 of them, and on
// the Sentinel ground a football field is ten pixels by six of the same green
// as the meadow next to it. From an aeroplane a town's pitches are among the
// first things that say "people live here": a sharp green rectangle with
// white lines, a row of courts beside a school.
//
// The tile the streets are painted from (groundpaint.js) carries them, in its
// `landuse` layer, as an outline and the word `pitch`. Nothing else: not the
// sport, not the surface. So what is painted is what the outline itself
// says, and no more:
//
// - a rectangle the size of a football, rugby or hockey field is grass with
//   mowing stripes, its outline and a halfway line; wide enough for football,
//   it gets the centre circle and the two penalty areas too;
// - a small rectangle is a court (tennis, basketball, five-a-side): a made
//   surface, its outline and the line across the middle;
// - anything else (a baseball diamond, a cricket oval, a pitch cut by the
//   edge of the tile) is a faint patch of grass with no lines on it.
//
// The fills are see-through, so a dirt pitch in a dry country stays the
// colour the satellite saw, only greener and with an edge.
//
// No Cesium and no DOM: groundpaint.js paints these in the page, and
// scripts/test-pitches.mjs reads them in node.
import { decodeTile } from './vectortile.js';

/** Smaller than this is a table-tennis table or a mapping slip. */
const MIN_AREA_M2 = 120;
/** A court is a rectangle up to this size; above it, a small field. */
const COURT_MAX_M2 = 1400;
/** The long and the short side of a full-size field, in metres. */
const FIELD_LONG = [85, 125];
const FIELD_SHORT = [42, 95];
/** Narrower than this it is hockey or American football: no circle, no boxes. */
const FOOTBALL_MIN_WIDE = 58;
const CIRCLE_M = 9.15;
const BOX_DEEP_M = 16.5;
const BOX_WIDE_M = 40.3;
/** One pass of the mower. */
export const STRIPE_M = 5.5;
/** Painted wider than the 12 cm of lime, as a photograph shows it. */
export const LINE_M = 1.1;

export const PITCH_PAINT = {
  field: { colour: [74, 124, 58], alpha: 0.5 },
  small: { colour: [74, 124, 58], alpha: 0.5 },
  court: { colour: [66, 112, 94], alpha: 0.72 },
  plain: { colour: [78, 122, 62], alpha: 0.32 },
  stripe: { colour: [34, 74, 30], alpha: 0.2 },
  line: { colour: [234, 238, 228] },
};

/**
 * The pitch outlines of one vector tile, as fractions of the tile, in the
 * shape groundpaint.js keeps its lines in.
 *
 * @returns {{points: Float32Array, box: number[]}[]}
 */
export function pitchRings(bytes) {
  const out = [];
  for (const { props, extent, polygons } of decodeTile(bytes, ['landuse'])) {
    if (props.class !== 'pitch') continue;
    for (const [outer] of polygons) {
      const points = new Float32Array(outer.length * 2);
      let minU = Infinity; let minV = Infinity; let maxU = -Infinity; let maxV = -Infinity;
      outer.forEach(([x, y], i) => {
        const u = x / extent;
        const v = y / extent;
        points[i * 2] = u;
        points[i * 2 + 1] = v;
        if (u < minU) minU = u; if (u > maxU) maxU = u;
        if (v < minV) minV = v; if (v > maxV) maxV = v;
      });
      out.push({ points, box: [minU, minV, maxU, maxV] });
    }
  }
  return out;
}

/** The corners of a ring in metres: no closing point, no point on a straight side. */
function cornersOf(points, unit) {
  const all = [];
  for (let i = 0; i < points.length; i += 2) {
    const p = [points[i] * unit, points[i + 1] * unit];
    const last = all[all.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.5) all.push(p);
  }
  if (all.length > 1 && Math.hypot(all[0][0] - all[all.length - 1][0], all[0][1] - all[all.length - 1][1]) <= 0.5) all.pop();
  // A point where the outline turns less than eight degrees is not a corner.
  return all.filter((p, i) => {
    const a = all[(i + all.length - 1) % all.length];
    const b = all[(i + 1) % all.length];
    const [ux, uy, vx, vy] = [p[0] - a[0], p[1] - a[1], b[0] - p[0], b[1] - p[1]];
    return Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)) > 0.14;
  });
}

function areaOf(corners) {
  let twice = 0;
  corners.forEach(([x, y], i) => {
    const [nx, ny] = corners[(i + 1) % corners.length];
    twice += x * ny - nx * y;
  });
  return Math.abs(twice) / 2;
}

/** The frame of four corners that make a rectangle, or null. */
function rectangleOf(c) {
  if (c.length !== 4) return null;
  const side = (i) => [c[(i + 1) % 4][0] - c[i][0], c[(i + 1) % 4][1] - c[i][1]];
  const sides = [0, 1, 2, 3].map(side);
  const lengths = sides.map(([x, y]) => Math.hypot(x, y));
  for (let i = 0; i < 4; i += 1) {
    const [ax, ay] = sides[i];
    const [bx, by] = sides[(i + 1) % 4];
    // Square corners to within twelve degrees, opposite sides within an eighth.
    if (Math.abs(ax * bx + ay * by) > 0.21 * lengths[i] * lengths[(i + 1) % 4]) return null;
    if (Math.abs(lengths[i] - lengths[(i + 2) % 4]) > 0.125 * Math.max(lengths[i], lengths[(i + 2) % 4])) return null;
  }
  const first = (lengths[0] + lengths[2]) / 2;
  const second = (lengths[1] + lengths[3]) / 2;
  const k = first >= second ? 0 : 1;
  // Along the field: the mean of its two long sides, one of them turned round.
  const [lx, ly] = [sides[k][0] - sides[k + 2][0], sides[k][1] - sides[k + 2][1]];
  const size = Math.hypot(lx, ly);
  const along = [lx / size, ly / size];
  return {
    centre: [(c[0][0] + c[1][0] + c[2][0] + c[3][0]) / 4, (c[0][1] + c[1][1] + c[2][1] + c[3][1]) / 4],
    along,
    across: [-along[1], along[0]],
    long: Math.max(first, second),
    wide: Math.min(first, second),
  };
}

const within = (value, [low, high]) => value >= low && value <= high;

/**
 * What one outline is painted as.
 *
 * @param {Float32Array} points the ring, flat [u, v, ...], as fractions of the tile
 * @param {number} unit metres in one whole tile
 * @returns {null|{kind: 'field'|'small'|'court'|'plain', long: number, wide: number,
 *   stripes: Float32Array[], lines: Float32Array[]}} stripes are closed
 *   shapes to fill and lines are strokes, both in the units of `points`;
 *   null for something too small to be a pitch
 */
export function pitchOf(points, unit) {
  const corners = cornersOf(points, unit);
  if (corners.length < 3) return null;
  const area = areaOf(corners);
  if (area < MIN_AREA_M2) return null;
  let cut = false;
  for (let i = 0; i < points.length; i += 1) if (points[i] < 0 || points[i] > 1) cut = true;
  const frame = cut ? null : rectangleOf(corners);
  if (!frame) return { kind: 'plain', long: 0, wide: 0, stripes: [], lines: [] };

  const { centre, along, across, long, wide } = frame;
  /** A place on the pitch, `s` metres along and `t` across from its middle. */
  const at = (s, t) => [(centre[0] + along[0] * s + across[0] * t) / unit, (centre[1] + along[1] * s + across[1] * t) / unit];
  const path = (...places) => new Float32Array(places.flatMap(([s, t]) => at(s, t)));
  const [l, w] = [long / 2, wide / 2];
  const lines = [path([-l, -w], [l, -w], [l, w], [-l, w], [-l, -w]), path([0, -w], [0, w])];
  const stripes = [];
  let kind = 'court';
  if (within(long, FIELD_LONG) && within(wide, FIELD_SHORT)) {
    kind = 'field';
    const bands = Math.max(2, Math.round(long / STRIPE_M / 2) * 2);
    for (let i = 0; i < bands; i += 2) {
      const [from, to] = [-l + (i * long) / bands, -l + ((i + 1) * long) / bands];
      stripes.push(path([from, -w], [to, -w], [to, w], [from, w]));
    }
    if (wide >= FOOTBALL_MIN_WIDE) {
      const circle = [];
      for (let i = 0; i <= 24; i += 1) circle.push([CIRCLE_M * Math.cos((i * Math.PI) / 12), CIRCLE_M * Math.sin((i * Math.PI) / 12)]);
      lines.push(path(...circle));
      const b = BOX_WIDE_M / 2;
      for (const end of [-1, 1]) lines.push(path([end * l, -b], [end * (l - BOX_DEEP_M), -b], [end * (l - BOX_DEEP_M), b], [end * l, b]));
    }
  } else if (area > COURT_MAX_M2) {
    kind = 'small';
    // Bigger than a field and it is several of them, or a showground.
    if (long > FIELD_LONG[1] || wide > FIELD_SHORT[1]) lines.pop();
  }
  return { kind, long, wide, stripes, lines };
}
