// Which roads and railways are bridges, how high their decks stand, and the
// mesh of a deck on its piers. No Cesium in here; scripts/test-bridges.mjs
// reads tiles with it.
//
// The bridges are in the tile the cars read their roads from (cartiles.js),
// so they cost no download: every way OpenStreetMap tags as a bridge comes
// through as its own line with `brunnel=bridge`.
//
// What the map does not say is how high a bridge is. The rule here needs
// nothing but the line and the ground under it:
//
// - an end stands on the ground it reaches (the road goes on from there);
// - between its ends a deck runs straight from the one height to the other,
//   which is what carries a viaduct level over a valley, and rises a little
//   above that line: nothing at an end, CLEAR_M after RAMP_M, by a curve
//   with no kink in it. A bridge of sixty metres is a hump of a metre and a half, one
//   over a wide river stands six and a half metres over the water, and an
//   elevated road through a town stands that high on its piers;
// - OpenStreetMap's `layer` says which of two bridges goes over the other:
//   each level is CLEAR_M more. A viaduct changes its layer where it crosses
//   another; it stays one bridge and climbs there;
// - an end that meets another bridge (a slip road leaving a viaduct) takes
//   that deck's height there;
// - a tile sees only a margin of some sixty metres of its neighbour. A
//   bridge cut by the tile's edge is at full height over the ground at the
//   cut when it runs on that far to both sides, and lower the nearer its end
//   is. Both tiles see that alike and the two halves meet.
//
// A deck never goes under the ground it is sampled over.
import { decodeLines, tileBounds, tileToLonLat } from './vectortile.js';
import { clip } from './traintiles.js';

const EARTH = 40075016.686;

/** No step of a deck is longer than this, so that it follows the ground's samples. */
export const STEP_M = 15;
/** How high a level stands over the straight line between a bridge's ends. */
export const CLEAR_M = 6.5;
/** The length over which a level is gained. */
export const RAMP_M = 80;
/** A deck's top over the ground where it stands on it. */
export const LIFT_M = 0.3;
/** From the road down to the underside. */
export const DEPTH_M = 1.5;
/** A bridge shorter than this is a culvert: the painted road will do. */
export const MIN_M = 15;
/** A pier under the deck this often, where it stands at least PIER_FROM_M clear. */
export const PIER_EVERY_M = 40;
export const PIER_FROM_M = 4.5;
/** The kerb, or the barrier, on either side of a road. */
export const KERB_M = 0.7;
/** Two ends this near are one place. */
const JOIN_M = 1.5;
/** What both tiles see over their common edge, of 4096 to a tile: the margin is 64. */
const MARGIN = 60;

// The paved widths groundpaint.js paints, and a kerb or a barrier each side.
const ROADS = {
  motorway: 11.5, trunk: 10.5, primary: 10.5, secondary: 9, tertiary: 7.5, minor: 6, busway: 6, service: 4, track: 3,
};
const RAMP_WIDTH_M = 6;
// One track. Two tracks are two lines four metres apart: their decks touch.
const RAIL_WIDTH_M = 4.4;
const RAILS = new Set(['rail', 'transit']);
/** What a deck is: a road or a railway. */
export const ROAD = 0;
export const RAIL = 1;

const smooth = (t) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };

/**
 * The bridges of one tile, each a line from end to end.
 *
 * Ways that follow one another are joined (a long bridge is often several
 * ways), every line is cut at the tile's edge and no step is longer than
 * STEP_M. A way in the margin is joined too, so that both tiles see one bridge.
 *
 * @returns {{points: Float64Array, starts: Uint32Array, widths: Float32Array, kinds: Uint8Array,
 *   layers: Uint8Array, cuts: Uint8Array, rises: Float32Array, km: number}}
 *   points flat [lat, lon, ...] with the width of the deck and its level, 1
 *   to 4, at each; bridge i runs from starts[i] to starts[i + 1] and is a
 *   ROAD or a RAIL. `cuts` says whether its first (1) and last (2) end lie on
 *   the tile's edge, and `rises` how high it stands there, two to a bridge
 */
export function bridgeChains(bytes, z, x, y) {
  const [south, , north] = tileBounds(z, x, y);
  const metres = (EARTH * Math.cos((((south + north) / 2) * Math.PI) / 180)) / 2 ** z;
  const parts = [];
  let size = 4096;
  for (const { props, extent, lines } of decodeLines(bytes, ['transportation'])) {
    if (props.brunnel !== 'bridge') continue;
    const kind = RAILS.has(props.class) ? RAIL : ROAD;
    const width = kind === RAIL ? RAIL_WIDTH_M : props.ramp ? Math.min(RAMP_WIDTH_M, ROADS[props.class] ?? 0) : ROADS[props.class];
    if (!width) continue;
    size = extent;
    const layer = Math.max(1, Math.min(4, Math.round(Number(props.layer)) || 1));
    for (const line of lines) {
      const pts = line.filter((p, i) => !i || p[0] !== line[i - 1][0] || p[1] !== line[i - 1][1]);
      if (pts.length > 1) parts.push({ kind, layer, width: width + (kind === ROAD ? 2 * KERB_M : 0), pts });
    }
  }
  const unit = metres / size;

  // ---- Ways end to end are one bridge. At a place where more than two
  // meet, the two that run on straightest; the others end there.
  const reach = JOIN_M / unit;
  const ends = [];
  parts.forEach((part, index) => {
    const { pts } = part;
    part.link = [null, null];
    for (const first of [true, false]) {
      const [p, q] = first ? [pts[0], pts[1]] : [pts[pts.length - 1], pts[pts.length - 2]];
      const length = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1;
      ends.push({ index, first, p, out: [(p[0] - q[0]) / length, (p[1] - q[1]) / length] });
    }
  });
  const cells = new Map();
  const cellOf = (p, i = 0, j = 0) => `${Math.floor(p[0] / reach) + i},${Math.floor(p[1] / reach) + j}`;
  for (const end of ends) {
    const key = cellOf(end.p);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(end);
  }
  const pairs = [];
  for (const a of ends) {
    for (let i = -1; i <= 1; i += 1) {
      for (let j = -1; j <= 1; j += 1) {
        for (const b of cells.get(cellOf(a.p, i, j)) ?? []) {
          if (b.index <= a.index) continue;
          const [pa, pb] = [parts[a.index], parts[b.index]];
          if (pa.kind !== pb.kind || Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]) > reach) continue;
          const straight = -(a.out[0] * b.out[0] + a.out[1] * b.out[1]);
          if (straight > 0.5) pairs.push({ a, b, straight });
        }
      }
    }
  }
  pairs.sort((p, q) => q.straight - p.straight);
  for (const { a, b } of pairs) {
    const [la, lb] = [parts[a.index].link, parts[b.index].link];
    if (la[a.first ? 0 : 1] || lb[b.first ? 0 : 1]) continue;
    la[a.first ? 0 : 1] = { index: b.index, first: b.first };
    lb[b.first ? 0 : 1] = { index: a.index, first: a.first };
  }

  // ---- Walk each chain from a free end (or, for a ring, from anywhere).
  const chains = [];
  const used = new Set();
  const walk = (index, forward) => {
    const pts = [];
    let [at, ahead] = [index, forward];
    while (at != null && !used.has(at)) {
      used.add(at);
      const part = parts[at];
      const run = ahead ? part.pts : [...part.pts].reverse();
      run.forEach((p, i) => {
        const last = pts[pts.length - 1];
        if (i === 0 && last) { last[2] = Math.max(last[2], part.width); last[3] = Math.max(last[3], part.layer); } else pts.push([p[0], p[1], part.width, part.layer]);
      });
      const next = part.link[ahead ? 1 : 0];
      if (!next) break;
      [at, ahead] = [next.index, next.first];
    }
    return pts;
  };
  const start = (index) => {
    const part = parts[index];
    if (used.has(index)) return;
    if (part.link[0] && part.link[1]) return;
    chains.push({ kind: part.kind, pts: walk(index, !part.link[0]) });
  };
  parts.forEach((_, index) => start(index));
  parts.forEach((part, index) => { if (!used.has(index)) chains.push({ kind: part.kind, pts: walk(index, true) }); });

  // ---- Cut at the tile's edge: out of it is the neighbour's, and a deck in
  // the margin would stand twice. No step longer than STEP_M; culverts left out.
  const kept = [];
  let km = 0;
  const margin = (MARGIN * metres) / 4096;
  for (const { kind, pts } of chains) {
    const total = pts.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) * unit : 0), 0);
    if (total < MIN_M) continue;
    // How high it stands where it is cut, this far from the one end of all of it.
    const riseAt = (s, layer) => CLEAR_M * layer * smooth(Math.min(s, total - s) / margin);
    let run = null;
    const close = () => {
      if (run && run.pts.length > 1) { kept.push({ kind, ...run }); km += run.length / 1000; }
      run = null;
    };
    let s = 0;
    for (let i = 1; i < pts.length; i += 1) {
      const [a, b] = [pts[i - 1], pts[i]];
      const [width, layer] = [Math.min(a[2], b[2]), Math.min(a[3], b[3])];
      const step = Math.hypot(b[0] - a[0], b[1] - a[1]) * unit;
      const inside = clip(a, b, size);
      if (!inside) { close(); s += step; continue; }
      const [p, q] = inside;
      const from = s + Math.hypot(p[0] - a[0], p[1] - a[1]) * unit;
      const length = Math.hypot(q[0] - p[0], q[1] - p[1]) * unit;
      const entered = from - s > 1e-3;
      const left = step - (from - s) - length > 1e-3;
      if (entered) close();
      if (!run) {
        // Begun at a corner of the line that lies on the edge itself: a cut as well.
        const cut = entered || i > 1;
        run = { pts: [entered ? [...p, width, layer] : a], cut: cut ? 1 : 0, rises: [cut ? riseAt(from, layer) : 0, 0], length: 0 };
      }
      const n = Math.max(1, Math.ceil(length / STEP_M));
      for (let k = 1; k < n; k += 1) run.pts.push([p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n, width, layer]);
      run.pts.push(left ? [...q, width, layer] : b);
      run.length += length;
      s += step;
      if (left || (i < pts.length - 1 && !clip(b, pts[i + 1], size))) {
        run.cut |= 2;
        run.rises[1] = riseAt(from + length, layer);
        close();
      }
    }
    close();
  }

  const count = kept.reduce((sum, chain) => sum + chain.pts.length, 0);
  const points = new Float64Array(count * 2);
  const widths = new Float32Array(count);
  const starts = new Uint32Array(kept.length + 1);
  const kinds = new Uint8Array(kept.length);
  const layers = new Uint8Array(count);
  const cuts = new Uint8Array(kept.length);
  const rises = new Float32Array(kept.length * 2);
  let at = 0;
  kept.forEach((chain, i) => {
    starts[i] = at;
    kinds[i] = chain.kind;
    cuts[i] = chain.cut;
    rises.set(chain.rises, i * 2);
    for (const [u, v, width, layer] of chain.pts) {
      const [lon, lat] = tileToLonLat(z, x, y, u, v, size);
      points[at * 2] = lat;
      points[at * 2 + 1] = lon;
      widths[at] = width;
      layers[at] = layer;
      at += 1;
    }
  });
  starts[kept.length] = at;
  return { points, starts, widths, kinds, layers, cuts, rises, km };
}

/**
 * The height of the deck at a place, or null where there is none within
 * `reach` metres. `decks` is what `layDecks` gave; `kind` asks for a road's
 * or a railway's deck only, `only` for some of the bridges.
 *
 * Asked for every point of every road on a bridge, in the frame's own
 * thread: nothing in here makes anything.
 */
export function deckAt(decks, px, py, { kind = null, reach = 2.5, only = null } = {}) {
  const { spans, local, tops, boxes } = decks;
  const { starts, kinds } = spans;
  let best = reach * reach;
  let found = null;
  const count = only ? only.length : boxes.length;
  for (let n = 0; n < count; n += 1) {
    const i = only ? only[n] : n;
    const box = boxes[i];
    if (!box || (kind != null && kinds[i] !== kind)) continue;
    if (px < box[0] - reach || px > box[1] + reach || py < box[2] - reach || py > box[3] + reach) continue;
    for (let k = starts[i] + 1; k < starts[i + 1]; k += 1) {
      const a = k * 3 - 3;
      const ax = local[a];
      const ay = local[a + 1];
      const dx = local[a + 3] - ax;
      const dy = local[a + 4] - ay;
      const span = dx * dx + dy * dy;
      const t = span > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / span)) : 0;
      const ox = ax + dx * t - px;
      const oy = ay + dy * t - py;
      const d = ox * ox + oy * oy;
      if (d <= best) {
        best = d;
        found = tops[k - 1] + (tops[k] - tops[k - 1]) * t;
      }
    }
  }
  return found;
}

/**
 * How high over the line between its ends each point of a bridge wants to
 * be: its own level, and by a ramp up to a higher one further on.
 */
function levels(layers, s) {
  const clear = Float64Array.from(layers, (layer) => layer * CLEAR_M);
  if (layers.every((layer) => layer === layers[0])) return clear;
  return clear.map((own, k) => {
    let most = own;
    for (let j = 0; j < layers.length; j += 1) {
      const more = layers[j] * CLEAR_M - own;
      if (more > 0) most = Math.max(most, own + more * smooth(1 - (Math.abs(s[k] - s[j]) * CLEAR_M) / (RAMP_M * more)));
    }
    return most;
  });
}

/**
 * How high every point of every bridge stands.
 *
 * @param {ReturnType<typeof bridgeChains>} spans
 * @param {Float64Array} local  the points in metres, three to a point, z the ground
 * @returns {{spans: object, local: Float64Array, tops: Float64Array, boxes: (number[]|null)[]}}
 *   `tops` is the top of the deck at each point; `boxes` each bridge's
 *   [west, east, south, north], null for one that was not laid
 */
export function layDecks(spans, local) {
  const { starts, layers, cuts, rises, kinds } = spans;
  const n = starts.length - 1;
  const tops = new Float64Array(local.length / 3).fill(NaN);
  const decks = { spans, local, tops, boxes: new Array(n).fill(null) };
  const along = [];
  for (let i = 0; i < n; i += 1) {
    const s = new Float64Array(starts[i + 1] - starts[i]);
    for (let k = starts[i] + 1; k < starts[i + 1]; k += 1) {
      s[k - starts[i]] = s[k - starts[i] - 1] + Math.hypot(local[k * 3] - local[k * 3 - 3], local[k * 3 + 1] - local[k * 3 - 2]);
    }
    along.push(s);
  }
  const boxes = along.map((_, i) => {
    const box = [Infinity, -Infinity, Infinity, -Infinity];
    for (let k = starts[i] * 3; k < starts[i + 1] * 3; k += 3) {
      box[0] = Math.min(box[0], local[k]); box[1] = Math.max(box[1], local[k]);
      box[2] = Math.min(box[2], local[k + 1]); box[3] = Math.max(box[3], local[k + 1]);
    }
    return box;
  });
  const plan = { spans, local, tops, boxes }; // where they lie; not yet how high
  // The bridges that bridge i ends on, between their own ends.
  const REACH = 2.5;
  const under = (i) => {
    const found = [];
    for (const [k, cut] of [[starts[i], cuts[i] & 1], [starts[i + 1] - 1, cuts[i] & 2]]) {
      if (cut) continue;
      const [px, py] = [local[k * 3], local[k * 3 + 1]];
      const away = (q) => Math.hypot(local[q * 3] - px, local[q * 3 + 1] - py) > REACH;
      for (let j = 0; j < n; j += 1) {
        const box = boxes[j];
        if (j === i || kinds[j] !== kinds[i] || px < box[0] - REACH || px > box[1] + REACH || py < box[2] - REACH || py > box[3] + REACH) continue;
        if (away(starts[j]) && away(starts[j + 1] - 1) && deckAt(plan, px, py, { only: [j], reach: REACH }) != null) found.push(j);
      }
    }
    return found;
  };
  // A slip road takes its height from the viaduct it ends on, so that one is
  // laid before it; for the rest the longest first.
  const order = [];
  const seen = new Set();
  const visit = (i) => {
    if (seen.has(i)) return;
    seen.add(i);
    under(i).forEach(visit);
    order.push(i);
  };
  [...along.keys()].sort((a, b) => along[b][along[b].length - 1] - along[a][along[a].length - 1]).forEach(visit);
  const laid = [];
  for (const i of order) {
    const [from, to] = [starts[i], starts[i + 1]];
    if (to - from < 2) continue;
    const s = along[i];
    const length = s[s.length - 1];
    if (!(length > 0)) continue;
    const clear = levels(layers.subarray(from, to), s);
    const ground = (k) => local[k * 3 + 2] + LIFT_M;
    // How far over its own ground an end stands: nothing, or as high as the
    // deck it meets, or what both tiles make of it where the edge cuts it.
    const over = (k, cut, rise) => {
      if (cut) return rise;
      const met = deckAt(decks, local[k * 3], local[k * 3 + 1], { kind: kinds[i], only: laid });
      return met == null ? 0 : Math.max(0, met - ground(k));
    };
    const [e0, e1] = [over(from, cuts[i] & 1, rises[i * 2]), over(to - 1, cuts[i] & 2, rises[i * 2 + 1])];
    const [g0, g1] = [ground(from), ground(to - 1)];
    for (let k = from; k < to; k += 1) {
      const d = s[k - from];
      const t = d / length;
      const full = clear[k - from];
      const ramp = (RAMP_M * full) / CLEAR_M;
      const rise = Math.max(
        Math.min(Math.max(e0, full * smooth(d / ramp)), Math.max(e1, full * smooth((length - d) / ramp))),
        e0 + (e1 - e0) * t,
      );
      tops[k] = Math.max(g0 + (g1 - g0) * t + rise, ground(k));
    }
    decks.boxes[i] = boxes[i];
    laid.push(i);
  }
  return decks;
}

/**
 * Put the points of the roads (or the tracks) that are bridges on their
 * decks: `flags[i]` says whether point i is on one, `local` is changed.
 *
 * @returns {number} how many points were lifted
 */
export function liftOnto(decks, local, flags, kind) {
  let lifted = 0;
  for (let i = 0; i < flags.length; i += 1) {
    if (!flags[i]) continue;
    const top = deckAt(decks, local[i * 3], local[i * 3 + 1], { kind, reach: 4 });
    if (top == null) continue;
    local[i * 3 + 2] = top;
    lifted += 1;
  }
  return lifted;
}

/** What a corner of the mesh is, for its colour: the road, concrete, a pier, ballast. */
export const PART = { road: 0, concrete: 1, pier: 2, ballast: 3 };
export const DECK_FLOATS = 7;

/**
 * The decks and their piers as triangles.
 *
 * @returns {{vertices: Float32Array, indices: Uint32Array, piers: number}}
 *   seven numbers a corner: place, the way its face looks, which part
 */
export function deckMesh(decks) {
  const { spans, local, tops, boxes } = decks;
  // Twelve corners to a point of a deck and, at most, a pier of sixteen.
  const points = tops.length;
  const v = new Float32Array(points * (12 + 16) * DECK_FLOATS);
  const index = new Uint32Array(points * (36 + 24));
  let [corners, used, piers] = [0, 0, 0];
  const corner = (x, y, z, nx, ny, nz, part) => {
    const at = corners * DECK_FLOATS;
    v[at] = x; v[at + 1] = y; v[at + 2] = z; v[at + 3] = nx; v[at + 4] = ny; v[at + 5] = nz; v[at + 6] = part;
    corners += 1;
    return corners - 1;
  };
  const quad = (a, b, c, d) => {
    index[used] = a; index[used + 1] = b; index[used + 2] = c; index[used + 3] = a; index[used + 4] = c; index[used + 5] = d;
    used += 6;
  };
  // Left kerb, road, right kerb, left side, right side, underside: pairs of
  // the twelve corners of a point, joined to the same pair of the point before.
  const STRIPS = [0, 1, 2, 3, 4, 5, 7, 6, 8, 9, 11, 10];
  const POST = [[-1, -1, 1, -1, 0, -1], [1, -1, 1, 1, 1, 0], [1, 1, -1, 1, 0, 1], [-1, 1, -1, -1, -1, 0]];
  for (let i = 0; i < boxes.length; i += 1) {
    if (!boxes[i]) continue;
    const [from, to] = [spans.starts[i], spans.starts[i + 1]];
    const rail = spans.kinds[i] === RAIL;
    const surface = rail ? PART.ballast : PART.road;
    const edge = rail ? PART.ballast : PART.concrete;
    let before = -1;
    let since = PIER_EVERY_M / 2;
    for (let k = from; k < to; k += 1) {
      // Across the deck, level: the mean of the way in and the way out.
      const p = Math.max(from, k - 1) * 3;
      const q = Math.min(to - 1, k + 1) * 3;
      let dx = local[q] - local[p];
      let dy = local[q + 1] - local[p + 1];
      const span = Math.hypot(dx, dy) || 1;
      dx /= span; dy /= span;
      const rx = dy;
      const ry = -dx;
      const x = local[k * 3];
      const y = local[k * 3 + 1];
      const top = tops[k];
      const low = top - DEPTH_M;
      const half = spans.widths[k] / 2;
      const inner = rail ? half : half - KERB_M;
      const [lx, ly, mx, my] = [rx * half, ry * half, rx * inner, ry * inner];
      const here = corners;
      corner(x - lx, y - ly, top, 0, 0, 1, edge); corner(x - mx, y - my, top, 0, 0, 1, edge);
      corner(x - mx, y - my, top, 0, 0, 1, surface); corner(x + mx, y + my, top, 0, 0, 1, surface);
      corner(x + mx, y + my, top, 0, 0, 1, edge); corner(x + lx, y + ly, top, 0, 0, 1, edge);
      corner(x - lx, y - ly, top, -rx, -ry, 0, PART.concrete); corner(x - lx, y - ly, low, -rx, -ry, 0, PART.concrete);
      corner(x + lx, y + ly, top, rx, ry, 0, PART.concrete); corner(x + lx, y + ly, low, rx, ry, 0, PART.concrete);
      corner(x - lx, y - ly, low, 0, 0, -1, PART.concrete); corner(x + lx, y + ly, low, 0, 0, -1, PART.concrete);
      if (before >= 0) {
        for (let n = 0; n < STRIPS.length; n += 2) quad(before + STRIPS[n], before + STRIPS[n + 1], here + STRIPS[n + 1], here + STRIPS[n]);
        since += Math.hypot(x - local[k * 3 - 3], y - local[k * 3 - 2]);
      }
      before = here;
      // A pier, where the deck stands clear of the ground and not at its end.
      const floor = local[k * 3 + 2];
      if (since >= PIER_EVERY_M && k > from && k < to - 1 && top - floor >= PIER_FROM_M) {
        since = 0;
        piers += 1;
        const w = Math.max(1.2, half * 0.55);
        const l = 1.1;
        for (const [ax, ay, bx, by, fx, fy] of POST) {
          const [pax, pay] = [x + rx * w * ax + dx * l * ay, y + ry * w * ax + dy * l * ay];
          const [pbx, pby] = [x + rx * w * bx + dx * l * by, y + ry * w * bx + dy * l * by];
          const [nx, ny] = [rx * fx + dx * fy, ry * fx + dy * fy];
          quad(
            corner(pax, pay, floor - 3, nx, ny, 0, PART.pier), corner(pbx, pby, floor - 3, nx, ny, 0, PART.pier),
            corner(pbx, pby, low, nx, ny, 0, PART.pier), corner(pax, pay, low, nx, ny, 0, PART.pier),
          );
        }
      }
    }
  }
  return { vertices: v.slice(0, corners * DECK_FLOATS), indices: index.slice(0, used), piers };
}
