#!/usr/bin/env node
// The light aircraft on the grass: a high-wing single with its wheels down.
//
//   node scripts/build-light.mjs
//
// A field with no airline is flown from by light aircraft, and they used to be
// drawn as the airliner of build-liners.mjs at 46 %: a seventeen-metre twin
// jet with a row of cabin windows, parked on the grass at a gliding club. This
// is the aeroplane that is really there. Eight metres long, eleven across,
// the wing on top with a strut under it, three fixed wheels and a propeller.
// Written rather than downloaded, like the others, and nobody's paint.
//
// The same three nodes as a liner (body, gear, shade), so that tower.js can
// treat it as one; the gear simply never goes up. The helpers below are the
// ones in build-liners.mjs, which is a script and cannot be imported.
import { mkdir, writeFile } from 'node:fs/promises';

const mats = {
  skin: [0.93, 0.94, 0.95, 0.1, 0.32], belly: [0.62, 0.65, 0.68, 0.2, 0.4],
  glass: [0.02, 0.025, 0.035, 0.3, 0.12], metal: [0.62, 0.63, 0.66, 0.85, 0.3],
  dark: [0.03, 0.03, 0.035, 0.2, 0.7], tyre: [0.025, 0.025, 0.028, 0, 0.9],
  paint: null, paint2: null, shade: [1, 1, 1, 0, 1],
};
const SCHEMES = [['#b3151f', '#b3151f'], ['#1d3f8f', '#1d3f8f'], ['#e0a100', '#2a2a2e'], ['#1f7a4d', '#1f7a4d']];
const linear = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);

const parts = { body: {}, gear: {}, shade: {} };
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
// Metres from the spinner: half width, half height, and how high the middle is.
const L = 8.2;
const NOSE = 3.3;
const SIDES = 20;
const stations = [
  [0, 0.03, 0.03, -0.05], [0.12, 0.13, 0.13, -0.05], [0.3, 0.2, 0.2, -0.05], [0.34, 0.42, 0.36, -0.08], [0.9, 0.52, 0.47, -0.06],
  [1.5, 0.55, 0.52, -0.02], [1.9, 0.56, 0.62, 0.06], [2.4, 0.57, 0.67, 0.1], [3.3, 0.55, 0.66, 0.1], [4.0, 0.47, 0.52, 0.1],
  [5.0, 0.33, 0.36, 0.12], [6.2, 0.2, 0.25, 0.16], [7.4, 0.09, 0.17, 0.22], [L, 0.03, 0.1, 0.26],
];
// A box with the corners off, which is what a cabin is.
const round = (a) => { const c = Math.cos(a); const s = Math.sin(a); const k = (Math.abs(c) ** 3 + Math.abs(s) ** 3) ** (-1 / 3); return [c * k, s * k]; };
grid(stations.map(([d, w, h, up]) => Array.from({ length: SIDES }, (_, k) => {
  const [c, s] = round((k / SIDES) * Math.PI * 2);
  return [c * w, s * h + up, NOSE - d];
})), (r, c) => {
  const a = ((c + 0.5) / SIDES) * 360;
  if (stations[r][0] < 0.3) return 'dark';
  // A stripe down each side, and the paint again on the cowling's underside.
  if ((a > 345 || a < 15 || (a > 165 && a < 195)) && stations[r][0] > 0.34) return 'paint';
  return a > 230 && a < 310 ? 'belly' : 'skin';
});
// The cabin glass: windscreen, two side windows a side, and the one behind.
const hull = (d, a, out = 0.012) => {
  let i = 1; while (i < stations.length - 1 && stations[i][0] < d) i += 1;
  const [d0, w0, h0, u0] = stations[i - 1]; const [d1, w1, h1, u1] = stations[i];
  const t = (d - d0) / (d1 - d0); const [c, s] = round(a * Math.PI / 180);
  return [c * (w0 + (w1 - w0) * t + out), s * (h0 + (h1 - h0) * t + out) + u0 + (u1 - u0) * t, NOSE - d];
};
for (const side of [0, 1]) {
  const f = (a) => (side ? 180 - a : a);
  for (const [d0, d1, a0, a1] of [[2.0, 2.62, 22, 52], [2.7, 3.3, 22, 52], [3.4, 3.95, 26, 50]]) {
    const q = [hull(d0, f(a0)), hull(d1, f(a0)), hull(d1, f(a1)), hull(d0, f(a1))];
    flat('glass', side ? q : q.reverse(), [side ? -1 : 1, 0.25, 0]);
  }
  const w = [hull(1.5, f(58), 0.02), hull(1.95, f(40), 0.02), hull(1.95, f(89), 0.02), hull(1.5, f(89), 0.02)];
  flat('glass', side ? w : w.reverse(), norm([side ? -0.3 : 0.3, 0.6, 0.7]));
}

// ---- wing, strut and tail -----------------------------------------------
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

/** A round bar between two points. */
const bar = (a, b, r, mat = 'metal') => {
  const axis = norm(sub(b, a)); const side = norm(cross(axis, Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])); const other = cross(axis, side);
  grid([a, b].map((p) => Array.from({ length: 8 }, (_, k) => { const t = (k / 8) * Math.PI * 2; return p.map((v, i) => v + (Math.cos(t) * side[i] + Math.sin(t) * other[i]) * r); })), mat);
};
const WING_Y = 0.8;
for (const s of [1, -1]) {
  wing([[s * 0.0, WING_Y, 1.5, 1.63, 1.5], [s * 2.6, WING_Y + 0.05, 1.5, 1.63, 1.5], [s * 5.4, WING_Y + 0.11, 1.32, 1.15, 1.4]], 'skin');
  wing([[s * 5.4, WING_Y + 0.11, 1.32, 1.15, 1.4], [s * 5.52, WING_Y + 0.12, 1.2, 0.9, 1.2]], 'paint');
  bar([s * 0.52, -0.42, 0.85], [s * 2.45, WING_Y + 0.02, 0.9], 0.035);
  wing([[s * 0.05, 0.3, -3.75, 1.2, 0.9], [s * 1.72, 0.32, -4.1, 0.72, 0.9]], 'skin');
}
wing([[0, 0.3, -3.2, 1.75, 0.9], [0, 1.0, -3.95, 1.15, 0.9], [0, 1.85, -4.45, 0.62, 0.9]], 'paint', true);
// The propeller, standing still: two blades.
for (const s of [1, -1]) flat('dark', [[0.03, 0, NOSE - 0.13], [0.09, s * 0.3, NOSE - 0.15], [0.05, s * 0.95, NOSE - 0.14], [-0.05, s * 0.95, NOSE - 0.12], [-0.09, s * 0.3, NOSE - 0.11], [-0.03, 0, NOSE - 0.13]], [0, 0, 1]);

// ---- wheels: fixed, and a leg each --------------------------------------
into = 'gear';
export const WHEELS_Y = -1.25;
const wheel = (x, y, z, r, w) => {
  const rim = (rr, xx) => Array.from({ length: 12 }, (_, k) => { const a = (k / 12) * Math.PI * 2; return [xx, y + Math.sin(a) * rr, z + Math.cos(a) * rr]; });
  grid([rim(r * 0.45, x - w / 2), rim(r * 0.94, x - w / 2), rim(r, x - w / 4), rim(r, x + w / 4), rim(r * 0.94, x + w / 2), rim(r * 0.45, x + w / 2)], 'tyre');
  for (const e of [-1, 1]) flat('metal', e < 0 ? rim(r * 0.45, x - w / 2) : rim(r * 0.45, x + w / 2).reverse(), [e, 0, 0]);
};
for (const s of [1, -1]) {
  wheel(s * 1.22, WHEELS_Y + 0.21, 0.55, 0.21, 0.15);
  bar([s * 0.45, -0.46, 0.6], [s * 1.14, WHEELS_Y + 0.23, 0.55], 0.045, 'skin');
}
wheel(0, WHEELS_Y + 0.18, 2.45, 0.18, 0.13);
bar([0, -0.4, 2.35], [0, WHEELS_Y + 0.2, 2.45], 0.04);

// ---- the shadow it stands in ---------------------------------------------
into = 'shade';
const soft = (outline, centre) => {
  const m = mesh('shade'); m.c ??= [];
  const first = m.p.length / 3; const y = WHEELS_Y + 0.05;
  const ring = (k, a) => outline.forEach(([x, z]) => { m.p.push(centre[0] + (x - centre[0]) * k, y, centre[1] + (z - centre[1]) * k); m.n.push(0, 1, 0); m.c.push(0, 0, 0, a); });
  m.p.push(centre[0], y, centre[1]); m.n.push(0, 1, 0); m.c.push(0, 0, 0, 0.5);
  ring(0.62, 0.42); ring(1.16, 0);
  const n = outline.length;
  for (let k = 0; k < n; k += 1) {
    const a = first + 1 + k; const b = first + 1 + ((k + 1) % n);
    m.i.push(first, a, b, a, a + n, b + n, a, b + n, b);
  }
};
const oval = (cx, cz, rx, rz) => Array.from({ length: 16 }, (_, k) => [cx + Math.cos((k / 8) * Math.PI) * rx, cz + Math.sin((k / 8) * Math.PI) * rz]);
soft(oval(0, NOSE - L / 2, 0.7, L / 2), [0, NOSE - L / 2]);
soft([[-5.5, 1.3], [5.5, 1.3], [5.5, 0.1], [-5.5, 0.1]], [0, 0.7]);
soft([[-1.7, -3.8], [1.7, -3.8], [1.7, -4.8], [-1.7, -4.8]], [0, -4.3]);

// ---- glb ----------------------------------------------------------------
const pad = (b, fill = 0) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4), fill)]) : b);
const chunk = (data, type) => { const h = Buffer.alloc(8); h.writeUInt32LE(data.length, 0); h.writeUInt32LE(type, 4); return Buffer.concat([h, data]); };
function glb([one, two]) {
  const names = Object.keys(mats);
  const bufs = []; const views = []; const accessors = []; let at = 0;
  const add = (arr, target, type, componentType, bounds) => {
    const b = pad(Buffer.from(arr.buffer)); views.push({ buffer: 0, byteOffset: at, byteLength: arr.byteLength, target });
    bufs.push(b); at += b.length;
    accessors.push({ bufferView: views.length - 1, componentType, count: arr.length / ({ VEC3: 3, VEC4: 4 }[type] ?? 1), type, ...bounds });
    return accessors.length - 1;
  };
  const meshes = ['body', 'gear', 'shade'].map((key) => ({ name: key, primitives: Object.entries(parts[key]).map(([mat, m]) => {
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
    extensionsUsed: ['KHR_materials_unlit'], asset: { version: '2.0', generator: 'opengeo-sim build-light' }, scene: 0, scenes: [{ nodes: [0, 1, 2] }],
    nodes: [{ mesh: 0, name: 'body' }, { mesh: 1, name: 'gear' }, { mesh: 2, name: 'shade' }], meshes, materials, accessors, bufferViews: views,
    buffers: [{ byteLength: bin.length }],
  })), 0x20);
  const a = chunk(json, 0x4e4f534a); const b = chunk(bin, 0x004e4942);
  const head = Buffer.alloc(12); head.write('glTF', 0, 'ascii'); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + a.length + b.length, 8);
  return Buffer.concat([head, a, b]);
}
await mkdir('public/fly/light', { recursive: true });
let bytes = 0;
for (const [i, scheme] of SCHEMES.entries()) {
  const file = glb(scheme); bytes = file.length;
  await writeFile(`public/fly/light/${i}.glb`, file);
}
const triangles = Object.values(parts).flatMap(Object.values).reduce((n, m) => n + m.i.length / 3, 0);
console.log(`${SCHEMES.length} kleurstellingen, ${triangles} driehoeken, ${Math.round(bytes / 1024)} kB per stuk`);
