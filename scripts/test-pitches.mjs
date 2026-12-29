#!/usr/bin/env node
// Sports pitches painted on the ground: read right, sized right, under the roads.
//
//   npm run test:pitches                    # no network: a tile made here
//   npm run test:pitches -- --live [icao…]  # real tiles round real fields
//
// The live half prints what lies round each field and what it is painted as,
// which is what docs/streets.md quotes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TILE_PX, VECTOR_ZOOM, findPaintTiles, paintTile, strokesOf } from '../src/fly/groundpaint.js';
import { LINE_M, PITCH_PAINT, STRIPE_M, pitchOf, pitchRings } from '../src/fly/pitches.js';
import { packRoads, unpackRoads } from '../src/fly/roadread.js';
import { tileAt } from '../src/fly/vectortile.js';

let failures = 0;
const check = (name, fn) => {
  try {
    fn();
    console.log(`ok    ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL  ${name}\n      ${error.message}`);
  }
};

// ---- A vector tile written by hand.
const varint = (n, out) => { while (n >= 128) { out.push((n % 128) | 128); n = Math.floor(n / 128); } out.push(n); };
const zig = (n) => (n < 0 ? -2 * n - 1 : 2 * n);
const field = (num, wire, out) => varint(num * 8 + wire, out);
const bytesOf = (num, payload, out) => { field(num, 2, out); varint(payload.length, out); out.push(...payload); };
const text = (s) => [...new TextEncoder().encode(s)];
function geometry(points, closed) {
  const out = [];
  varint(1 | (1 << 3), out);
  varint(zig(points[0][0]), out); varint(zig(points[0][1]), out);
  varint(2 | ((points.length - 1) << 3), out);
  for (let i = 1; i < points.length; i += 1) {
    varint(zig(points[i][0] - points[i - 1][0]), out);
    varint(zig(points[i][1] - points[i - 1][1]), out);
  }
  if (closed) varint(7 | (1 << 3), out);
  return out;
}
/** layers: { name: [{type: 2|3, props, points: [[x, y], ...]}] } */
function tile(layers, extent = 4096) {
  const out = [];
  for (const [name, features] of Object.entries(layers)) {
    const keys = [];
    const values = [];
    const index = (list, v) => { let i = list.indexOf(v); if (i < 0) { i = list.length; list.push(v); } return i; };
    const layer = [];
    bytesOf(1, text(name), layer);
    for (const f of features) {
      const feature = [];
      const tags = [];
      for (const [k, v] of Object.entries(f.props)) { varint(index(keys, k), tags); varint(index(values, v), tags); }
      bytesOf(2, tags, feature);
      field(3, 0, feature); varint(f.type, feature);
      bytesOf(4, geometry(f.points, f.type === 3), feature);
      bytesOf(2, feature, layer);
    }
    for (const k of keys) bytesOf(3, text(k), layer);
    for (const v of values) { const value = []; bytesOf(1, text(v), value); bytesOf(4, value, layer); }
    field(5, 0, layer); varint(extent, layer);
    bytesOf(3, layer, out);
  }
  return new Uint8Array(out);
}

/** Something that takes what a 2D context takes and remembers it, in order. */
function recorder() {
  const calls = [];
  let path = [];
  return {
    calls,
    lineJoin: '', lineCap: '', strokeStyle: '', fillStyle: '', lineWidth: 0,
    beginPath() { path = []; },
    moveTo(x, y) { path.push([[x, y]]); },
    lineTo(x, y) { path[path.length - 1].push([x, y]); },
    closePath() {},
    fill() { calls.push({ what: 'fill', style: this.fillStyle, shapes: path }); },
    stroke() { calls.push({ what: 'stroke', style: this.strokeStyle, width: this.lineWidth, lines: path }); },
  };
}

const EARTH = 40075016.686;
/** Metres in one zoom-14 tile at a latitude. */
const unitAt = (lat) => (EARTH * Math.cos((lat * Math.PI) / 180)) / 2 ** VECTOR_ZOOM;
/** A rectangle of `long` by `wide` metres, turned `deg`, as a flat ring of tile fractions (y down). */
function rectangle(long, wide, deg, unit, [cu, cv] = [0.5, 0.5], closed = true) {
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
    const [x, y] = [(a * long) / 2, (b * wide) / 2];
    return [cu + (x * c - y * s) / unit, cv + (x * s + y * c) / unit];
  });
  if (closed) corners.push(corners[0]);
  return new Float32Array(corners.flat());
}
const lengthOf = (line, unit) => {
  let sum = 0;
  for (let i = 2; i < line.length; i += 2) sum += Math.hypot(line[i] - line[i - 2], line[i + 1] - line[i - 1]) * unit;
  return sum;
};

console.log('What an outline is painted as');
const unit = unitAt(0);
check('a 105 by 68 m rectangle is a football field: stripes, halfway line, circle, two boxes', () => {
  const p = pitchOf(rectangle(105, 68, 30, unit), unit);
  assert.equal(p.kind, 'field');
  assert.ok(Math.abs(p.long - 105) < 0.5 && Math.abs(p.wide - 68) < 0.5, `${p.long} by ${p.wide}`);
  assert.equal(p.lines.length, 5);
  const [outline, halfway, circle, box] = p.lines;
  assert.ok(Math.abs(lengthOf(outline, unit) - 2 * (105 + 68)) < 1, lengthOf(outline, unit));
  assert.ok(Math.abs(lengthOf(halfway, unit) - 68) < 0.5);
  // A polygon of 24 sides inside a circle of 9.15 m.
  assert.ok(Math.abs(lengthOf(circle, unit) - 2 * Math.PI * 9.15) < 1, lengthOf(circle, unit));
  assert.ok(Math.abs(lengthOf(box, unit) - (16.5 + 40.3 + 16.5)) < 0.5, lengthOf(box, unit));
  // Mown one way and the other, each pass about 5.5 m: half of them painted.
  assert.ok(p.stripes.length >= 8 && p.stripes.length <= 11, p.stripes.length);
  const band = lengthOf(p.stripes[0], unit) - 68 * 2 + 68; // three sides of it are drawn: two short, one long
  assert.ok(Math.abs(band / 2 - STRIPE_M) < 0.6, band / 2);
});
check('every line of it lies on the pitch', () => {
  const ring = rectangle(105, 68, 30, unit);
  const p = pitchOf(ring, unit);
  const [c, s] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
  for (const line of [...p.lines, ...p.stripes]) {
    for (let i = 0; i < line.length; i += 2) {
      const [x, y] = [(line[i] - 0.5) * unit, (line[i + 1] - 0.5) * unit];
      assert.ok(Math.abs(x * c + y * s) < 52.6 && Math.abs(-x * s + y * c) < 34.1, `${x}, ${y}`);
    }
  }
});
check('the same field at 60° N and whichever way the ring is wound', () => {
  const north = unitAt(60);
  assert.equal(pitchOf(rectangle(105, 68, -70, north), north).kind, 'field');
  const back = rectangle(105, 68, 12, unit, [0.5, 0.5], false);
  const reversed = new Float32Array([6, 4, 2, 0].flatMap((i) => [back[i], back[i + 1]]));
  assert.equal(pitchOf(reversed, unit).lines.length, 5);
});
check('a narrow field (hockey, American football) has no circle and no boxes', () => {
  const p = pitchOf(rectangle(100, 50, 0, unit), unit);
  assert.equal(p.kind, 'field');
  assert.equal(p.lines.length, 2);
});
check('a tennis court is a court: outline and net, no stripes', () => {
  const p = pitchOf(rectangle(36, 18, 45, unit), unit);
  assert.equal(p.kind, 'court');
  assert.equal(p.lines.length, 2);
  assert.equal(p.stripes.length, 0);
  assert.ok(Math.abs(lengthOf(p.lines[1], unit) - 18) < 0.3);
});
check('a 60 by 40 m rectangle is a small field, a 200 by 150 m one only an outline', () => {
  assert.deepEqual([pitchOf(rectangle(60, 40, 5, unit), unit)].map((p) => [p.kind, p.lines.length]), [['small', 2]]);
  assert.deepEqual([pitchOf(rectangle(200, 150, 5, unit), unit)].map((p) => [p.kind, p.lines.length]), [['small', 1]]);
});
check('a point on a straight side does not stop it being a rectangle', () => {
  const r = rectangle(105, 68, 0, unit, [0.5, 0.5], false);
  const withMid = new Float32Array([r[0], r[1], (r[0] + r[2]) / 2, (r[1] + r[3]) / 2, ...r.slice(2)]);
  assert.equal(pitchOf(withMid, unit).kind, 'field');
});
check('a diamond, a kite and an L are grass without lines', () => {
  const m = (points) => new Float32Array(points.flatMap(([x, y]) => [0.5 + x / unit, 0.5 + y / unit]));
  for (const shape of [
    [[0, 0], [90, 0], [110, 60], [20, 60]], // a parallelogram
    [[0, 0], [100, 0], [100, 30], [50, 30], [50, 70], [0, 70]], // an L
    [[0, 0], [80, 10], [95, 70], [40, 100], [-10, 60]],
  ]) {
    const p = pitchOf(m(shape), unit);
    assert.equal(p.kind, 'plain');
    assert.equal(p.lines.length + p.stripes.length, 0);
  }
});
check('a table-tennis table is nothing, and a pitch cut by the tile edge has no lines', () => {
  assert.equal(pitchOf(rectangle(9, 5, 0, unit), unit), null);
  const cut = pitchOf(rectangle(105, 68, 0, unit, [0.999, 0.5]), unit);
  assert.equal(cut.kind, 'plain');
});

console.log('Read from a tile and painted');
// A zoom-14 tile on the equator: 2,446 m, so one of its 4096 units is 0.597 m.
const px = (metres) => Math.round(metres / (unit / 4096));
const box = (x, y, long, wide) => [[x, y], [x + px(long), y], [x + px(long), y + px(wide)], [x, y + px(wide)]];
const bytes = tile({
  landuse: [
    { type: 3, props: { class: 'pitch' }, points: box(600, 600, 105, 68) },
    { type: 3, props: { class: 'pitch' }, points: box(850, 600, 36, 18) },
    { type: 3, props: { class: 'residential' }, points: box(0, 0, 2000, 2000) },
    { type: 3, props: { class: 'stadium' }, points: box(500, 500, 200, 150) },
  ],
  transportation: [{ type: 2, props: { class: 'minor' }, points: [[0, 650], [4096, 650]] }],
});
check('only what the map calls a pitch', () => {
  assert.equal(pitchRings(bytes).length, 2);
  assert.equal(pitchRings(tile({ transportation: [{ type: 2, props: { class: 'minor' }, points: [[0, 0], [9, 9]] }] })).length, 0);
});
const groups = strokesOf(bytes);
check('the pitches are one group, painted before any road', () => {
  assert.deepEqual(groups.map((g) => g.key), ['pitch', 'minor']);
  assert.equal(groups[0].lines.length, 2);
});
// The vector tile is four level-16 pictures across, each 1024 units: all of
// this lies in the first.
const V = { x: 8192, y: 8192 }; // the vector tile just south-east of 0° N 0° E
check('level 16: grass, court, stripes, white lines, and then the road over them', () => {
  const ctx = recorder();
  const drawn = paintTile(ctx, groups, 16, V.x * 4, V.y * 4);
  assert.equal(drawn, 3); // two pitches and a road
  const styles = ctx.calls.map((c) => `${c.what} ${c.style}`);
  const rgba = ({ colour, alpha }) => `rgba(${colour.join(',')},${alpha})`;
  assert.deepEqual(styles.slice(0, 2), [`fill ${rgba(PITCH_PAINT.field)}`, `fill ${rgba(PITCH_PAINT.court)}`]);
  const stripes = ctx.calls.filter((c) => c.style === rgba(PITCH_PAINT.stripe));
  assert.ok(stripes.length >= 8, stripes.length);
  const [lines, road] = ctx.calls.slice(-2);
  assert.equal(lines.what, 'stroke');
  assert.ok(lines.style.startsWith(`rgba(${PITCH_PAINT.line.colour.join(',')},`), lines.style);
  assert.equal(lines.lines.length, 5 + 2);
  assert.equal(lines.width, 1);
  // 1.1 m of line on a pixel of 2.39 m.
  assert.ok(Math.abs(Number(/,([\d.]+)\)$/.exec(lines.style)[1]) - LINE_M / 2.39) < 0.02, lines.style);
  assert.ok(road.what === 'stroke' && road.style.startsWith('rgba(104,104,103'), road.style);
  // The field's first corner is at unit 600 of 1024 in this picture of 256 px.
  const [x, y] = ctx.calls[0].shapes[0][0];
  assert.ok(Math.abs(x - 150) < 0.01 && Math.abs(y - 150) < 0.01, `${x}, ${y}`);
});
check('level 14: a patch of grass, no stripes and no lines', () => {
  const ctx = recorder();
  assert.equal(paintTile(ctx, groups, 14, V.x, V.y), 3);
  assert.deepEqual(ctx.calls.map((c) => c.what), ['fill', 'fill', 'stroke']);
});
check('the picture next door has only the road', () => {
  const ctx = recorder();
  assert.equal(paintTile(ctx, groups, 16, V.x * 4 + 3, V.y * 4), 1);
  assert.equal(paintTile(recorder(), groups, 16, V.x * 4 + 3, V.y * 4 + 3), 0);
});
check('a tile of pitches and no roads is still painted', () => {
  const alone = strokesOf(tile({ landuse: [{ type: 3, props: { class: 'pitch' }, points: box(600, 600, 105, 68) }] }));
  assert.equal(paintTile(recorder(), alone, 16, V.x * 4, V.y * 4), 1);
});
check('under snow only the road is painted', () => {
  const ctx = recorder();
  assert.equal(paintTile(ctx, groups, 16, V.x * 4, V.y * 4, TILE_PX, false), 1);
  assert.deepEqual(ctx.calls.map((c) => c.what), ['stroke']);
  assert.ok(ctx.calls[0].style.startsWith('rgba(104,104,103'), ctx.calls[0].style);
});
check('through the worker and back it paints the same', () => {
  const back = unpackRoads('paint', structuredClone(packRoads('paint', groups)));
  const [a, b] = [recorder(), recorder()];
  paintTile(a, groups, 16, V.x * 4, V.y * 4);
  paintTile(b, back, 16, V.x * 4, V.y * 4);
  assert.deepEqual(b.calls, a.calls);
});

if (process.argv.includes('--live')) {
  const wanted = process.argv.slice(process.argv.indexOf('--live') + 1);
  const index = JSON.parse(readFileSync(new URL('../public/airports/index.json', import.meta.url))).airports;
  const idents = wanted.length ? wanted : ['EDDL', 'LFCH', 'SCSF', 'KDLH', 'RJTK', 'SLHI', 'FBSP', 'YSNW', 'UTTZ', 'VHHH', 'HKMO', 'SBRP'];
  console.log('\nlive, the nine zoom-14 tiles round each field:\nfield\tpitches\tfields\twith circle\tsmall\tcourts\tplain\ttoo small\tms');
  try {
    const template = await findPaintTiles();
    for (const ident of idents) {
      const [, , lat, lon] = index.find((f) => f[0] === ident);
      const centre = tileAt(lat, lon, VECTOR_ZOOM);
      const count = { field: 0, circle: 0, small: 0, court: 0, plain: 0, none: 0 };
      let ms = 0;
      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dy = -1; dy <= 1; dy += 1) {
          const url = template.replace('{z}', VECTOR_ZOOM).replace('{x}', centre.x + dx).replace('{y}', centre.y + dy);
          const res = await fetch(url);
          if (!res.ok) continue;
          const body = new Uint8Array(await res.arrayBuffer());
          if (!body.length) continue;
          const started = performance.now();
          const rings = pitchRings(body);
          for (const ring of rings) {
            // Inside the tile only: its margin is the neighbour's.
            if (ring.box[0] + ring.box[2] < 0 || ring.box[0] + ring.box[2] >= 2 || ring.box[1] + ring.box[3] < 0 || ring.box[1] + ring.box[3] >= 2) continue;
            const p = pitchOf(ring.points, unitAt(lat));
            count[p?.kind ?? 'none'] += 1;
            if (p?.lines.length === 5) count.circle += 1;
          }
          ms += performance.now() - started;
        }
      }
      const all = count.field + count.small + count.court + count.plain;
      console.log([ident, all, count.field, count.circle, count.small, count.court, count.plain, count.none, ms.toFixed(1)].join('\t'));
    }
  } catch (error) {
    failures += 1;
    console.log(`FAIL  live: ${error.message}`);
  }
}

console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
