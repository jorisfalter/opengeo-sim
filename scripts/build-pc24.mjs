#!/usr/bin/env node
// The PC-24 you fly, as the outside view and the film of a flight show it.
//
//   node scripts/build-pc24.mjs
//
// Until 2026-12-28 it was a dozen flat plates in one colour each. This one is
// still written rather than downloaded, for the licence (see aircraft.js),
// but measured: the outline is read off side-on photographs at 48 pixels a
// metre and checked against the published 16.85 m, 17.0 m and 5.4 m. The
// paint is nobody's.
//
// Written in the simulator's own body frame: x out the right wing, y out the
// nose, z up, metres from the centre of gravity, which stands 1.9 m above
// the ground. aircraft.js tells Cesium so. Everything that moves is a node of
// its own whose local x is its hinge, so moving it is one rotation:
//
//   aileronL/R flapL/R elevator rudder brakeL/R    the control surfaces
//   fanL/R                                         turning about local y
//   noseLeg mainL mainR                            strut travel and folding
//   noseWheel wheelL wheelR                        rolling
import { mkdir, writeFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';

const CG_D = 8.35; // metres from the nose tip to the centre of gravity
const CG_Z = 1.9; // and from the ground up to it, standing
const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const sub = (a, b) => a.map((v, i) => v - b[i]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const linear = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);

// ---- the outline ---------------------------------------------------------
// Metres from the nose, then metres above the ground: top, bottom, the
// height where it is widest, and half the width there.
const OUTLINE = [
  [0, 1.03, 0.97, 1.0, 0.03], [0.08, 1.085, 0.915, 1.0, 0.1], [0.3, 1.16, 0.875, 1.01, 0.21],
  [0.7, 1.28, 0.84, 1.03, 0.37], [1.2, 1.43, 0.80, 1.07, 0.53], [1.75, 1.63, 0.77, 1.14, 0.67],
  [2.2, 1.84, 0.75, 1.24, 0.76], [2.7, 2.19, 0.735, 1.36, 0.84], [3.15, 2.47, 0.725, 1.47, 0.89],
  [3.6, 2.62, 0.72, 1.56, 0.925], [4.2, 2.69, 0.72, 1.62, 0.945], [5.5, 2.72, 0.72, 1.65, 0.95],
  [8.6, 2.72, 0.74, 1.65, 0.95], [10, 2.71, 0.84, 1.7, 0.92], [11.2, 2.69, 1.06, 1.82, 0.83],
  [12.4, 2.65, 1.34, 1.98, 0.66], [13.6, 2.6, 1.62, 2.12, 0.42], [14.5, 2.52, 1.86, 2.2, 0.2], [14.95, 2.36, 2.1, 2.23, 0.05],
];
/** Fritsch–Carlson: through the points, never past them. */
function curve(xs, ys) {
  const n = xs.length;
  const d = []; const m = new Array(n);
  for (let i = 0; i < n - 1; i += 1) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i += 1) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]);
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0; while (x > xs[i + 1]) i += 1;
    const h = xs[i + 1] - xs[i]; const t = (x - xs[i]) / h;
    return (2 * t ** 3 - 3 * t * t + 1) * ys[i] + (t ** 3 - 2 * t * t + t) * h * m[i]
      + (3 * t * t - 2 * t ** 3) * ys[i + 1] + (t ** 3 - t * t) * h * m[i + 1];
  };
}
const col = (k) => curve(OUTLINE.map((r) => r[0]), OUTLINE.map((r) => r[k]));
const TOP = col(1); const LOW = col(2); const MID = col(3); const HALF = col(4);
const LENGTH = OUTLINE.at(-1)[0];
/** A point of the skin: `d` from the nose, `a` round it from the right side over the top. */
const skin = (d, a) => {
  const s = Math.sin(a); const c = Math.cos(a);
  const up = s >= 0 ? TOP(d) - MID(d) : MID(d) - LOW(d);
  // A little squarer than an ellipse, as a pressure hull with a floor is.
  const e = 2 / 2.25;
  return [Math.sign(c) * Math.abs(c) ** e * HALF(d), MID(d) + Math.sign(s) * Math.abs(s) ** e * up];
};

// ---- geometry ------------------------------------------------------------
const nodes = {}; // name -> { at, x, meshes }
let into = null;
/** A node with its hinge line along local x (unit vector `hinge`). */
function node(name, at = [0, 0, 0], hinge = [1, 0, 0]) {
  const x = norm(hinge);
  const z = norm(sub([0, 0, 1], x.map((v) => v * x[2])));
  const y = cross(z, x);
  into = nodes[name] = { at, axes: [x, y, z], meshes: {} };
}
const local = (p) => { const q = sub(p, into.at); return into.axes.map((a) => a[0] * q[0] + a[1] * q[1] + a[2] * q[2]); };
const turned = (v) => into.axes.map((a) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2]);
const mesh = (mat) => (into.meshes[mat] ??= { p: [], n: [], t: [], i: [] });

/**
 * A smooth surface through rows of points. `mat(row, col)` picks the paint,
 * `uv(point, row, col)` the place on the picture. `out` is a point inside, or
 * a function, that the normals must look away from.
 */
function grid(rows, mat, { closed = true, uv = null, inward = false } = {}) {
  const h = rows.length; const w = rows[0].length;
  const at = (r, c) => rows[clamp(r, 0, h - 1)][closed ? (c + w) % w : clamp(c, 0, w - 1)];
  const middle = rows.map((row) => row[0].map((_, k) => row.reduce((s, p) => s + p[k], 0) / w));
  const normal = (r, c) => {
    const n = norm(cross(sub(at(r, c + 1), at(r, c - 1)), sub(at(r + 1, c), at(r - 1, c))));
    return n;
  };
  // Which way round the surface was given is decided once, by majority.
  let vote = 0;
  for (let r = 0; r < h; r += 1) for (let c = 0; c < w; c += 1) {
    const n = normal(r, c); const o = sub(at(r, c), middle[r]);
    vote += Math.sign(n[0] * o[0] + n[1] * o[1] + n[2] * o[2]);
  }
  const flip = (vote < 0) !== inward ? -1 : 1;
  for (let r = 0; r + 1 < h; r += 1) for (let c = 0; c < (closed ? w : w - 1); c += 1) {
    const m = mesh(typeof mat === 'string' ? mat : mat(r, c));
    const first = m.p.length / 3;
    for (const [a, b] of [[r, c], [r, c + 1], [r + 1, c + 1], [r + 1, c]]) {
      m.p.push(...local(at(a, b))); m.n.push(...turned(normal(a, b).map((v) => v * flip)));
      m.t.push(...(uv ? uv(at(a, b), a, b) : [0, 0]));
    }
    m.i.push(...(flip > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((k) => first + k));
  }
}
function flat(mat, points, n, uvs = null) {
  const m = mesh(mat); const first = m.p.length / 3;
  const own = cross(sub(points[1], points[0]), sub(points[2], points[0]));
  const nn = norm(n ?? own);
  const turn = own[0] * nn[0] + own[1] * nn[1] + own[2] * nn[2] < 0;
  points.forEach((p, k) => { m.p.push(...local(p)); m.n.push(...turned(nn)); m.t.push(...(uvs?.[k] ?? [0, 0])); });
  for (let k = 1; k + 1 < points.length; k += 1) m.i.push(first, first + (turn ? k + 1 : k), first + (turn ? k : k + 1));
}
const ringAt = (n, f) => Array.from({ length: n }, (_, k) => f((k / n) * TAU));

// ---- fuselage ------------------------------------------------------------
node('body');
const SIDES = 72;
const stations = [];
for (let d = 0; d < 0.3; d += 0.03) stations.push(d);
for (let d = 0.3; d < 4.6; d += 0.1) stations.push(d);
for (let d = 4.6; d < 9; d += 0.4) stations.push(d);
for (let d = 9; d < LENGTH; d += 0.2) stations.push(d);
stations.push(LENGTH);
const place = (d, x, z) => [x, CG_D - d, z - CG_Z];
// The seam of the picture is under the belly, so every quad of a row keeps
// its own u and v: the last column runs on to 1 and does not come back to 0.
const hullUv = (d, a) => [d / LENGTH, a / TAU];
{
  const rows = stations.map((d) => Array.from({ length: SIDES + 1 }, (_, k) => {
    const [x, z] = skin(d, -Math.PI / 2 + (k / SIDES) * TAU);
    return place(d, x, z);
  }));
  grid(rows, 'hull', { closed: false, uv: (_, r, c) => hullUv(stations[r], (c / SIDES) * TAU) });
}
/** Where on the hull's picture a point beside it belongs: same station, same height. */
const besideUv = ([x, y, z]) => {
  const d = clamp(CG_D - y, 0, LENGTH); const h = z + CG_Z;
  const s = h >= MID(d) ? clamp((h - MID(d)) / (TOP(d) - MID(d)), 0, 1) : -clamp((MID(d) - h) / (MID(d) - LOW(d)), 0, 1);
  let a = Math.asin(s); // right side; the left one mirrored
  if (x < 0) a = Math.PI - a;
  return hullUv(d, a + Math.PI / 2);
};
// The fairing the wing goes through: a shallow boat under the cabin.
{
  const ds = []; for (let k = 0; k <= 26; k += 1) ds.push(5.0 + (6.6 * k) / 26);
  const rows = ds.map((d) => {
    const t = (d - 5.0) / 6.6; const f = Math.sin(Math.PI * t ** 0.85) ** 0.62;
    const half = lerp(0.55, 1.1, f); const low = lerp(LOW(d) + 0.05, 0.55, f); const top = lerp(LOW(d) + 0.1, 1.2, f);
    return ringAt(40, (a) => { const c = Math.cos(a); const s = Math.sin(a); const m = lerp(low, top, 0.62);
      return place(d, Math.sign(c) * Math.abs(c) ** 0.8 * half, m + Math.sign(s) * Math.abs(s) ** 0.8 * (s > 0 ? top - m : m - low)); });
  });
  grid(rows, 'hull', { uv: besideUv });
}

// ---- lifting surfaces ----------------------------------------------------
// Half thickness over the chord of a section 1 thick, NACA's four digits,
// closed at the trailing edge; camber lifts the middle of it.
const half = (c) => 5 * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4);
/**
 * A stretch of wing between two stations, from `c0` to `c1` of the chord.
 * Station: { le: [x, y, z], chord, thick, up: [x, y, z] }.
 */
function slab(stationsIn, c0, c1, mat, { camber = 0.015, nose = false, caps = true, n = 14 } = {}) {
  const cs = Array.from({ length: n + 1 }, (_, k) => {
    const t = k / n; const e = c0 === 0 ? 1 - Math.cos((t * Math.PI) / 2) : t;
    return lerp(c0, c1, e);
  });
  const section = (s) => {
    const at = (c, side) => {
      let t = half(c) * s.thick;
      // The front of a flap is round, and lies just inside the wing's skin.
      if (nose) t *= 0.93 * Math.min(1, Math.sqrt(Math.max(0, 1 - (1 - clamp((c - c0) / 0.05, 0, 1)) ** 2)));
      const k = side * t + camber * 4 * c * (1 - c) * (s.camber ?? 1);
      return [s.le[0] + s.up[0] * k * s.chord, s.le[1] - c * s.chord + s.up[1] * k * s.chord, s.le[2] + s.up[2] * k * s.chord];
    };
    return [...cs.map((c) => at(c, 1)), ...[...cs].reverse().map((c) => at(c, -1))];
  };
  const rows = stationsIn.map(section);
  const pick = typeof mat === 'string' ? mat : (r, c) => {
    const k = c <= n ? c : 2 * n + 1 - c;
    return mat(cs[clamp(k, 0, n)], c <= n);
  };
  // Upper and lower skin apart, or the corner at a blunt back edge is
  // shaded as if it were round.
  const upper = rows.map((r) => r.slice(0, n + 1)); const lower = rows.map((r) => r.slice(n + 1));
  const span = sub(rows.at(-1)[0], rows[0][0]);
  const sheet = (part, dir, isUp) => {
    const m0 = Object.fromEntries(Object.entries(into.meshes).map(([k, v]) => [k, v.i.length]));
    grid(part, typeof pick === 'string' ? pick : (r, c) => pick(r, isUp ? c : c + n + 1), { closed: false, uv: (p) => [p[0], p[1]] });
    // `grid` judged the outside from the middle of each row, which for an
    // open sheet says nothing; judge it here.
    for (const [k, v] of Object.entries(into.meshes)) {
      for (let i = m0[k] ?? 0; i < v.i.length; i += 6) {
        const a = v.i[i];
        const nn = [v.n[a * 3], v.n[a * 3 + 1], v.n[a * 3 + 2]]; const want = turned(dir);
        if (nn[0] * want[0] + nn[1] * want[1] + nn[2] * want[2] < 0) {
          const first = Math.min(...v.i.slice(i, i + 6));
          for (let q = first; q < first + 4; q += 1) for (let e = 0; e < 3; e += 1) v.n[q * 3 + e] *= -1;
          for (const j of [i, i + 3]) [v.i[j + 1], v.i[j + 2]] = [v.i[j + 2], v.i[j + 1]];
        }
      }
    }
  };
  sheet(upper, stationsIn[0].up, true);
  sheet(lower, stationsIn[0].up.map((v) => -v), false);
  const solid = typeof mat === 'string' ? mat : mat(0.5, true);
  // The spar behind which a flap sits, and the ends.
  if (c1 < 1) for (let r = 0; r + 1 < rows.length; r += 1) flat('dark', [upper[r][n], upper[r + 1][n], lower[r + 1][0], lower[r][0]], [0, -1, 0]);
  if (caps) { flat(solid, rows[0], span.map((v) => -v)); flat(solid, rows.at(-1), span); }
}
/** Stations between two, linear. */
const between = (a, b, t) => ({
  le: a.le.map((v, i) => lerp(v, b.le[i], t)), chord: lerp(a.chord, b.chord, t), thick: lerp(a.thick, b.thick, t), up: a.up, camber: a.camber,
});
const onChord = (s, c, up = 0) => [s.le[0] + s.up[0] * up, s.le[1] - c * s.chord, s.le[2] + s.up[2] * up];

const ICE = (c) => (c < 0.045 ? 'metal' : 'skin'); // the bare de-iced leading edge
for (const s of [1, -1]) {
  const LR = s > 0 ? 'R' : 'L';
  const di = Math.tan((5.2 * Math.PI) / 180);
  const up = norm([-s * di, 0, 1]);
  const root = { le: [0, CG_D - 6.55, 0.98 - CG_Z], chord: 2.85, thick: 0.16, up };
  const tip = { le: [s * 8.1, CG_D - 7.95, 0.98 - CG_Z + 8.1 * di], chord: 1.12, thick: 0.12, up };
  const at = (x) => between(root, tip, x / 8.1);
  const HINGE = 0.7;
  const run = (a, b, k = 5) => Array.from({ length: k + 1 }, (_, i) => at(lerp(a, b, i / k)));
  into = nodes.body;
  slab(run(0.6, 1.12, 2), 0, 1, ICE);
  slab(run(1.12, 5.72, 8), 0, HINGE, ICE);
  slab(run(5.72, 7.92, 4), 0, HINGE + 0.04, ICE);
  slab(run(7.92, 8.1, 1), 0, 1, ICE);
  // The tip: swept back and turned up a little.
  slab([at(8.1), { ...tip, le: [s * 8.33, tip.le[1] - 0.2, tip.le[2] + 0.05], chord: 0.9 }, { ...tip, le: [s * 8.46, tip.le[1] - 0.46, tip.le[2] + 0.11], chord: 0.62 }, { ...tip, le: [s * 8.5, tip.le[1] - 0.72, tip.le[2] + 0.15], chord: 0.34, thick: 0.06 }], 0, 1, ICE);
  // Tip lamp under glass: red left, green right.
  flat(s > 0 ? 'green' : 'red', [[s * 8.32, tip.le[1] - 0.17, tip.le[2] + 0.055], [s * 8.455, tip.le[1] - 0.45, tip.le[2] + 0.12], [s * 8.4, tip.le[1] - 0.45, tip.le[2] + 0.12], [s * 8.27, tip.le[1] - 0.17, tip.le[2] + 0.06]], [s * 0.3, 0.6, 0.7]);
  // Track fairings: the long canoes every photograph from below shows.
  for (const x of [1.9, 3.5, 5.1]) {
    const w = at(x); const y0 = w.le[1] - w.chord * 0.42; const len = w.chord * 0.8;
    grid(Array.from({ length: 13 }, (_, k) => {
      const t = k / 12; const r = Math.sin(Math.PI * clamp(t, 0.015, 0.985)) ** 0.7;
      return ringAt(14, (a) => [s * x + Math.cos(a) * 0.075 * r, y0 - t * len, w.le[2] - 0.13 - t * 0.02 + Math.sin(a) * 0.13 * r]);
    }), 'skin');
  }
  const flapFrom = at(1.15); const flapTo = at(5.68);
  node(`flap${LR}`, onChord(flapFrom, HINGE + 0.03, -0.1), sub(onChord(s > 0 ? flapTo : flapFrom, HINGE + 0.03), onChord(s > 0 ? flapFrom : flapTo, HINGE + 0.03)));
  slab(run(1.15, 5.68, 6), HINGE + 0.005, 1, 'skin', { nose: true, n: 10 });
  const ailFrom = at(5.76); const ailTo = at(7.88);
  node(`aileron${LR}`, onChord(ailFrom, HINGE + 0.07), sub(onChord(s > 0 ? ailTo : ailFrom, HINGE + 0.07), onChord(s > 0 ? ailFrom : ailTo, HINGE + 0.07)));
  slab(run(5.76, 7.88, 4), HINGE + 0.048, 1, 'skin', { nose: true, n: 10 });
  // The ground spoiler: a plate on top, hinged at its front edge.
  const b0 = at(2.0); const b1 = at(4.6);
  const lid = (w, c, e) => onChord(w, c, (half(c) * w.thick + 0.015 * 4 * c * (1 - c)) * w.chord + e);
  node(`brake${LR}`, lid(b0, 0.56, 0.004), sub(lid(s > 0 ? b1 : b0, 0.56, 0), lid(s > 0 ? b0 : b1, 0.56, 0)));
  flat('skin', [lid(b0, 0.56, 0.006), lid(b1, 0.56, 0.006), lid(b1, 0.69, 0.006), lid(b0, 0.69, 0.006)], [0, 0, 1]);
  flat('dark', [lid(b0, 0.56, 0.002), lid(b1, 0.56, 0.002), lid(b1, 0.69, 0.002), lid(b0, 0.69, 0.002)], [0, 0, -1]);
}

// ---- tail ----------------------------------------------------------------
{
  const side = [1, 0, 0];
  const z = (h) => h - CG_Z;
  const root = { le: [0, CG_D - 12.1, z(2.45)], chord: 2.75, thick: 0.115, up: side, camber: 0 };
  const top = { le: [0, CG_D - 13.95, z(5.12)], chord: 1.72, thick: 0.115, up: side, camber: 0 };
  const run = (a, b, k) => Array.from({ length: k + 1 }, (_, i) => between(root, top, lerp(a, b, i / k)));
  into = nodes.body;
  const FIN = (c) => (c < 0.04 ? 'metal' : 'navy');
  slab(run(0, 0.1, 1), 0, 1, FIN);
  slab(run(0.1, 0.93, 6), 0, 0.7, FIN);
  slab(run(0.93, 1, 1), 0, 1, FIN);
  node('rudder', onChord(between(root, top, 0.1), 0.72), sub(onChord(between(root, top, 0.93), 0.72), onChord(between(root, top, 0.1), 0.72)));
  slab(run(0.101, 0.929, 5), 0.705, 1, 'navy', { nose: true, n: 10 });
  into = nodes.body;
  // The ridge that runs up into it, with the air scoop in front.
  grid(Array.from({ length: 15 }, (_, k) => {
    const t = k / 14; const d = lerp(10.35, 13.3, t); const h = lerp(0.2, 0.42, smooth(0, 0.8, t)) * smooth(-0.04, 0.05, t); const w = lerp(0.15, 0.1, t);
    return Array.from({ length: 13 }, (_, j) => { const a = (j / 12) * Math.PI; return place(d, Math.cos(a) * w * 1.25, TOP(d) - 0.06 + Math.sin(a) ** 0.7 * h); });
  }), 'navy', { closed: false });
  flat('dark', Array.from({ length: 9 }, (_, j) => { const a = (j / 8) * Math.PI; return place(10.33, Math.cos(a) * 0.13, TOP(10.4) - 0.02 + Math.sin(a) * 0.12); }), [0, 1, 0]);

  // Tailplane, on top, and the bullet it is mounted in.
  const C = 0.68;
  for (const s of [1, -1]) {
    const upv = [0, 0, 1];
    const a = { le: [0, CG_D - 14.05, z(5.17)], chord: 1.72, thick: 0.11, up: upv, camber: 0 };
    const b = { le: [s * 3.2, CG_D - 15.45, z(5.1)], chord: 0.86, thick: 0.1, up: upv, camber: 0 };
    const part = (from, to, k) => Array.from({ length: k + 1 }, (_, i) => between(a, b, lerp(from, to, i / k)));
    slab(part(0, 0.07, 1), 0, 1, 'skin');
    slab(part(0.07, 0.95, 6), 0, C, ICE);
    slab(part(0.95, 1, 1), 0, 1, ICE);
    slab([b, { ...b, le: [s * 3.3, b.le[1] - 0.28, b.le[2]], chord: 0.52, thick: 0.06 }], 0, 1, ICE);
    const LR = s > 0 ? 'R' : 'L';
    const p = between(a, b, 0.075); const q = between(a, b, 0.945);
    node(`elevator${LR}`, onChord(p, C + 0.03), sub(onChord(s > 0 ? q : p, C + 0.03), onChord(s > 0 ? p : q, C + 0.03)));
    slab(part(0.071, 0.949, 5), C + 0.005, 1, 'skin', { nose: true, n: 10 });
    into = nodes.body;
  }
  grid(Array.from({ length: 21 }, (_, k) => {
    const t = k / 20; const r = Math.sin(Math.PI * clamp(t, 0.01, 0.99) ** 0.7) ** 0.75;
    return ringAt(20, (w) => [Math.cos(w) * 0.155 * r, CG_D - 13.62 - t * 2.55, z(5.13) + Math.sin(w) * 0.15 * r]);
  }), 'navy');
  // Two fins under the tail.
  for (const s of [1, -1]) {
    const u = norm([1, 0, s * 0.62]);
    slab([{ le: place(12.2, s * 0.36, 1.42), chord: 2.2, thick: 0.03, up: u, camber: 0 }, { le: place(13.15, s * 0.62, 1.12), chord: 1.05, thick: 0.03, up: u, camber: 0 }], 0, 1, 'navy');
  }
  // The white tail lamp.
  grid(Array.from({ length: 5 }, (_, k) => { const t = k / 4; return ringAt(10, (w) => [Math.cos(w) * 0.045 * Math.cos(t * 1.5), CG_D - 14.93 - 0.06 * Math.sin(t * 1.5), 2.23 - CG_Z + Math.sin(w) * 0.045 * Math.cos(t * 1.5)]); }), 'lamp');
}

// ---- engines -------------------------------------------------------------
for (const s of [1, -1]) {
  const LR = s > 0 ? 'R' : 'L';
  const cx = s * 1.5; const cz = 2.42 - CG_Z; const d0 = 10.55;
  // A nacelle leans in a little towards the back, and is wider than round.
  const tube = (list, mat, how = {}, n = 40) => grid(list.map(([d, r]) => ringAt(n, (a) => [cx + Math.cos(a) * r - s * 0.02 * d, CG_D - d0 - d, cz + Math.sin(a) * r + 0.012 * d])), mat, how);
  into = nodes.body;
  const cowlUv = (p) => { // seen from the side it is on: the front to the left on the left engine
    const d = (CG_D - d0 - p[1]) / 2.9;
    return [s < 0 ? d : 1 - d, clamp(0.5 - (p[2] - cz) / 1.16, 0.002, 0.998)];
  };
  tube([[0.11, 0.4], [0.05, 0.415], [0.012, 0.44], [0, 0.468], [0.015, 0.495], [0.06, 0.52], [0.13, 0.54]], 'chrome');
  tube([[0.13, 0.54], [0.35, 0.565], [0.7, 0.578], [1.15, 0.572], [1.6, 0.545], [2.0, 0.5], [2.35, 0.445], [2.6, 0.4]], 'cowl', { uv: cowlUv });
  tube([[0.11, 0.4], [0.25, 0.388], [0.5, 0.395]], 'metal', { inward: true });
  tube([[2.6, 0.4], [2.57, 0.375], [2.2, 0.36]], 'metal', { inward: true });
  tube([[2.35, 0.36], [2.35, 0.01]], 'dark');
  tube([[2.1, 0.22], [2.45, 0.2], [2.72, 0.11], [2.85, 0.01]], 'hot');
  flat('dark', ringAt(32, (a) => [cx + Math.cos(a) * 0.395 - s * 0.011, CG_D - d0 - 0.56, cz + Math.sin(a) * 0.395]), [0, 1, 0]);
  // The stub it hangs on.
  slab([
    { le: [s * 0.55, CG_D - 11.0, 2.28 - CG_Z], chord: 1.75, thick: 0.13, up: [0, 0, 1], camber: 0 },
    { le: [s * 1.1, CG_D - 11.05, 2.4 - CG_Z], chord: 1.6, thick: 0.13, up: [0, 0, 1], camber: 0 },
  ], 0, 1, 'skin');
  node(`fan${LR}`, [cx - s * 0.006, CG_D - d0 - 0.42, cz]);
  const o = into.at;
  grid([[0.2, 0.004], [0.16, 0.035], [0.08, 0.08], [0, 0.115], [-0.06, 0.125]].map(([f, r]) => ringAt(18, (a) => [o[0] + Math.cos(a) * r, o[1] + f, o[2] + Math.sin(a) * r])), 'spinner');
  // A white comma on the spinner, which is how a turning engine is seen.
  flat('lamp', [[0.02, 0.17, 0.02], [0.075, 0.095, 0.02], [0.085, 0.085, -0.02], [0.03, 0.165, -0.01]].map((p) => p.map((v, i) => v + o[i])), [0.5, 0.8, 0]);
  for (let k = 0; k < 20; k += 1) {
    const a = (k / 20) * TAU;
    const at = (r, w, f) => [o[0] + Math.cos(a + w) * r, o[1] + f, o[2] + Math.sin(a + w) * r];
    const strip = [0, 1, 2, 3].map((j) => { const t = j / 3; const r = lerp(0.11, 0.383, t); const tw = lerp(0.35, 1.0, t); const c = lerp(0.075, 0.11, t);
      return [at(r, (-c * Math.sin(tw)) / r + t * 0.1, c * Math.cos(tw)), at(r, (c * Math.sin(tw)) / r + t * 0.1, -c * Math.cos(tw))]; });
    for (let j = 0; j < 3; j += 1) flat('blade', [strip[j][0], strip[j + 1][0], strip[j + 1][1], strip[j][1]], [0, 1, 0]);
  }
}

// ---- undercarriage -------------------------------------------------------
// Drawn with the struts out to their stops, 12 cm longer than they stand.
// aircraft.js pushes each leg in by as much as the ground asks for.
export const DROOP = 0.12;
const wheel = (x, y, z, r, w) => {
  const rim = (rr, xx, n = 28) => ringAt(n, (a) => [x + xx, y + Math.cos(a) * rr, z + Math.sin(a) * rr]);
  grid([rim(r * 0.56, -w * 0.42), rim(r * 0.8, -w * 0.5), rim(r * 0.95, -w * 0.42), rim(r, -w * 0.2), rim(r, w * 0.2), rim(r * 0.95, w * 0.42), rim(r * 0.8, w * 0.5), rim(r * 0.56, w * 0.42)], 'tyre');
  for (const e of [-1, 1]) {
    flat('rim', rim(r * 0.57, e * w * 0.3), [e, 0, 0]);
    grid([rim(r * 0.57, e * w * 0.42), rim(r * 0.52, e * w * 0.3)], 'rim', { inward: true });
    // Five dark holes, or a rolling wheel looks like a standing one.
    for (let k = 0; k < 5; k += 1) { const a = (k / 5) * TAU; flat('dark', ringAt(8, (b) => [x + e * (w * 0.3 + 0.003), y + Math.cos(a) * r * 0.36 + Math.cos(b) * r * 0.09, z + Math.sin(a) * r * 0.36 + Math.sin(b) * r * 0.09]), [e, 0, 0]); }
    grid([rim(r * 0.17, e * w * 0.3, 12), rim(r * 0.14, e * w * 0.5, 12)], 'metal');
    flat('metal', rim(r * 0.14, e * w * 0.5, 12), [e, 0, 0]);
  }
};
/** A round bar between two points. */
const bar = (a, b, r, mat = 'gear') => {
  const y = norm(sub(b, a)); const x = norm(cross(y, Math.abs(y[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1])); const z = cross(x, y);
  grid([a, b].map((p) => ringAt(12, (t) => p.map((v, i) => v + (Math.cos(t) * x[i] + Math.sin(t) * z[i]) * r))), mat);
};
const GROUND = -CG_Z - DROOP;
{
  const y = 6.6; const r = 0.23; const axle = GROUND + r;
  node('noseLeg', [0, y + 0.05, -0.85]);
  bar([0, y + 0.05, -0.62], [0, y + 0.04, axle + 0.42], 0.055);
  bar([0, y + 0.04, axle + 0.44], [0, y + 0.03, axle + 0.2], 0.036, 'chrome');
  bar([0, y - 0.02, axle + 0.6], [0, y - 0.55, -0.72], 0.022);
  for (const s of [1, -1]) { bar([s * 0.085, y + 0.03, axle + 0.24], [s * 0.085, y, axle], 0.022); }
  bar([-0.1, y + 0.03, axle + 0.24], [0.1, y + 0.03, axle + 0.24], 0.03);
  bar([-0.1, y, axle], [0.1, y, axle], 0.02);
  // The taxi light on the leg.
  grid([[0, 0.02], [0.05, 0.06], [0.07, 0.062]].map(([f, q]) => ringAt(14, (a) => [Math.cos(a) * q, y + 0.09 + f, axle + 0.52 + Math.sin(a) * q])), 'metal');
  flat('lamp', ringAt(14, (a) => [Math.cos(a) * 0.058, y + 0.158, axle + 0.52 + Math.sin(a) * 0.058]), [0, 1, 0]);
  for (const s of [1, -1]) flat('skin2', [[s * 0.17, y + 0.4, -1.13], [s * 0.17, y - 0.55, -1.16], [s * 0.24, y - 0.5, -1.42], [s * 0.24, y + 0.34, -1.4]], [s, 0, 0.2]);
  node('noseWheel', [0, y, axle]);
  wheel(0, y, axle, r, 0.14);
}
for (const s of [1, -1]) {
  const LR = s > 0 ? 'R' : 'L';
  const x = s * 1.72; const y = -0.25; const r = 0.31; const axle = GROUND + r;
  node(`main${LR}`, [x, y + 0.25, -0.78]);
  // A trailing link: the post stands in front, the arm runs back to the
  // axle and the shock absorber leans between them.
  bar([x, y + 0.27, -0.6], [x, y + 0.24, axle + 0.17], 0.06);
  bar([x, y + 0.24, axle + 0.17], [x, y, axle], 0.05);
  bar([x, y + 0.03, axle + 0.05], [x, y + 0.17, -0.95], 0.032, 'chrome');
  bar([x, y + 0.1, axle + 0.28], [x, y + 0.2, -0.75], 0.048);
  bar([x - 0.25, y, axle], [x + 0.25, y, axle], 0.03);
  bar([x, y + 0.26, axle + 0.35], [x - s * 0.6, y + 0.26, -0.75], 0.026);
  flat('skin2', [[x + s * 0.13, y + 0.42, -0.82], [x + s * 0.13, y + 0.02, -0.8], [x + s * 0.16, y + 0.1, axle + 0.4], [x + s * 0.16, y + 0.36, axle + 0.4]], [s, 0, 0]);
  node(`wheel${LR}`, [x, y, axle]);
  wheel(x - 0.15, y, axle, r, 0.19); wheel(x + 0.15, y, axle, r, 0.19);
}
// ---- odds and ends you would miss ----------------------------------------
into = nodes.body;
{
  const blade = (d, h, chord, z, mat = 'skin', x = 0) => slab([{ le: place(d, x, z), chord, thick: 0.12, up: [1, 0, 0], camber: 0 }, { le: place(d + Math.abs(h) * 0.7, x, z + h), chord: chord * 0.5, thick: 0.12, up: [1, 0, 0], camber: 0 }], 0, 1, mat);
  blade(7.35, 0.27, 0.3, 2.7); blade(5.0, 0.13, 0.22, 2.68); blade(4.6, -0.2, 0.26, 0.76); blade(9.7, -0.16, 0.22, 0.76);
  for (const s of [1, -1]) { // pitot heads under the flight deck
    const [x, z] = skin(2.0, -0.5); bar(place(2.0, s * x, z), place(1.95, s * (x + 0.09), z - 0.05), 0.014, 'metal'); bar(place(1.98, s * (x + 0.09), z - 0.05), place(1.72, s * (x + 0.09), z - 0.045), 0.011, 'metal');
    // Static wicks on the ailerons and the tailplane.
    for (const w of [6.2, 6.9, 7.6]) { const k = w / 8.1; bar([s * w, CG_D - lerp(9.4, 9.07, k), -0.92 + w * 0.091], [s * w, CG_D - lerp(9.54, 9.21, k), -0.925 + w * 0.091], 0.004, 'dark'); }
  }
  // The red beacon on the fin's bullet.
  grid(Array.from({ length: 5 }, (_, k) => { const t = (k / 4) * 1.5; return ringAt(10, (w) => [Math.cos(w) * 0.05 * Math.cos(t), CG_D - 14.4 + Math.sin(w) * 0.05 * Math.cos(t), 5.27 - CG_Z + Math.sin(t) * 0.07]); }), 'red');
}

// ---- the paint, as pictures ----------------------------------------------
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcTable[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function png(w, h, rgb) {
  const part = (type, data) => { const b = Buffer.concat([Buffer.from(type, 'latin1'), data]); const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const raw = Buffer.alloc(h * (w * 3 + 1));
  // The "up" filter: these pictures are mostly the row above again.
  for (let y = 0; y < h; y += 1) { raw[y * (w * 3 + 1)] = 2; for (let x = 0; x < w * 3; x += 1) raw[y * (w * 3 + 1) + 1 + x] = (rgb[y * w * 3 + x] - (y ? rgb[(y - 1) * w * 3 + x] : 0)) & 255; }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(raw, { level: 9 })), part('IEND', Buffer.alloc(0))]);
}
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const PAINT = { white: rgb('#eef0f1'), navy: rgb('#14294a'), sky: rgb('#4a9fd6'), line: rgb('#9aa1a8'), glass: rgb('#0b0f14'), frame: rgb('#b9bec3') };
const mixTo = (a, b, t) => { for (let i = 0; i < 3; i += 1) a[i] = lerp(a[i], b[i], t); };
/** Signed distance to a rounded box. */
const boxed = (x, y, hx, hy, r) => { const qx = Math.abs(x) - hx + r; const qy = Math.abs(y) - hy + r; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r; };
const polygon = (px, py, pts) => { // signed distance, negative inside
  let d = Infinity; let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const [ax, ay] = pts[j]; const [bx, by] = pts[i]; const ex = bx - ax; const ey = by - ay;
    const t = clamp(((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey), 0, 1);
    d = Math.min(d, Math.hypot(px - ax - t * ex, py - ay - t * ey));
    if ((by > py) !== (ay > py) && px < ((ax - bx) * (py - by)) / (ay - by) + bx) c = !c;
  }
  return c ? -d : d;
};
const SWEEP = curve([1.0, 2.5, 4.5, 6.5, 8.5, 10.2, 11.6, 12.8, 14], [0.7, 0.98, 1.17, 1.28, 1.42, 1.68, 2.08, 2.62, 3.2]);
const WINDOWS = [5.45, 6.17, 6.89, 7.61, 8.33, 9.05];
const FRONT = [[0.045, 2.2], [0.35, 2.235], [0.6, 2.36], [0.665, 2.52], [0.6, 2.86], [0.42, 3.06], [0.045, 3.13]];
const SIDE = [[2.5, 2.0], [3.02, 1.97], [3.72, 2.03], [3.76, 2.14], [3.68, 2.33], [3.3, 2.4], [3.02, 2.33]];
function hullPicture(w, h) {
  const colour = new Uint8Array(w * h * 3); const gloss = new Uint8Array(w * h * 3);
  const c = [0, 0, 0];
  for (let i = 0; i < w; i += 1) {
    const d = ((i + 0.5) / w) * LENGTH; const px = LENGTH / w;
    for (let j = 0; j < h; j += 1) {
      const a = ((j + 0.5) / h) * TAU - Math.PI / 2;
      const [x, z] = skin(d, a); const ax = Math.abs(x);
      const e = Math.max(px, (TAU * 0.95) / h) * 0.75; // half a texel, for a soft edge
      const cover = (dist) => 1 - smooth(-e, e, dist);
      c[0] = PAINT.white[0]; c[1] = PAINT.white[1]; c[2] = PAINT.white[2];
      let rough = 0.38;
      const over = z - SWEEP(d);
      mixTo(c, PAINT.sky, cover(Math.abs(over - 0.1) - 0.032 * smooth(1.3, 4, d)));
      mixTo(c, PAINT.navy, cover(over));
      // Joints between the plates, a door each side of what they are.
      const joint = (dist, k = 0.5) => mixTo(c, PAINT.line, k * cover(Math.abs(dist) - 0.004));
      for (const at of [0.95, 1.95, 4.02, 9.75, 11.05, 12.35, 13.7]) joint(d - at, 0.4);
      if (z > 2.3) joint(ax - 0.62, 0.25);
      if (d < 1.95) mixTo(c, [205, 209, 212], 0.0);
      if (x < 0) {
        joint(boxed(d - 4.5, z - 1.86, 0.31, 0.72, 0.09), 0.95); // the airstair
        mixTo(c, [70, 76, 84], cover(boxed(d - 4.72, z - 1.72, 0.05, 0.018, 0.01)));
        joint(boxed(d - 7.97, z - 1.78, 0.62, 0.72, 0.09), 0.95); // the freight door
      } else joint(boxed(d - 7.61, z - 2.13, 0.26, 0.38, 0.09), 0.95); // the exit over the wing
      let glass = 0;
      for (const at of WINDOWS) {
        const q = boxed(d - at, z - 2.2, 0.135, 0.185, 0.1);
        mixTo(c, PAINT.frame, 0.8 * cover(q - 0.024));
        glass = Math.max(glass, cover(q));
      }
      if (d > 2 && d < 4 && z > MID(d)) {
        const front = polygon(ax, d, FRONT); const beside = ax > 0.45 ? polygon(d, z, SIDE) : 1;
        const q = Math.min(front, beside);
        mixTo(c, [52, 58, 66], cover(q - 0.03));
        glass = Math.max(glass, cover(q));
      }
      if (glass) {
        // Darker low down, a little sky at the top: a cabin seen from outside.
        const lift = smooth(2.0, 2.5, z) * 20;
        mixTo(c, [PAINT.glass[0] + lift * 0.7, PAINT.glass[1] + lift * 0.9, PAINT.glass[2] + lift * 1.2], glass);
        rough = lerp(rough, 0.06, glass);
      }
      // Soot and shade: under the belly, and where the wing meets the hull.
      const shade = 1 - 0.1 * smooth(1.0, 0.7, z) - 0.16 * Math.exp(-(((d - 7.9) / 1.9) ** 2)) * Math.exp(-(((z - 1.2) / 0.16) ** 2));
      const k = (j * w + i) * 3;
      for (let n = 0; n < 3; n += 1) colour[k + n] = clamp(Math.round(c[n] * shade), 0, 255);
      gloss[k] = 255; gloss[k + 1] = Math.round(rough * 255); gloss[k + 2] = 0;
    }
  }
  return [png(w, h, colour), png(w, h, gloss)];
}
// "OG-24": letters of straight and round strokes, in a box 1 high.
const arc = (cx, cy, rx, ry, a0, a1, n = 14) => Array.from({ length: n + 1 }, (_, k) => { const a = lerp(a0, a1, k / n) * TAU; return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
const LETTERS = {
  O: [0.62, [arc(0.31, 0.5, 0.23, 0.42, 0, 1, 28)]],
  G: [0.64, [[...arc(0.31, 0.5, 0.23, 0.42, 0.11, 0.87, 24), [0.54, 0.22], [0.54, 0.47], [0.33, 0.47]]]],
  '-': [0.42, [[[0.08, 0.5], [0.34, 0.5]]]],
  2: [0.58, [[...arc(0.29, 0.68, 0.2, 0.24, 0.45, -0.09, 12), [0.09, 0.08], [0.5, 0.08]]]],
  4: [0.6, [[[0.42, 0.08], [0.42, 0.92], [0.08, 0.32], [0.55, 0.32]]]],
};
function cowlPicture(w, h) {
  const colour = new Uint8Array(w * h * 3); const c = [0, 0, 0];
  const strokes = []; let at = 0;
  for (const ch of 'OG-24') { const [wide, lines] = LETTERS[ch]; for (const l of lines) for (let k = 0; k + 1 < l.length; k += 1) strokes.push([l[k][0] + at, l[k][1], l[k + 1][0] + at, l[k + 1][1]]); at += wide; }
  const size = 0.3;
  for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) {
    // Metres from the middle, as someone standing beside it sees it.
    const x = ((i + 0.5) / w - 0.5) * 2.9; const y = (0.5 - (j + 0.5) / h) * 1.16;
    c[0] = PAINT.white[0]; c[1] = PAINT.white[1]; c[2] = PAINT.white[2];
    let q = Infinity;
    const u = x / size + at / 2; const v = y / size + 0.5;
    if (Math.abs(x) < 0.7 && Math.abs(y) < 0.25) for (const [ax, ay, bx, by] of strokes) {
      const ex = bx - ax; const ey = by - ay; const t = clamp(((u - ax) * ex + (v - ay) * ey) / (ex * ex + ey * ey || 1), 0, 1);
      q = Math.min(q, Math.hypot(u - ax - t * ex, v - ay - t * ey));
    }
    const soft = 0.0022;
    mixTo(c, PAINT.navy, 1 - smooth(-soft, soft, q * size - 0.024));
    mixTo(c, PAINT.line, 0.5 * (1 - smooth(0.002, 0.005, Math.abs(y + 0.36))));
    const k = (j * w + i) * 3; const shade = 1 - 0.1 * smooth(-0.1, -0.55, y);
    for (let n = 0; n < 3; n += 1) colour[k + n] = clamp(Math.round(c[n] * shade), 0, 255);
  }
  return png(w, h, colour);
}

// ---- glb -----------------------------------------------------------------
const MATERIALS = {
  hull: { map: 0, gloss: 1, coat: true }, cowl: { map: 2, rough: 0.38, coat: true },
  skin: ['#e9ebec', 0, 0.3], skin2: ['#e9ebec', 0, 0.35], navy: ['#14294a', 0, 0.38, true],
  metal: ['#a3a8ad', 0.85, 0.35], chrome: ['#d9dcdf', 1, 0.12], gear: ['#c9cdd0', 0.1, 0.45], rim: ['#b4b9bd', 0.3, 0.45],
  hot: ['#4d453f', 0.8, 0.5], dark: ['#0c0d0f', 0, 0.85], tyre: ['#1a1b1d', 0, 0.9], blade: ['#5d636a', 0.8, 0.35], spinner: ['#24282d', 0.3, 0.4],
  red: ['#c81d18', 0, 0.2], green: ['#0f9d4c', 0, 0.2], lamp: ['#f4f4ee', 0, 0.2],
};
const pad = (b, fill = 0) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4), fill)]) : b);
const chunk = (data, type) => { const h = Buffer.alloc(8); h.writeUInt32LE(data.length, 0); h.writeUInt32LE(type, 4); return Buffer.concat([h, data]); };
function glb(pictures) {
  const names = Object.keys(MATERIALS);
  const bufs = []; const views = []; const accessors = []; let at = 0;
  const raw = (data, target) => { const b = pad(data); views.push({ buffer: 0, byteOffset: at, byteLength: data.length, ...(target && { target }) }); bufs.push(b); at += b.length; return views.length - 1; };
  const add = (arr, target, type, componentType, bounds, extra) => {
    accessors.push({ bufferView: raw(Buffer.from(arr.buffer), target), componentType, count: arr.length / { VEC3: 3, VEC2: 2, SCALAR: 1 }[type], type, ...bounds, ...extra });
    return accessors.length - 1;
  };
  const list = Object.entries(nodes); const meshes = []; const out = [];
  // Neighbours share a corner where paint, slope and place are the same.
  const weld = (m) => {
    const seen = new Map(); const w = { p: [], n: [], t: [], i: [] };
    for (const k of m.i) {
      const v = [...m.p.slice(k * 3, k * 3 + 3), ...m.n.slice(k * 3, k * 3 + 3), ...m.t.slice(k * 2, k * 2 + 2)];
      const key = v.map((x) => Math.round(x * 2e4)).join();
      let at0 = seen.get(key);
      if (at0 === undefined) { at0 = w.p.length / 3; seen.set(key, at0); w.p.push(...v.slice(0, 3)); w.n.push(...v.slice(3, 6)); w.t.push(...v.slice(6)); }
      w.i.push(at0);
    }
    return w;
  };
  for (const [name, one] of list) {
    meshes.push({ name, primitives: Object.entries(one.meshes).map(([mat, loose]) => {
      const m = weld(loose);
      const p = Float32Array.from(m.p); const lo = [9e9, 9e9, 9e9]; const hi = [-9e9, -9e9, -9e9];
      p.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); });
      const { map } = MATERIALS[mat];
      return {
        attributes: { POSITION: add(p, 34962, 'VEC3', 5126, { min: lo, max: hi }), NORMAL: add(Float32Array.from(m.n), 34962, 'VEC3', 5126), ...(map !== undefined && { TEXCOORD_0: add(Float32Array.from(m.t), 34962, 'VEC2', 5126) }) },
        indices: add(m.p.length / 3 > 65535 ? Uint32Array.from(m.i) : Uint16Array.from(m.i), 34963, 'SCALAR', m.p.length / 3 > 65535 ? 5125 : 5123), material: names.indexOf(mat),
      };
    }) });
    const [x, y, z] = one.axes;
    out.push({ name, mesh: meshes.length - 1, matrix: [...x, 0, ...y, 0, ...z, 0, ...one.at, 1] });
  }
  const images = pictures.map((data) => ({ bufferView: raw(data), mimeType: 'image/png' }));
  const coat = { KHR_materials_clearcoat: { clearcoatFactor: 0.25, clearcoatRoughnessFactor: 0.12 } };
  const materials = names.map((name) => {
    const m = MATERIALS[name];
    if (!Array.isArray(m)) return { name, pbrMetallicRoughness: { baseColorTexture: { index: m.map }, metallicFactor: m.gloss ? 1 : 0, roughnessFactor: m.rough ?? 1, ...(m.gloss && { metallicRoughnessTexture: { index: m.gloss } }) }, ...(m.coat && { extensions: coat }) };
    const [hex, metal, rough, shiny] = m;
    return { name, doubleSided: ['blade', 'skin2', 'dark', 'metal'].includes(name), pbrMetallicRoughness: { baseColorFactor: [...linear(hex), 1], metallicFactor: metal, roughnessFactor: rough }, ...(shiny && { extensions: coat }) };
  });
  const bin = Buffer.concat(bufs);
  const json = pad(Buffer.from(JSON.stringify({
    asset: { version: '2.0', generator: 'opengeo-sim build-pc24' }, extensionsUsed: ['KHR_materials_clearcoat'], scene: 0, scenes: [{ nodes: out.map((_, i) => i) }],
    nodes: out, meshes, materials, accessors, bufferViews: views, images, samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
    textures: images.map((_, i) => ({ source: i, sampler: 0 })), buffers: [{ byteLength: bin.length }],
  })), 0x20);
  const a = chunk(json, 0x4e4f534a); const b = chunk(bin, 0x004e4942);
  const head = Buffer.alloc(12); head.write('glTF', 0, 'ascii'); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + a.length + b.length, 8);
  return Buffer.concat([head, a, b]);
}
/**
 * What the aeroplane keeps the sun off, seen from straight above: grey, soft
 * at the edges, 20 m square with the nose up. aircraft.js lays it on the
 * ground where the sun puts it.
 */
function shadowPicture(n, metres) {
  let a = new Float32Array(n * n);
  for (const one of Object.values(nodes)) for (const m of Object.values(one.meshes)) for (let i = 0; i < m.i.length; i += 3) {
    const [p, q, r] = [0, 1, 2].map((k) => {
      const v = m.p.slice(m.i[i + k] * 3, m.i[i + k] * 3 + 3);
      const w = [0, 1].map((e) => one.at[e] + one.axes.reduce((sum, ax, j) => sum + ax[e] * v[j], 0));
      return [(w[0] / metres + 0.5) * n, (0.5 - w[1] / metres) * n];
    });
    const area = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    if (Math.abs(area) < 1e-9) continue;
    for (let y = Math.floor(Math.min(p[1], q[1], r[1])); y <= Math.max(p[1], q[1], r[1]); y += 1) for (let x = Math.floor(Math.min(p[0], q[0], r[0])); x <= Math.max(p[0], q[0], r[0]); x += 1) {
      const e = (u, v) => ((v[0] - u[0]) * (y + 0.5 - u[1]) - (v[1] - u[1]) * (x + 0.5 - u[0])) / area;
      if (e(p, q) >= -0.001 && e(q, r) >= -0.001 && e(r, p) >= -0.001) a[y * n + x] = 1;
    }
  }
  for (let pass = 0; pass < 2; pass += 1) for (const step of [1, n]) { // blurred by about ten centimetres
    const b = new Float32Array(n * n);
    for (let k = 3 * n; k < n * n - 3 * n; k += 1) b[k] = (a[k - 2 * step] + a[k - step] + a[k] + a[k + step] + a[k + 2 * step]) / 5;
    a = b;
  }
  return png(n, n, Uint8Array.from({ length: n * n * 3 }, (_, k) => Math.round(a[Math.floor(k / 3)] * 255)));
}
const pictures = [...hullPicture(4096, 2048), cowlPicture(1024, 410)];
const file = glb(pictures);
await mkdir('public/fly/own', { recursive: true });
await writeFile('public/fly/own/pc24.glb', file);
await writeFile('public/fly/own/pc24-shadow.png', shadowPicture(512, 20));
const triangles = Object.values(nodes).flatMap((n) => Object.values(n.meshes)).reduce((n, m) => n + m.i.length / 3, 0);
console.log(`${triangles} triangles, ${Object.keys(nodes).length} nodes, ${Math.round(file.length / 1024)} kB (pictures ${pictures.map((p) => Math.round(p.length / 1024)).join(', ')} kB)`);
