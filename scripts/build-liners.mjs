#!/usr/bin/env node
// The airliners on the apron, near enough to be looked at.
//
//   npm run build:liners
//
// airliner.glb is a hundred flat triangles, which is what an aeroplane three
// miles away needs. One that taxis past the window needs a round fuselage,
// windows, engines you can see into and wheels. Still written rather than
// downloaded, for the licence reasons in build-traffic-model.mjs; the shape
// is a generic single-aisle twin of 37 metres and the paint is nobody's.
//
// One file per colour scheme, because a tint on the entity would colour the
// windows and the tyres too. The gear is its own node, so that it can go up.
//
// At the end the same tools make the propeller airliner, public/fly/props/: a
// high wing, two turboprops and a T-tail, 27 metres each way. One flight in
// nine is flown by one, and at three airline fields in ten most of them are.
import { mkdir, writeFile } from 'node:fs/promises';

const L = 37.6;
const R = 1.98;
let NOSE = L / 2;
const mats = {
  skin: [0.93, 0.94, 0.95, 0.1, 0.32], belly: [0.62, 0.65, 0.68, 0.2, 0.4],
  glass: [0.02, 0.025, 0.035, 0.3, 0.12], metal: [0.62, 0.63, 0.66, 0.85, 0.3],
  dark: [0.03, 0.03, 0.035, 0.2, 0.7], tyre: [0.025, 0.025, 0.028, 0, 0.9],
  paint: null, paint2: null, shade: [1, 1, 1, 0, 1],
};
const SCHEMES = [
  ['#0b2a66', '#0b2a66'], ['#c4122e', '#c4122e'], ['#0098d8', '#00467f'], ['#f26a1b', '#f26a1b'],
  ['#0a6b3d', '#c9a227'], ['#1c1c22', '#8a8f98'], ['#ffd200', '#0a3a82'], ['#5b2a86', '#d8d8de'],
];
const linear = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);

let parts = { body: {}, gear: {}, shade: {} };
let into = 'body';
const mesh = (mat) => (parts[into][mat] ??= { p: [], n: [], i: [] });
const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const sub = (a, b) => a.map((v, i) => v - b[i]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** A smooth surface through a grid of points; `mat(row, col)` picks the paint. */
function grid(rows, mat, closed = true) {
  const h = rows.length; const w = rows[0].length;
  const at = (r, c) => rows[Math.max(0, Math.min(h - 1, r))][closed ? (c + w) % w : Math.max(0, Math.min(w - 1, c))];
  const normal = (r, c) => norm(cross(sub(at(r, c + 1), at(r, c - 1)), sub(at(r + 1, c), at(r - 1, c))));
  for (let r = 0; r + 1 < h; r += 1) for (let c = 0; c < (closed ? w : w - 1); c += 1) {
    const m = mesh(typeof mat === 'string' ? mat : mat(r, c));
    const first = m.p.length / 3;
    for (const [a, b] of [[r, c], [r, c + 1], [r + 1, c + 1], [r + 1, c]]) {
      m.p.push(...at(a, b)); m.n.push(...normal(a, b));
    }
    m.i.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
}
function flat(mat, points, n) {
  const m = mesh(mat); const first = m.p.length / 3;
  const nn = n ?? norm(cross(sub(points[1], points[0]), sub(points[2], points[0])));
  points.forEach((p) => { m.p.push(...p); m.n.push(...nn); });
  for (let k = 1; k + 1 < points.length; k += 1) m.i.push(first, first + k, first + k + 1);
}

// ---- fuselage -----------------------------------------------------------
const SIDES = 36;
let shape = (d) => { // d metres from the nose: radius and how high the axis sits
  if (d < 6) { const t = d / 6; return [R * Math.sqrt(1 - (1 - t) ** 2.15) + 0.02, -0.42 * (1 - t) ** 1.7]; }
  if (d < 24.5) return [R, 0];
  const t = (d - 24.5) / (L - 24.5);
  return [R * (1 - t ** 1.55) + 0.24 * t, 1.25 * t ** 1.35];
};
const stations = [0, 0.12, 0.35, 0.7, 1.2, 1.8, 2.5, 3.3, 4.2, 5.2, 6, 8, 11, 14, 17, 20, 23, 24.5, 26, 27.5, 29, 30.5, 32, 33.5, 35, 36.3, 37.2, L];
grid(stations.map((d) => {
  const [r, up] = shape(d);
  return Array.from({ length: SIDES }, (_, k) => {
    const a = (k / SIDES) * Math.PI * 2;
    return [Math.cos(a) * r, Math.sin(a) * r * 1.03 + up, NOSE - d];
  });
}), (r, c) => {
  const a = ((c + 0.5) / SIDES) * 360;
  if (stations[r] >= 30.5) return 'paint';
  return a > 222 && a < 318 ? 'belly' : 'skin';
});
/** A patch of glass lying on the hull. */
const onHull = (d, angle, out = 0.012) => {
  const [r, up] = shape(d); const a = angle * Math.PI / 180;
  return [Math.cos(a) * (r + out), Math.sin(a) * (r * 1.03 + out) + up, NOSE - d];
};
for (const side of [0, 1]) {
  const f = (a) => (side ? 180 - a : a);
  for (let d = 5.7; d < 30; d += 0.533) {
    if (Math.abs(d - 15.6) < 0.3) continue;
    const w = 0.115;
    const q = [onHull(d - w, f(11)), onHull(d + w, f(11)), onHull(d + w, f(20)), onHull(d - w, f(20))];
    flat('glass', side ? q : q.reverse(), [side ? -1 : 1, 0.2, 0]);
  }
  for (const [a0, a1, d0, d1, d2, d3] of [[52, 88, 1.72, 1.62, 2.42, 2.55], [24, 49, 1.95, 1.75, 2.55, 2.75], [21, 42, 2.85, 2.62, 3.25, 3.35]]) {
    const q = [onHull(d0, f(a0), 0.02), onHull(d1, f(a1), 0.02), onHull(d2, f(a1), 0.02), onHull(d3, f(a0), 0.02)];
    flat('glass', side ? q : q.reverse(), norm([side ? -0.6 : 0.6, 0.6, 0.6]));
  }
  // Doors: a line round them is all you see.
  for (const d of [4.7, 30.4]) for (const [a0, a1, x0, x1] of [[-12, 34, 0, 0.05], [-12, 34, 0.8, 0.85], [32, 34, 0, 0.85], [-12, -10, 0, 0.85]]) {
    const q = [onHull(d + x0, f(a0)), onHull(d + x1, f(a0)), onHull(d + x1, f(a1)), onHull(d + x0, f(a1))];
    flat('belly', side ? q : q.reverse(), [side ? -1 : 1, 0.2, 0]);
  }
}

// ---- wings and tail -----------------------------------------------------
const foil = [[0, 0], [0.02, 0.035], [0.08, 0.062], [0.22, 0.078], [0.42, 0.07], [0.68, 0.042], [1, 0.002], [0.68, -0.018], [0.42, -0.036], [0.22, -0.042], [0.08, -0.034], [0.02, -0.02]];
/** Sections: leading edge x,y,z, chord, thickness, and which way is thick. */
function wing(sections, mat, upright = false) {
  const rows = sections.map(([x, y, z, chord, thick = 1]) => foil.map(([c, t]) => (upright
    ? [x + t * chord * thick, y, z - c * chord] : [x, y + t * chord * thick, z - c * chord])));
  const flip = upright || sections[1][0] > sections[0][0];
  grid(flip ? rows.map((r) => [...r].reverse()) : rows, mat);
  const tip = rows[rows.length - 1];
  flat(typeof mat === 'string' ? mat : 'skin', tip, upright ? [0, 1, 0] : [Math.sign(sections[1][0]), 0, 0]);
}
for (const s of [1, -1]) {
  wing([[s * 1.2, -1.15, 5.6, 7.0, 1.25], [s * 6.4, -0.72, 2.45, 3.95, 1.1], [s * 12, -0.22, -0.55, 2.75], [s * 16.6, 0.2, -3.05, 1.65]], 'metal');
  wing([[s * 16.6, 0.2, -3.05, 1.65], [s * 17.1, 0.55, -3.5, 1.35], [s * 17.4, 1.35, -4.1, 1.0], [s * 17.6, 2.5, -4.9, 0.55]], 'paint2');
  wing([[s * 0.4, 1.2, -13.1, 3.6], [s * 6.2, 1.75, -16.6, 1.35]], 'skin');
  // Flap track fairings.
  for (const x of [4.2, 8.6, 12.2]) {
    const z = 0.1 - (x - 4.2) * 0.43; const y = -1.15 + x * 0.075;
    grid([0, 0.15, 0.5, 0.85, 1].map((t) => Array.from({ length: 8 }, (_, k) => {
      const a = (k / 8) * Math.PI * 2; const r = 0.2 * Math.sin(Math.PI * (0.06 + 0.88 * t));
      return [s * x + Math.cos(a) * r, y - 0.1 + Math.sin(a) * r * 1.5, z - t * 3];
    })), 'skin');
  }
  // Engine: cowl, lip, fan you can see into, core and cone.
  const ex = s * 5.75; const ey = -2.2; const ez = 5.9;
  const tube = (list, mat) => grid(list.map(([z, r]) => Array.from({ length: 24 }, (_, k) => {
    const a = (k / 24) * Math.PI * 2; return [ex + Math.cos(a) * r, ey + Math.sin(a) * r, ez - z];
  })), mat);
  tube([[0.18, 0.93], [0, 1.0], [0.12, 1.08]], 'metal');
  tube([[0.12, 1.08], [0.7, 1.19], [1.7, 1.2], [2.7, 1.08], [3.4, 0.92]], 'paint2');
  tube([[0.95, 0.9], [0.18, 0.93]], 'metal');
  tube([[0.95, 0.02], [0.95, 0.9]], 'dark');
  tube([[0.45, 0.01], [0.7, 0.2], [0.95, 0.3]], 'metal');
  tube([[3.4, 0.92], [3.35, 0.62], [4.3, 0.44], [4.9, 0.06]], 'metal');
  wing([[ex, ey + 1.0, ez - 1.0, 4.6, 0.6], [ex, ey + 1.62, ez - 2.6, 4.2, 0.6]], 'skin', true);
}
wing([[0, 1.6, -9.2, 7.4, 0.75], [0, 3.1, -11.7, 5.4, 0.8], [0, 8.1, -15.9, 2.4, 0.8]], 'paint', true);

// ---- wheels -------------------------------------------------------------
into = 'gear';
const wheel = (x, y, z, r, w) => {
  const rim = (rr, xx) => Array.from({ length: 18 }, (_, k) => { const a = (k / 18) * Math.PI * 2; return [xx, y + Math.sin(a) * rr, z + Math.cos(a) * rr]; });
  grid([rim(r * 0.5, x - w / 2), rim(r * 0.94, x - w / 2), rim(r, x - w / 4), rim(r, x + w / 4), rim(r * 0.94, x + w / 2), rim(r * 0.5, x + w / 2)], 'tyre');
  for (const e of [-1, 1]) flat('metal', e < 0 ? rim(r * 0.5, x - w / 2) : rim(r * 0.5, x + w / 2).reverse(), [e, 0, 0]);
};
const strut = (x, y0, y1, z, r) => grid([y0, y1].map((y) => Array.from({ length: 10 }, (_, k) => { const a = (k / 10) * Math.PI * 2; return [x + Math.cos(a) * r, y, z - Math.sin(a) * r]; })), 'metal');
export const WHEELS_Y = -3.95;
for (const s of [1, -1]) {
  strut(s * 3.8, WHEELS_Y + 0.58, -0.9, -1.0, 0.13);
  wheel(s * 3.8 - 0.46, WHEELS_Y + 0.58, -1.0, 0.58, 0.4);
  wheel(s * 3.8 + 0.46, WHEELS_Y + 0.58, -1.0, 0.58, 0.4);
  wheel(s * 0.25, WHEELS_Y + 0.38, 13.6, 0.38, 0.22);
}
strut(0, WHEELS_Y + 0.38, -1.7, 13.6, 0.09);

// ---- the shadow it stands in ---------------------------------------------
// An aeroplane with nothing under it floats, however well its wheels are
// placed. Soft at the edges by vertex colour; hidden again in the air.
into = 'shade';
const soft = (outline, centre, wheels = WHEELS_Y) => {
  const m = mesh('shade'); m.c ??= [];
  const first = m.p.length / 3; const y = wheels + 0.14;
  const ring = (k, a) => outline.forEach(([x, z]) => { m.p.push(centre[0] + (x - centre[0]) * k, y, centre[1] + (z - centre[1]) * k); m.n.push(0, 1, 0); m.c.push(0, 0, 0, a); });
  m.p.push(centre[0], y, centre[1]); m.n.push(0, 1, 0); m.c.push(0, 0, 0, 0.5);
  ring(0.62, 0.42); ring(1.16, 0);
  const n = outline.length;
  for (let k = 0; k < n; k += 1) {
    const a = first + 1 + k; const b = first + 1 + ((k + 1) % n);
    m.i.push(first, a, b, a, a + n, b + n, a, b + n, b);
  }
};
const oval = (cx, cz, rx, rz) => Array.from({ length: 24 }, (_, k) => [cx + Math.cos((k / 12) * Math.PI) * rx, cz + Math.sin((k / 12) * Math.PI) * rz]);
soft(oval(0, 0, 2.7, 18.5), [0, 0]);
for (const s of [1, -1]) {
  soft([[s * 1.5, 5], [s * 8, 2], [s * 17.5, -3.4], [s * 17.5, -5.2], [s * 8, -3], [s * 1.5, -2.5]], [s * 7, -0.4]);
  soft([[s * 0.4, -13], [s * 6.3, -16.6], [s * 6.3, -18.2], [s * 0.4, -17]], [s * 2.6, -16.2]);
}

// ---- glb ----------------------------------------------------------------
const pad = (b, fill = 0) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4), fill)]) : b);
const chunk = (data, type) => { const h = Buffer.alloc(8); h.writeUInt32LE(data.length, 0); h.writeUInt32LE(type, 4); return Buffer.concat([h, data]); };
function glb([one, two], parts) {
  const names = Object.keys(mats);
  const bufs = []; const views = []; const accessors = []; let at = 0;
  const add = (arr, target, type, componentType, bounds) => {
    const b = pad(Buffer.from(arr.buffer)); views.push({ buffer: 0, byteOffset: at, byteLength: arr.byteLength, target });
    bufs.push(b); at += b.length;
    accessors.push({ bufferView: views.length - 1, componentType, count: arr.length / ({ VEC3: 3, VEC4: 4 }[type] ?? 1), type, ...bounds });
    return accessors.length - 1;
  };
  const nodes = Object.keys(parts);
  const meshes = nodes.map((key) => ({ name: key, primitives: Object.entries(parts[key]).map(([mat, m]) => {
    // Half a turn about the vertical: glTF's forward is -Z.
    const turn = (list) => Float32Array.from(list, (v, i) => (i % 3 === 1 ? v : -v));
    const p = turn(m.p); const lo = [9e9, 9e9, 9e9]; const hi = [-9e9, -9e9, -9e9];
    p.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); });
    return {
      attributes: { POSITION: add(p, 34962, 'VEC3', 5126, { min: lo, max: hi }), NORMAL: add(turn(m.n), 34962, 'VEC3', 5126), ...(m.c && { COLOR_0: add(Float32Array.from(m.c), 34962, 'VEC4', 5126) }) },
      indices: add(Uint16Array.from(m.i), 34963, 'SCALAR', 5123), material: names.indexOf(mat),
    };
  }) }));
  const materials = names.map((name) => {
    const [r, g, b, metal, rough] = mats[name] ?? [...linear(name === 'paint' ? one : two), 0.1, 0.3];
    return { name, doubleSided: true, ...(name === 'shade' && { alphaMode: 'BLEND', extensions: { KHR_materials_unlit: {} } }), pbrMetallicRoughness: { baseColorFactor: [r, g, b, 1], metallicFactor: metal, roughnessFactor: rough } };
  });
  const bin = Buffer.concat(bufs);
  const json = pad(Buffer.from(JSON.stringify({
    extensionsUsed: ['KHR_materials_unlit'], asset: { version: '2.0', generator: 'opengeo-sim build-liners' }, scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes: nodes.map((name, i) => ({ mesh: i, name })), meshes, materials, accessors, bufferViews: views,
    buffers: [{ byteLength: bin.length }],
  })), 0x20);
  const a = chunk(json, 0x4e4f534a); const b = chunk(bin, 0x004e4942);
  const head = Buffer.alloc(12); head.write('glTF', 0, 'ascii'); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + a.length + b.length, 8);
  return Buffer.concat([head, a, b]);
}
async function write(folder, schemes, made) {
  await mkdir(folder, { recursive: true });
  let bytes = 0;
  for (const [i, scheme] of schemes.entries()) {
    const file = glb(scheme, made); bytes = file.length;
    await writeFile(`${folder}/${i}.glb`, file);
  }
  const triangles = Object.values(made).flatMap(Object.values).reduce((n, m) => n + m.i.length / 3, 0);
  console.log(`${folder}: ${schemes.length} kleurstellingen, ${triangles} driehoeken, ${Math.round(bytes / 1024)} kB per stuk`);
}
await write('public/fly/liners', SCHEMES, parts);

// ---- the propeller airliner ----------------------------------------------
// The proportions of a 70-seat regional turboprop: 27.2 m long, 27 m across,
// 7.7 m high on short legs. src/fly/airframes.js scales it to the others and
// knows its span and its wheels. Two nodes more than a jet: `still`, the
// blades as they stand, and `spin`, the disc they are when they turn.
parts = { body: {}, gear: {}, shade: {}, still: {}, spin: {} };
into = 'body';
const PL = 27.2; const PR = 1.4;
NOSE = PL / 2;
shape = (d) => {
  if (d < 4) { const t = d / 4; return [PR * Math.sqrt(1 - (1 - t) ** 2.2) + 0.02, -0.38 * (1 - t) ** 1.6]; }
  if (d < 17.5) return [PR, 0];
  const t = (d - 17.5) / (PL - 17.5);
  return [PR * (1 - t ** 1.5) + 0.14 * t, 0.95 * t ** 1.3];
};
const along = [0, 0.1, 0.3, 0.6, 1, 1.5, 2.1, 2.8, 3.4, 4, 7, 10, 13, 16, 17.5, 19, 20.5, 22, 23.5, 25, 26.3, PL];
grid(along.map((d) => {
  const [r, up] = shape(d);
  return Array.from({ length: 28 }, (_, k) => { const a = (k / 28) * Math.PI * 2; return [Math.cos(a) * r, Math.sin(a) * r + up, NOSE - d]; });
}), (r, c) => {
  const a = ((c + 0.5) / 28) * 360;
  if (along[r] >= 22) return 'paint';
  return a > 222 && a < 318 ? 'belly' : 'skin';
});
for (const side of [0, 1]) {
  const f = (a) => (side ? 180 - a : a);
  const pane = (d0, d1, a0, a1) => {
    const q = [onHull(d0, f(a0)), onHull(d1, f(a0)), onHull(d1, f(a1)), onHull(d0, f(a1))];
    flat('glass', side ? q.reverse() : q, [side ? -1 : 1, 0.2, 0]);
  };
  for (let d = 5.6; d < 20; d += 0.78) pane(d - 0.13, d + 0.13, 8, 22);
  pane(1.95, 2.6, 26, 52);
  const w = [onHull(1.3, f(54), 0.02), onHull(1.85, f(30), 0.02), onHull(2.1, f(54), 0.02), onHull(1.95, f(88), 0.02), onHull(1.25, f(88), 0.02)];
  flat('glass', side ? w.reverse() : w, norm([side ? -0.4 : 0.4, 0.6, 0.7]));
}
const WING = 1.32; // the wing lies across the top of the fuselage
const HUB = { x: 4.05, y: 1.0, z: 5.0, r: 1.96 };
for (const s of [1, -1]) {
  wing([[0, WING, 2.3, 2.6, 1.3], [s * 4.9, WING, 2.3, 2.6, 1.3], [s * 13.3, WING + 0.22, 1.75, 1.55, 1.2]], 'skin');
  wing([[s * 13.3, WING + 0.22, 1.75, 1.55, 1.2], [s * 13.52, WING + 0.24, 1.45, 1.0, 1]], 'paint2');
  wing([[0, 5.45, -10.9, 1.95], [s * 3.65, 5.45, -11.35, 1.15]], 'skin');
  // Nacelle, deeper than it is wide, and the intake under the spinner.
  const x = s * HUB.x;
  const tube = (list, mat, n = 20) => grid(list.map(([z, w, h, y]) => Array.from({ length: n }, (_, k) => {
    const a = (k / n) * Math.PI * 2; return [x + Math.cos(a) * w, y + Math.sin(a) * h, z];
  })), mat);
  tube([[HUB.z + 0.5, 0.02, 0.02, HUB.y], [HUB.z + 0.36, 0.17, 0.17, HUB.y], [HUB.z + 0.1, 0.28, 0.28, HUB.y], [HUB.z - 0.15, 0.31, 0.31, HUB.y]], 'metal', 14);
  tube([[HUB.z - 0.15, 0.31, 0.31, HUB.y], [HUB.z - 0.25, 0.42, 0.46, 0.94], [HUB.z - 1.0, 0.54, 0.66, 0.88], [2.2, 0.58, 0.74, 0.88], [0.2, 0.52, 0.62, 0.95], [-1.2, 0.3, 0.32, 1.1], [-1.9, 0.04, 0.05, 1.2]], 'paint2');
  tube([[HUB.z - 0.2, 0.26, 0.1, 0.52], [HUB.z - 0.5, 0.26, 0.1, 0.52]], 'dark', 12);
  tube([[HUB.z - 0.2, 0.01, 0.01, 0.52], [HUB.z - 0.2, 0.26, 0.1, 0.52]], 'dark', 12);
  // The bulge on the fuselage that the main wheels fold into.
  grid([[3.2, 0.03], [2.4, 0.3], [1, 0.48], [-1, 0.48], [-2.4, 0.26], [-3.2, 0.03]].map(([z, r]) => Array.from({ length: 12 }, (_, k) => {
    const a = (k / 12) * Math.PI * 2; return [s * 1.2 + Math.cos(a) * r * 1.15, -0.98 + Math.sin(a) * r, z];
  })), 'belly');
}
wing([[0, 0.9, -7.2, 5.0, 0.7], [0, 2.4, -9.0, 3.5, 0.8], [0, 5.5, -10.75, 2.3, 0.8]], 'paint', true);

for (const s of [1, -1]) {
  const at = (a, r, z = 0) => [s * HUB.x + Math.cos(a) * r, HUB.y + Math.sin(a) * r, HUB.z + z];
  into = 'still';
  for (let k = 0; k < 6; k += 1) {
    const a = (k / 6) * Math.PI * 2 + 0.3;
    flat('dark', [at(a - 0.3, 0.27, -0.04), at(a - 0.14, 0.9, -0.06), at(a - 0.08, HUB.r, -0.02), at(a + 0.08, HUB.r, 0.02), at(a + 0.14, 0.9, 0.06), at(a + 0.3, 0.27, 0.04)], [0, 0, 1]);
  }
  // Turning: a grey haze, thicker towards the middle, with the light rim the
  // painted tips draw. The unlit see-through material the shadow has.
  into = 'spin';
  const m = mesh('shade'); m.c ??= [];
  const rings = [[0.28, 0.05, 0.3], [1.2, 0.06, 0.2], [1.8, 0.08, 0.17], [1.86, 0.75, 0.24], [HUB.r, 0.75, 0.1]];
  const first = m.p.length / 3; const n = 32;
  for (const [r, grey, alpha] of rings) for (let k = 0; k < n; k += 1) {
    m.p.push(...at((k / n) * Math.PI * 2, r)); m.n.push(0, 0, 1); m.c.push(grey, grey, grey, alpha);
  }
  for (let r = 0; r + 1 < rings.length; r += 1) for (let k = 0; k < n; k += 1) {
    const a = first + r * n + k; const b = first + r * n + ((k + 1) % n);
    m.i.push(a, a + n, b + n, a, b + n, b);
  }
}

into = 'gear';
const PROP_WHEELS_Y = -2.15;
for (const s of [1, -1]) {
  strut(s * 1.75, PROP_WHEELS_Y + 0.43, -0.95, 0.3, 0.1);
  wheel(s * 1.75 - 0.21, PROP_WHEELS_Y + 0.43, 0.3, 0.43, 0.24);
  wheel(s * 1.75 + 0.21, PROP_WHEELS_Y + 0.43, 0.3, 0.43, 0.24);
  wheel(s * 0.17, PROP_WHEELS_Y + 0.23, 11.0, 0.23, 0.15);
}
strut(0, PROP_WHEELS_Y + 0.23, -1.0, 11.0, 0.07);

into = 'shade';
soft(oval(0, 0, 1.9, 13.4), [0, 0], PROP_WHEELS_Y);
soft([[-13.4, 1.8], [-4, 2.4], [4, 2.4], [13.4, 1.8], [13.4, 0.2], [4, -0.4], [-4, -0.4], [-13.4, 0.2]], [0, 1], PROP_WHEELS_Y);
soft([[-3.6, -11.3], [3.6, -11.3], [3.6, -12.6], [-3.6, -12.6]], [0, -12], PROP_WHEELS_Y);
await write('public/fly/props', [SCHEMES[0], SCHEMES[1], SCHEMES[2], SCHEMES[4]], parts);
