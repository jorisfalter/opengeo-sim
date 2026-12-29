// Bridges standing up: which ways are one, how high the decks are, that two
// tiles agree at their edge, and that the cars and trains are put on them.
//   node scripts/test-bridges.mjs [tile.pbf z/x/y]
//   node scripts/test-bridges.mjs --live      # reads a few real tiles
// Run by scripts/test-cars.mjs as well, which is in `npm run test:veld`.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  CLEAR_M, DECK_FLOATS, DEPTH_M, LIFT_M, PART, PIER_FROM_M, RAIL, ROAD, STEP_M, bridgeChains, deckAt, deckMesh, layDecks, liftOnto,
} from '../src/fly/bridgetiles.js';
import { roadPieces } from '../src/fly/cartiles.js';
import { railPieces } from '../src/fly/traintiles.js';

// ---- A vector tile written by hand.
const varint = (n, out) => { while (n >= 128) { out.push((n % 128) | 128); n = Math.floor(n / 128); } out.push(n); };
const zig = (n) => (n < 0 ? -2 * n - 1 : 2 * n);
const field = (num, wire, out) => varint(num * 8 + wire, out);
const bytesOf = (num, payload, out) => { field(num, 2, out); varint(payload.length, out); out.push(...payload); };
const str = (s) => [...new TextEncoder().encode(s)];
function tile(features) {
  const keys = [];
  const values = [];
  const index = (list, v) => { if (!list.includes(v)) list.push(v); return list.indexOf(v); };
  const layer = [];
  bytesOf(1, str('transportation'), layer);
  for (const { props, line } of features) {
    const tags = [];
    for (const [k, v] of Object.entries(props)) { varint(index(keys, k), tags); varint(index(values, v), tags); }
    const geometry = [];
    varint(1 | (1 << 3), geometry);
    varint(zig(line[0][0]), geometry); varint(zig(line[0][1]), geometry);
    varint(2 | ((line.length - 1) << 3), geometry);
    line.slice(1).forEach(([px, py], i) => { varint(zig(px - line[i][0]), geometry); varint(zig(py - line[i][1]), geometry); });
    const f = [];
    bytesOf(2, tags, f);
    field(3, 0, f); varint(2, f);
    bytesOf(4, geometry, f);
    bytesOf(2, f, layer);
  }
  for (const k of keys) bytesOf(3, str(k), layer);
  for (const v of values) {
    const value = [];
    if (typeof v === 'number') { field(4, 0, value); varint(v, value); } else bytesOf(1, str(String(v)), value);
    bytesOf(4, value, layer);
  }
  field(5, 0, layer); varint(4096, layer);
  const out = [];
  bytesOf(3, layer, out);
  return new Uint8Array(out);
}

// ---- Two tiles side by side on the equator, 4.9 km each.
const Z = 13;
const [X, Y] = [4096, 4096];
const UNIT = 40075016.686 / 2 ** Z / 4096; // metres to a tile unit, 1.19
const u = (m) => Math.round(m / UNIT);
// Metres east of the western tile's edge and south of the row's top.
const metres = (lat, lon) => {
  const n = 2 ** Z;
  const row = (1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2 * n;
  return [(((lon + 180) / 360) * n - X) * 4096 * UNIT, (row - Y) * 4096 * UNIT];
};
/** The points of what a tile gave in metres, on ground that `floor(x, y)` describes. */
const localOf = (points, floor) => {
  const local = new Float64Array((points.length / 2) * 3);
  for (let i = 0; i < points.length / 2; i += 1) {
    const [mx, my] = metres(points[i * 2], points[i * 2 + 1]);
    local.set([mx, -my, floor(mx, my)], i * 3);
  }
  return local;
};

// The western tile:
// - a river bridge of 600 m in two ways end to end, at row 1000;
// - a slip road that leaves it in the middle and comes down beside it;
// - a short bridge of 60 m, a culvert of 8 m and a tunnel;
// - a viaduct over a valley, at row 2000;
// - a motorway over a main road on level ground, the motorway a level higher;
// - a bridge of 800 m that runs on into the eastern tile, at row 3500;
// - a railway bridge of 300 m with a road bridge under 5 m from it.
const road = (cls, line, more = {}) => ({ props: { class: cls, brunnel: 'bridge', ...more }, line });
const westTile = tile([
  road('primary', [[u(1000), 1000], [u(1300), 1000]]),
  road('primary', [[u(1300), 1000], [u(1450), 1000], [u(1600), 1000]], { oneway: 1 }),
  road('minor', [[u(1300), 1000], [u(1400), 1000 + u(40)], [u(1500), 1000 + u(60)]], { ramp: 1 }),
  road('minor', [[u(200), 500], [u(260), 500]]),
  road('minor', [[u(200), 600], [u(208), 600]]),
  { props: { class: 'primary', brunnel: 'tunnel' }, line: [[u(200), 700], [u(800), 700]] },
  { props: { class: 'primary' }, line: [[u(200), 800], [u(800), 800]] },
  road('secondary', [[u(1000), 2000], [u(1400), 2000]]),
  road('motorway', [[u(2000), 2400], [u(2400), 2400]], { layer: 2 }),
  road('primary', [[u(2200), 2400 - u(150)], [u(2200), 2400 + u(150)]], { layer: 1 }),
  road('trunk', [[4096 - u(400), 3500], [4160, 3500]]),
  { props: { class: 'rail', subclass: 'rail', brunnel: 'bridge' }, line: [[u(3000), 1500], [u(3300), 1500]] },
  { props: { class: 'path', brunnel: 'bridge' }, line: [[u(3000), 1700], [u(3300), 1700]] },
]);
const eastTile = tile([road('trunk', [[-64, 3500], [u(400), 3500]])]);

const west = bridgeChains(westTile, Z, X, Y);
const east = bridgeChains(eastTile, Z, X + 1, Y);
const chainsOf = (spans) => Array.from({ length: spans.starts.length - 1 }, (_, i) => ({ i, from: spans.starts[i], to: spans.starts[i + 1] }));
// River bridge (joined), slip road, short bridge, viaduct, motorway, main road, the cut one, the railway.
assert.equal(west.starts.length - 1, 8, 'eight bridges: two ways joined, culvert, tunnel, plain road and footbridge left out');
assert.equal([...west.kinds].filter((k) => k === RAIL).length, 1);
assert.ok(Math.abs(west.km - (0.6 + 0.206 + 0.06 + 0.4 + 0.4 + 0.3 + 0.4 + 0.3)) < 0.02, `${west.km.toFixed(3)} km of bridge`);
assert.deepEqual([...east.cuts], [1], 'cut at its western end');

// The ground: a river 0 m with banks at 4 m (west) and 6 m (east) under the
// long bridge, a valley 60 m deep under the viaduct, level elsewhere.
const floor = (x, y) => {
  if (Math.abs(y - 1000 * UNIT) < 150 && x > 990 && x < 1610) return x < 1010 ? 4 : x > 1590 ? 6 : 0;
  if (Math.abs(y - 2000 * UNIT) < 50) return 100 - 60 * Math.max(0, 1 - Math.abs(x - 1200) / 150);
  return 10;
};
const local = localOf(west.points, floor);
const decks = layDecks(west, local);
const find = (test) => chainsOf(west).find(({ from, to }) => test(local[from * 3], local[from * 3 + 1], local[to * 3 - 3], local[to * 3 - 2], to - from));
const near = (a, b, give = 2) => Math.abs(a - b) < give;

for (const { from, to } of chainsOf(west)) {
  for (let k = from; k < to; k += 1) {
    assert.ok(decks.tops[k] >= local[k * 3 + 2] + LIFT_M - 1e-9, 'never under the ground');
    if (k > from) {
      const step = Math.hypot(local[k * 3] - local[k * 3 - 3], local[k * 3 + 1] - local[k * 3 - 2]);
      assert.ok(step <= STEP_M + 0.5, `a step of ${step.toFixed(1)} m`);
      assert.ok(Math.abs(decks.tops[k] - decks.tops[k - 1]) / step < 0.2, 'no step is a wall');
    }
  }
}

// The river bridge: one bridge of 600 m, on its banks at both ends, a level
// over the line between them in the middle.
const river = find((x0, y0, x1) => near(Math.min(x0, x1), 1000) && near(Math.max(x0, x1), 1600) && near(-y0, 1000 * UNIT));
assert.ok(river, 'two ways end to end are one bridge');
{
  const [first, last] = local[river.from * 3] < local[river.to * 3 - 3] ? [river.from, river.to - 1] : [river.to - 1, river.from];
  assert.ok(near(decks.tops[first], 4 + LIFT_M, 0.01) && near(decks.tops[last], 6 + LIFT_M, 0.01), 'on the bank at each end');
  const mid = deckAt(decks, 1300, -1000 * UNIT);
  assert.ok(near(mid, 5 + LIFT_M + CLEAR_M, 0.05), `the middle at ${mid.toFixed(2)} m, six and a half over the line between the banks`);
  assert.ok(mid - floor(1300, 1000 * UNIT) > 11, 'well clear of the water');
  // Wider where the wider way is.
  assert.ok(west.widths[first] > 10);
}
// The slip road meets it at its height, and comes down to its own ground.
const slip = find((x0, y0, x1, y1, n) => n > 2 && (near(x0, 1300) || near(x1, 1300)) && !near(y0, y1, 20));
assert.ok(slip, 'the slip road is its own bridge');
{
  const [top, bottom] = near(local[slip.from * 3], 1300) ? [slip.from, slip.to - 1] : [slip.to - 1, slip.from];
  assert.ok(near(decks.tops[top], deckAt(decks, 1300, -1000 * UNIT), 0.05), 'the slip road leaves the bridge at the bridge\'s height');
  assert.ok(near(decks.tops[bottom], local[bottom * 3 + 2] + LIFT_M, 0.01), 'and ends on its own ground');
  assert.ok(decks.tops[top] - decks.tops[bottom] > 10);
  assert.ok(west.widths[slip.from] < 8, 'a ramp is narrow');
}
// The short bridge is a hump of a metre and a half to two.
{
  const hump = deckAt(decks, 230, -500 * UNIT) - (10 + LIFT_M);
  assert.ok(hump > 1.2 && hump < 2.3, `a bridge of 60 m rises ${hump.toFixed(2)} m`);
  assert.equal(deckAt(decks, 204, -600 * UNIT), null, 'a culvert has no deck');
  assert.equal(deckAt(decks, 500, -700 * UNIT), null, 'a tunnel has none');
  assert.equal(deckAt(decks, 500, -800 * UNIT), null, 'nor has a road');
  assert.equal(deckAt(decks, 3100, -1700 * UNIT), null, 'a footbridge is left out');
}
// The viaduct stays level over its valley.
{
  const mid = deckAt(decks, 1200, -2000 * UNIT);
  assert.ok(mid > 100 && mid - floor(1200, 2000 * UNIT) > 60, `the viaduct is ${(mid - 40).toFixed(1)} m over the valley floor`);
}
// The motorway goes over the main road, by OpenStreetMap's layer.
{
  const over = deckAt(decks, 2180, -2400 * UNIT);
  const under = deckAt(decks, 2200, -2400 * UNIT + 40);
  const at = deckAt(decks, 2200, -2400 * UNIT + 12);
  assert.ok(over - at > 4.5, `the motorway ${over.toFixed(1)} m, the road under it ${at.toFixed(1)} m`);
  assert.ok(under > 10 && at > 10);
}
// The railway bridge is found as one, and the road beside it is not mistaken for it.
assert.ok(deckAt(decks, 3150, -1500 * UNIT, { kind: RAIL }) > 10 + CLEAR_M - 0.5);
assert.equal(deckAt(decks, 3150, -1500 * UNIT, { kind: ROAD }), null);

// ---- Two tiles agree where a bridge crosses their edge.
{
  const sea = () => 0;
  const [dw, de] = [layDecks(west, localOf(west.points, sea)), null];
  const eastLocal = localOf(east.points, sea);
  const eastDecks = layDecks(east, eastLocal);
  const edge = 4096 * UNIT;
  const [a, b] = [deckAt(dw, edge - 0.01, -3500 * UNIT), deckAt(eastDecks, edge + 0.01, -3500 * UNIT)];
  assert.ok(a != null && b != null && Math.abs(a - b) < 0.01, `the two halves meet at the edge: ${a} and ${b}`);
  assert.ok(near(a, CLEAR_M + LIFT_M, 0.01), 'a full level over the water there');
  assert.equal(deckAt(eastDecks, edge - 30, -3500 * UNIT), null, 'and neither tile draws the other\'s half');
  assert.equal(de, null);
  assert.ok(near(deckAt(eastDecks, edge + 399, -3500 * UNIT), LIFT_M, 0.05), 'down on the far bank');
}

// ---- A bridge with its end just over a tile's edge is no wall there, a
// viaduct that changes its layer stays up, and one that ends on a shorter
// bridge ends at its height.
{
  const flat = () => 0;
  const lay = (features, x) => {
    const spans = bridgeChains(tile(features), Z, x, Y);
    const points = localOf(spans.points, flat);
    return { spans, points, decks: layDecks(spans, points) };
  };
  const steepest = ({ spans, points, decks: { tops } }) => {
    let most = 0;
    for (const { from, to } of chainsOf(spans)) {
      for (let k = from + 1; k < to; k += 1) most = Math.max(most, Math.abs(tops[k] - tops[k - 1]) / Math.hypot(points[k * 3] - points[k * 3 - 3], points[k * 3 + 1] - points[k * 3 - 2]));
    }
    return most;
  };
  const edge = 4096 * UNIT;
  for (const [before, after] of [[3, 40], [20, 20], [45, 5], [200, 30], [30, 400]]) {
    const [a, b] = [lay([road('primary', [[4096 - u(before), 900], [Math.min(4160, 4096 + u(after)), 900]])], X), lay([road('primary', [[Math.max(-64, -u(before)), 900], [u(after), 900]])], X + 1)];
    assert.ok(steepest(a) < 0.2 && steepest(b) < 0.2, `${before} m and ${after} m of a bridge: ${steepest(a).toFixed(2)}, ${steepest(b).toFixed(2)} steep`);
    const [ha, hb] = [deckAt(a.decks, edge - 0.01, -900 * UNIT), deckAt(b.decks, edge + 0.01, -900 * UNIT)];
    assert.ok(ha != null && hb != null && Math.abs(ha - hb) < 0.05, `the halves meet: ${ha} and ${hb}`);
  }

  const viaduct = lay([
    road('motorway', [[u(1000), 900], [u(1400), 900]], { layer: 1 }),
    road('motorway', [[u(1400), 900], [u(1500), 900]], { layer: 2 }),
    road('motorway', [[u(1500), 900], [u(1900), 900]], { layer: 1 }),
  ], X);
  assert.equal(viaduct.spans.starts.length - 1, 1, 'three layers end to end are one bridge');
  assert.ok(steepest(viaduct) < 0.2);
  for (let x = 1100; x <= 1800; x += 10) assert.ok(deckAt(viaduct.decks, x, -900 * UNIT) >= CLEAR_M, `on the ground at ${x} m, where only its layer changes`);
  assert.ok(near(deckAt(viaduct.decks, 1450, -900 * UNIT), 2 * CLEAR_M + LIFT_M, 0.05), 'and a level up where the map says so');

  const onto = lay([
    road('primary', [[u(1000), 900], [u(1200), 900]]),
    road('minor', [[u(1100), 900], [u(1100), 900 + u(400)]]),
  ], X);
  assert.ok(near(deckAt(onto.decks, 1100, -900 * UNIT - 3), CLEAR_M + LIFT_M, 0.1), 'the longer one ends on the shorter one, not under it');

  // And the cars stay on the deck up to the edge.
  const roads = roadPieces(tile([road('trunk', [[4096 - u(400) - 7, 3500], [4160, 3500]])]), Z, X, Y);
  const cut = lay([road('trunk', [[4096 - u(400) - 7, 3500], [4160, 3500]])], X);
  assert.equal(liftOnto(cut.decks, localOf(roads.points, flat), roads.decks, ROAD), roads.decks.length, 'no car dives off at the edge of a tile');
}

// ---- The mesh: all of it is somewhere, the road looks up, piers only
// where a deck stands clear.
{
  const mesh = deckMesh(decks);
  assert.ok(mesh.vertices.length % DECK_FLOATS === 0 && mesh.indices.length % 3 === 0 && mesh.indices.length > 0);
  assert.ok(mesh.vertices.every(Number.isFinite));
  assert.ok(Math.max(...mesh.indices) < mesh.vertices.length / DECK_FLOATS);
  let [roadTop, pierCorners, lowest] = [0, 0, Infinity];
  for (let i = 0; i < mesh.vertices.length; i += DECK_FLOATS) {
    const [x, y, zz, , , nz, part] = mesh.vertices.subarray(i, i + DECK_FLOATS);
    if (part === PART.road) { roadTop += 1; assert.equal(nz, 1); }
    if (part === PART.pier) {
      pierCorners += 1;
      // Not where the motorway crosses the main road: there the nearest deck is the other one.
      if (Math.abs(x - 2200) < 30) continue;
      const top = deckAt(decks, x, y, { reach: 8 });
      assert.ok(top - floor(x, -y) >= PIER_FROM_M - 0.5, 'a pier stands under a deck that is clear of the ground');
      assert.ok(zz <= top - DEPTH_M + 0.3, 'and not through it');
    }
    lowest = Math.min(lowest, zz);
  }
  assert.ok(roadTop > 100);
  assert.equal(pierCorners, mesh.piers * 16);
  // The river bridge alone has a dozen; the hump of 60 m has none.
  assert.ok(mesh.piers >= 20 && mesh.piers < 80, `${mesh.piers} piers`);
  assert.ok(lowest > -4);
}

// ---- The cars and the trains of the same tile stand on the decks.
{
  const roads = roadPieces(westTile, Z, X, Y);
  const roadLocal = localOf(roads.points, floor);
  const flagged = roads.decks.reduce((sum, d) => sum + d, 0);
  assert.ok(flagged > 60 && flagged < roads.decks.length, `${flagged} of ${roads.decks.length} road points on a bridge`);
  const lifted = liftOnto(decks, roadLocal, roads.decks, ROAD);
  // All but the culvert's two (it has no deck) and the service road's none.
  assert.equal(lifted, flagged - 2, `${lifted} of ${flagged} lifted`);
  let onRiver = 0;
  for (let i = 0; i < roads.decks.length; i += 1) {
    const [x, y, zz] = roadLocal.subarray(i * 3, i * 3 + 3);
    if (!roads.decks[i]) { assert.equal(zz, floor(x, -y), 'a road that is no bridge stays on the ground'); continue; }
    if (near(-y, 1000 * UNIT, 1) && x > 1100 && x < 1500) { onRiver += 1; assert.ok(zz - floor(x, -y) > 9, 'a car over the river is on the deck, not on the water'); }
  }
  assert.ok(onRiver >= 10, 'short pieces on a bridge, so that the cars follow its curve');

  const rails = railPieces(westTile, Z, X, Y);
  assert.equal(rails.decks.length, rails.points.length / 2);
  const railLocal = localOf(rails.points, floor);
  assert.ok(rails.decks.every((d) => d === 1) && rails.decks.length >= 20, 'the only track is the bridge, in pieces of 30 m');
  assert.equal(liftOnto(decks, railLocal, rails.decks, RAIL), rails.decks.length);
  const midTrack = Math.floor(rails.decks.length / 2);
  assert.ok(railLocal[midTrack * 3 + 2] > 10 + CLEAR_M - 1);
}

// ---- A tile with nothing in it, and one with no bridge.
assert.equal(bridgeChains(tile([]), Z, X, Y).points.length, 0);
assert.equal(layDecks(bridgeChains(tile([]), Z, X, Y), new Float64Array(0)).tops.length, 0);
assert.equal(deckMesh(layDecks(bridgeChains(tile([]), Z, X, Y), new Float64Array(0))).indices.length, 0);

// ---- Real tiles.
function describe(name, bytes, z, x, y) {
  const t0 = performance.now();
  const spans = bridgeChains(bytes, z, x, y);
  const read = performance.now() - t0;
  const n = spans.starts.length - 1;
  // Level ground: what the mesh costs, and how long the longest is.
  const flat = new Float64Array((spans.points.length / 2) * 3);
  const lat0 = spans.points[0] ?? 0;
  for (let i = 0; i < spans.points.length / 2; i += 1) {
    flat[i * 3] = (spans.points[i * 2 + 1] - (spans.points[1] ?? 0)) * 111320 * Math.cos((lat0 * Math.PI) / 180);
    flat[i * 3 + 1] = (spans.points[i * 2] - lat0) * 110540;
  }
  const t1 = performance.now();
  const laid = layDecks(spans, flat);
  const mesh = deckMesh(laid);
  const built = performance.now() - t1;
  let [longest, over60, over150] = [0, 0, 0];
  for (let i = 0; i < n; i += 1) {
    let length = 0;
    for (let k = spans.starts[i] + 1; k < spans.starts[i + 1]; k += 1) length += Math.hypot(flat[k * 3] - flat[k * 3 - 3], flat[k * 3 + 1] - flat[k * 3 - 2]);
    longest = Math.max(longest, length);
    if (length >= 60) over60 += 1;
    if (length >= 150) over150 += 1;
  }
  const row = {
    name, bridges: n, km: Number(spans.km.toFixed(2)), over60, over150, longest: Math.round(longest), rail: [...spans.kinds].filter((k) => k === RAIL).length,
    cut: [...spans.cuts].filter(Boolean).length, piers: mesh.piers, triangles: mesh.indices.length / 3, kB: Math.round((mesh.vertices.byteLength + mesh.indices.byteLength) / 1024),
    readMs: Number(read.toFixed(1)), buildMs: Number(built.toFixed(1)),
  };
  console.log(JSON.stringify(row));
  return row;
}
if (process.argv[2] && process.argv[2] !== '--live') {
  const [z, x, y] = process.argv[3].split('/').map(Number);
  describe(process.argv[2], new Uint8Array(await readFile(process.argv[2])), z, x, y);
}
if (process.argv.includes('--live')) {
  const { findStreetTiles, tileUrl } = await import('../src/fly/streettiles.js');
  const { tileAt } = await import('../src/fly/vectortile.js');
  const template = await findStreetTiles(fetch);
  const places = [
    ['Rotterdam, Erasmusbrug', 51.909, 4.487], ['Lagos, Third Mainland Bridge', 6.50, 3.40], ['Bangkok, elevated roads', 13.757, 100.54],
    ['Brisbane, Story Bridge', -27.464, 153.036], ['Porto Alegre', -30.01, -51.22], ['Pittsburgh', 40.445, -80.01],
  ];
  for (const [name, lat, lon] of places) {
    const at = tileAt(lat, lon, Z);
    const [x, y] = Array.isArray(at) ? at : [at.x, at.y];
    const res = await fetch(tileUrl(template, Z, x, y));
    assert.ok(res.ok, `${name}: HTTP ${res.status}`);
    const row = describe(name, new Uint8Array(await res.arrayBuffer()), Z, x, y);
    assert.ok(row.bridges > 0 && row.over150 > 0, `${name} has a long bridge`);
  }
}
if (!process.argv[1].endsWith('test-cars.mjs')) console.log('Alles goed.');
