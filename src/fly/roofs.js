// The roof on a house.
//
// Every building outside the Netherlands was a footprint pulled straight up:
// a flat top on every house on earth. From the air that is the first thing
// that is wrong with a suburb, because in a photograph taken on final what
// you see of a house is its roof: two slopes, one in the sun and one not.
//
// The data says what a roof is like for about one building in thirty
// (`roof_shape`, from OpenStreetMap), and then that is what is built. For
// the rest it is worked out from the footprint: narrow and low enough to be
// a house, in a part of the world where houses have sloping roofs. A ridge
// along the longer side, the walls taken up to it at the ends; hipped where
// the footprint is a plain rectangle and the dice say so; and an L is two
// wings, the smaller one's ridge running on until it meets the other's
// slope. The ridge is at the height the building already had, so nothing
// stands taller than it did: the walls come down instead.
//
// No Cesium in here: the tile worker runs it, and scripts/test-roofs.mjs in
// node. roofmesh.js is the side that draws.

const RAD = Math.PI / 180;

// Where houses mostly have flat roofs: [south, west, north, east, share of
// the houses that slope], first match wins. Coarse on purpose, and written
// from general knowledge of how these places build, not from a survey: there
// is no open map of it, and the tags are too few to make one.
const SLOPING = 0.92;
const REGIONS = [
  [27.4, -18.4, 29.5, -13.3, 0.15], // Canary Islands
  [35.9, -7.5, 37.9, -1.6, 0.35], // Andalusia
  [36.7, 11.9, 38.4, 15.7, 0.6], // Sicily
  [35.7, 22.8, 38.3, 28.3, 0.2], // Athens and the Aegean
  [36.3, 49, 38.5, 54.1, 0.8], // the Caspian coast of Iran
  [11, 36, 15, 40.5, 0.7], // the Ethiopian highlands
  [33.2, 73.5, 35, 76, 0.9], // Kashmir
  [5.8, 79.6, 9.9, 82, 0.85], // Sri Lanka
  [8, 73.5, 16, 77, 0.7], // Goa and Kerala
  [12, -17.7, 36.7, 62, 0.07], // the Sahel, North Africa, Arabia, Iran
  [36.7, -2.5, 37.6, 11.3, 0.07], // the Maghreb coast
  [36.7, 44.5, 39.4, 48.6, 0.15], // north-west Iran
  [29, 62, 37.2, 71, 0.07], // Afghanistan
  [20, 62, 34.5, 88.2, 0.1], // Pakistan and northern India
  [8, 72, 20, 88.2, 0.3], // southern India
  [20.6, 88.2, 26.6, 92.7, 0.5], // Bangladesh
  [27.8, 78, 36, 100, 0.1], // Tibet
  [14.6, -118, 25.85, -86.7, 0.1], // Mexico, in steps along its border
  [25.85, -118, 29.2, -103.2, 0.1],
  [25.85, -103.2, 27.4, -99.4, 0.1],
  [29.2, -118, 31.3, -106.6, 0.1],
  [31.3, -117.2, 32.5, -114.8, 0.1],
  [19.8, -85, 23.3, -74, 0.4], // Cuba
  [17.6, -74.5, 20, -65.2, 0.3], // Hispaniola and Puerto Rico
  [-5, -81.5, 12.5, -60, 0.45], // Colombia, Venezuela, Ecuador
  [-28, -81.5, -5, -69, 0.12], // Peru and the Atacama
  [-23, -69, -14, -62, 0.3], // Bolivia
  [-40, -65.5, -27, -56.5, 0.4], // the pampas
  [24, 122.5, 28.6, 131, 0.15], // Okinawa
  [21.8, 119.9, 25.4, 122.1, 0.25], // Taiwan
  [21.8, 104, 31, 122.5, 0.35], // southern China
  [31, 105, 42, 122.6, 0.55], // northern China
  [33, 125, 38.6, 129.7, 0.5], // Korea
];

/** What share of the houses round a point has a sloping roof. */
export function slopingShare(lat, lon) {
  for (const [s, w, n, e, share] of REGIONS) if (lat >= s && lat <= n && lon >= w && lon <= e) return share;
  return SLOPING;
}

/**
 * How steep, as rise over run. Clay tiles round the Mediterranean lie at
 * some 22 degrees and roofs north of the Alps stand at 35 and more; the rest
 * of the world builds at about 25, whatever the latitude.
 */
export function steepness(lat, lon) {
  if (lat < 34 || lat > 72 || lon < -25 || lon > 40) return 0.47;
  return 0.4 + 0.33 * Math.min(1, Math.max(0, (lat - 43.5) / 5));
}

// A house: this wide across the ridge, this big, this tall. Wider than this
// is a hall or a block, whose roof is flat or as good as.
const MIN_WIDTH_M = 3.5;
const MAX_WIDTH_M = 17;
const MAX_AREA_M2 = 650;
const MAX_HEIGHT_M = 15;
// A church is a house in this, only larger: one ridge over all of it.
const CHURCHES = new Set(['church', 'chapel', 'cathedral']);
const CHURCH = { width: 26, area: 1600, height: 22 };
const MIN_EAVE_M = 2.2;
// How much of its own rectangle a footprint fills to go under one ridge.
const ONE_RIDGE = 0.8;
const WING = 0.78;
// And from here on the roof is that rectangle: eaves run straight over a
// recessed door or a bay, and it is a third of the triangles.
const SQUARE = 0.9;
const HIPPED = 0.4; // of the plain rectangles whose shape nobody tagged
const FLAT_TAGS = new Set(['flat', 'skillion', 'dome', 'onion', 'round', 'sawtooth']);
const HIP_TAGS = new Set(['hipped', 'pyramidal', 'half_hipped']);
const FLAT_KINDS = new Set(['garage', 'garages', 'carport', 'roof', 'hangar', 'office', 'parking', 'greenhouse', 'terminal', 'train_station', 'transportation']);
// The walls go this far past the eaves, so that a footprint that wavers by a
// few centimetres leaves no slit under the roof.
export const LAP_M = 0.1;
const WAVER_M = 0.4;

/** A stable 0..1 for a place, so a house has the same roof every visit. */
export function dice(lat, lon, salt) {
  let h = (Math.round(lat * 1e5) * 374761393 + Math.round(lon * 1e5) * 668265263 + salt * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Metres to a degree of latitude and of longitude, on the WGS84 ellipsoid. */
export function degreeMetres(lat) {
  const s = Math.sin(lat * RAD);
  const w = 1 - 0.00669437999 * s * s;
  return [RAD * 6378137 * (1 - 0.00669437999) / (w * Math.sqrt(w)), (RAD * 6378137 * Math.cos(lat * RAD)) / Math.sqrt(w)];
}

const areaOf = (p) => {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i, i += 1) a += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  return a / 2;
};

/** Without the corners that are none: tile coordinates waver by a third of a metre. */
function corners(p) {
  const out = [...p];
  for (let i = 0; i < out.length && out.length > 4;) {
    const a = out[(i + out.length - 1) % out.length];
    const b = out[(i + 1) % out.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const off = len ? Math.abs((out[i][0] - a[0]) * (b[1] - a[1]) - (out[i][1] - a[1]) * (b[0] - a[0])) / len : 0;
    if (off < WAVER_M) out.splice(i, 1);
    else i += 1;
  }
  return out;
}

/**
 * The smallest rectangle round a polygon that has a side along one of its
 * edges: its middle, the direction of its longer side, half its length and
 * half its width, and how much of it the polygon fills.
 */
export function rectangle(p) {
  let best = null;
  for (let i = 0; i < p.length; i += 1) {
    const [ax, ay] = p[i];
    const [bx, by] = p[(i + 1) % p.length];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 1) continue;
    const c = (bx - ax) / len;
    const s = (by - ay) / len;
    let u0 = Infinity; let u1 = -Infinity; let v0 = Infinity; let v1 = -Infinity;
    for (const [x, y] of p) {
      const u = x * c + y * s;
      const v = y * c - x * s;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (best && area >= best.area) continue;
    const u = (u0 + u1) / 2;
    const v = (v0 + v1) / 2;
    const across = v1 - v0 > u1 - u0;
    best = {
      area,
      x: u * c - v * s,
      y: u * s + v * c,
      c: across ? -s : c,
      s: across ? c : s,
      long: Math.max(u1 - u0, v1 - v0) / 2,
      half: Math.min(u1 - u0, v1 - v0) / 2,
    };
  }
  if (best) best.fill = Math.abs(areaOf(p)) / best.area;
  return best;
}

/** The corners of such a rectangle, anticlockwise; the first two are its end up the ridge. */
const squared = ({ x, y, c, s, long, half }) => [[1, -1], [1, 1], [-1, 1], [-1, -1]]
  .map(([u, v]) => [x + u * long * c - v * half * s, y + u * long * s + v * half * c]);

/** Ear clipping, for an anticlockwise polygon of a dozen corners. Null if it does not come out. */
function triangles(p) {
  const left = p.map((_, i) => i);
  const out = [];
  const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  while (left.length > 2) {
    let cut = -1;
    for (let i = 0; i < left.length && cut < 0; i += 1) {
      const a = p[left[(i + left.length - 1) % left.length]];
      const b = p[left[i]];
      const c = p[left[(i + 1) % left.length]];
      const t = turn(a, b, c);
      if (t < -1e-9) continue;
      if (t > 1e-9 && left.some((k) => {
        const q = p[k];
        return q !== a && q !== b && q !== c && turn(a, b, q) > 1e-9 && turn(b, c, q) > 1e-9 && turn(c, a, q) > 1e-9;
      })) continue;
      cut = i;
      if (t > 1e-9) out.push([a, b, c]);
    }
    if (cut < 0) return null;
    left.splice(cut, 1);
  }
  return out;
}

/** The part of a polygon where `side(point) >= 0`, a line across it. */
function keep(p, side) {
  const out = [];
  for (let i = 0; i < p.length; i += 1) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    const da = side(a);
    const db = side(b);
    if (da >= 0) out.push(a);
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

/**
 * One ridge over one polygon: slopes and end walls as triangles of
 * [x, y, height above the eaves]. `open` is the edge a wing is joined to
 * the rest by ([a, b]), where there is no end wall but the ridge runs on.
 */
function ridge(p, box, slope, out, open = null) {
  const off = ([x, y]) => (y - box.y) * box.c - (x - box.x) * box.s;
  const height = (q) => Math.max(0, slope * (box.half - Math.abs(off(q))));
  const lift = (q) => [q[0], q[1], height(q)];
  let covered = 0;
  for (const sign of [1, -1]) {
    const half = keep(p, (q) => sign * off(q));
    if (half.length < 3) return false;
    const cut = triangles(half);
    if (!cut) return false;
    for (const t of cut) {
      covered += Math.abs(areaOf(t));
      out.slopes.push(t.map(lift));
    }
  }
  const whole = Math.abs(areaOf(p));
  if (Math.abs(covered - whole) > whole * 0.01) return false;
  for (let i = 0; i < p.length; i += 1) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    const da = off(a);
    const db = off(b);
    const stops = [a];
    if (da * db < 0) {
      const t = da / (da - db);
      stops.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    stops.push(b);
    if (open && open[0] === a && open[1] === b) {
      // The wing's ridge on into the other roof, until that is as high.
      if (stops.length !== 3) continue;
      const top = lift(stops[1]);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const run = top[2] / slope;
      const end = [top[0] + ((b[1] - a[1]) / len) * run, top[1] - ((b[0] - a[0]) / len) * run, top[2]];
      out.slopes.push([lift(a), end, top], [top, end, lift(b)]);
      continue;
    }
    for (let k = 1; k < stops.length; k += 1) {
      const [q, r] = [lift(stops[k - 1]), lift(stops[k])];
      if (Math.max(q[2], r[2]) <= LAP_M) continue;
      const [q0, r0] = [[q[0], q[1], 0], [r[0], r[1], 0]];
      if (r[2] > 0) out.walls.push([q0, r0, r]);
      if (q[2] > 0) out.walls.push([q0, r, q]);
    }
  }
  return true;
}

/** Four slopes over a rectangle: the ridge stops half a width short of either end. */
function hip(p, box, slope, out) {
  const along = Math.max(0, box.long - box.half);
  const rise = slope * box.half;
  const end = (sign) => [box.x + sign * along * box.c, box.y + sign * along * box.s, rise];
  const ends = [end(-1), end(1)];
  for (let i = 0; i < 4; i += 1) {
    const a = p[i];
    const b = p[(i + 1) % 4];
    const at = (q) => (((q[0] - box.x) * box.c + (q[1] - box.y) * box.s) > 0 ? 1 : 0);
    const [ea, eb] = [ends[at(a)], ends[at(b)]];
    const [a0, b0] = [[a[0], a[1], 0], [b[0], b[1], 0]];
    out.slopes.push([a0, b0, eb]);
    if (ea !== eb) out.slopes.push([a0, eb, ea]);
  }
  return true;
}

/**
 * An L, a T or a house with a porch: cut in two along one of its walls,
 * carried on from an inner corner to the far side. The cut that leaves the
 * two squarest pieces, and only if the big one's ridge runs along the cut:
 * then the other is a wing that butts into its slope.
 *
 * @returns {{main: number[][], wing: number[][], mainBox: object, wingBox: object, open: number[][]}|null}
 */
function wings(p) {
  let best = null;
  const n = p.length;
  for (let i = 0; i < n; i += 1) {
    const at = p[i];
    const before = p[(i + n - 1) % n];
    const after = p[(i + 1) % n];
    if ((at[0] - before[0]) * (after[1] - at[1]) - (at[1] - before[1]) * (after[0] - at[0]) > -0.5) continue;
    for (const from of [before, after]) {
      const len = Math.hypot(at[0] - from[0], at[1] - from[1]);
      if (len < 1) continue;
      const dx = (at[0] - from[0]) / len;
      const dy = (at[1] - from[1]) / len;
      // The first wall that line meets.
      let hit = null;
      for (let k = 0; k < n; k += 1) {
        const a = p[k];
        const b = p[(k + 1) % n];
        if (a === at || b === at) continue;
        const da = (a[0] - at[0]) * dy - (a[1] - at[1]) * dx;
        const db = (b[0] - at[0]) * dy - (b[1] - at[1]) * dx;
        if (da * db > 0 || da === db) continue;
        const t = da / (da - db);
        const q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const away = (q[0] - at[0]) * dx + (q[1] - at[1]) * dy;
        if (away > 0.5 && (!hit || away < hit.away)) hit = { away, q, k };
      }
      if (!hit) continue;
      const one = [at];
      for (let k = (i + 1) % n; ; k = (k + 1) % n) { one.push(p[k]); if (k === hit.k) break; }
      one.push(hit.q);
      const two = [hit.q];
      for (let k = (hit.k + 1) % n; ; k = (k + 1) % n) { two.push(p[k]); if (k === i) break; }
      const pieces = [{ p: one, open: [hit.q, at] }, { p: two, open: [at, hit.q] }]
        .map((piece) => ({ ...piece, area: areaOf(piece.p), box: rectangle(piece.p) }))
        .sort((a, b) => b.area - a.area);
      const [main, wing] = pieces;
      if (!main.box || !wing.box || wing.area < 6) continue;
      const fill = Math.min(main.box.fill, wing.box.fill);
      if (fill < WING || (best && fill <= best.fill)) continue;
      if (Math.abs(main.box.c * dx + main.box.s * dy) < 0.95) continue;
      // The wing's own ridge has to run into the main roof, not along it.
      const box = wing.box;
      if (Math.abs(box.c * dx + box.s * dy) > 0.5) {
        [box.c, box.s, box.long, box.half] = [-box.s, box.c, box.half, box.long];
      }
      if (box.half > main.box.half * 1.05) continue;
      best = { fill, main: main.p, wing: wing.p, mainBox: main.box, wingBox: box, open: wing.open };
    }
  }
  if (!best) return null;
  if (best.mainBox.fill > SQUARE) best.main = squared(best.mainBox);
  if (best.wingBox.fill > SQUARE) {
    const { x, y, c, s } = best.wingBox;
    const [a, b] = best.open;
    // Which end of the wing is the one that is joined on.
    const ahead = ((a[0] + b[0]) / 2 - x) * c + ((a[1] + b[1]) / 2 - y) * s > 0;
    best.wing = squared(best.wingBox);
    best.open = ahead ? [best.wing[0], best.wing[1]] : [best.wing[2], best.wing[3]];
  }
  return best;
}

/**
 * The sloping roof of one building, or null where it stays flat.
 *
 * @param {number[]} ring  its outline, flat [lon, lat, lon, lat, ...], closed or not
 * @param {{h: number, shape?: string, kind?: string}} b  its height, and what
 *   the data calls its roof and the building, if anything
 * @returns {{lat: number, lon: number, eave: number, xyz: Float32Array, slopes: number}|null}
 *   `eave` metres of wall under the roof; `xyz` triangles, nine numbers
 *   each: metres east and north of lat, lon and up from the eaves, the
 *   first `slopes` of them roof and the rest wall
 */
export function roofOf(ring, { h, shape = null, kind = null }) {
  const church = CHURCHES.has(kind);
  if (!(h <= (church ? CHURCH.height : MAX_HEIGHT_M)) || FLAT_TAGS.has(shape) || (!shape && FLAT_KINDS.has(kind))) return null;
  let count = ring.length / 2;
  if (count > 3 && ring[0] === ring[count * 2 - 2] && ring[1] === ring[count * 2 - 1]) count -= 1;
  if (count < 4 || count > 40) return null;
  const lon = ring[0];
  const lat = ring[1];
  if (!shape && dice(lat, lon, 1) > slopingShare(lat, lon)) return null;
  const [perLat, perLon] = degreeMetres(lat);
  let p = [];
  for (let i = 0; i < count; i += 1) p.push([(ring[i * 2] - lon) * perLon, (ring[i * 2 + 1] - lat) * perLat]);
  const signed = areaOf(p);
  if (Math.abs(signed) > (church ? CHURCH.area : MAX_AREA_M2)) return null;
  if (signed < 0) p.reverse();
  p = corners(p);
  const box = rectangle(p);
  if (!box) return null;
  const slope = steepness(lat, lon) * (0.88 + 0.24 * dice(lat, lon, 2));
  const out = { slopes: [], walls: [] };
  let half = 0;
  const parts = box.fill < ONE_RIDGE ? wings(p) : null;
  if (parts) half = Math.max(parts.mainBox.half, parts.wingBox.half);
  else if (box.fill >= ONE_RIDGE) half = box.half;
  if (half * 2 < MIN_WIDTH_M || half * 2 > (church ? CHURCH.width : MAX_WIDTH_M)) return null;
  // Never more roof than wall, and room for a door under it: a wide low
  // house gets a flatter roof rather than walls to the knee.
  const rise = Math.min(slope * half, h * 0.5, h - MIN_EAVE_M);
  if (rise < 0.5) return null;
  const steep = rise / half;
  if (!parts && box.fill > SQUARE) p = squared(box);
  const hipped = p.length === 4 && box.fill > SQUARE
    && (HIP_TAGS.has(shape) || (!shape && dice(lat, lon, 3) < HIPPED));
  const done = parts
    ? ridge(parts.main, parts.mainBox, steep, out) && ridge(parts.wing, parts.wingBox, steep, out, parts.open)
    : hipped ? hip(p, box, steep, out) : ridge(p, box, steep, out);
  if (!done) return null;
  return {
    lat,
    lon,
    eave: h - rise,
    xyz: Float32Array.from([...out.slopes, ...out.walls].flat(2)),
    slopes: out.slopes.length,
  };
}
