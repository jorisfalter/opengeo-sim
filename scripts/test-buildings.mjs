#!/usr/bin/env node
// Buildings everywhere: the arithmetic, without a browser.
//
//   npm run test:buildings           # seconds, no network
//   npm run test:buildings -- --live # and read real tiles at six places
//
// What is checked offline, each against something it could get wrong:
//   - the PMTiles tile id (a Hilbert curve; one wrong rotation and every
//     tile on earth is read from the wrong place, plausibly, with buildings
//     in it);
//   - the vector-tile decoder, against a tile encoded here by hand;
//   - the cut at the tile edge, which is what keeps a building on the line
//     from being drawn twice;
//   - the plan: near cells inside far ones, nothing beyond the radius, the
//     memory bound, and a cell never at two levels at once;
//   - heights, and that a baked box and the Netherlands are left alone.
//
// `--live` is the measurement in docs/buildings.md: one tile at zoom 14 and
// one at zoom 13 at each place, from the real archive, with bytes, counts
// and the share of real heights. Twelve range requests and the release list;
// it reads, it does not crawl.
import assert from 'node:assert/strict';
import { clipRing, decodeTile, ringArea, tileAt, tileBounds, tileId } from '../src/fly/vectortile.js';
import { createLoader, footprints, heightOf, inNetherlands, plan, tilesOf } from '../src/fly/buildingtiles.js';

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

// ---- PMTiles ids: the values in the PMTiles v3 specification's tests.
check('tile id follows the Hilbert curve of PMTiles v3', () => {
  assert.equal(tileId(0, 0, 0), 0);
  assert.equal(tileId(1, 0, 0), 1);
  assert.equal(tileId(1, 0, 1), 2);
  assert.equal(tileId(1, 1, 1), 3);
  assert.equal(tileId(1, 1, 0), 4);
  assert.equal(tileId(2, 0, 0), 5);
  assert.equal(tileId(12, 3423, 1763), 19078479);
  // And it is a bijection on a level: every id once.
  const seen = new Set();
  for (let x = 0; x < 16; x += 1) for (let y = 0; y < 16; y += 1) seen.add(tileId(4, x, y));
  assert.equal(seen.size, 256);
  assert.equal(Math.min(...seen), (4 ** 4 - 1) / 3);
});

// ---- A vector tile written by hand: one layer, two buildings, one with a hole.
const varint = (n, out) => { while (n >= 128) { out.push((n % 128) | 128); n = Math.floor(n / 128); } out.push(n); };
const zig = (n) => (n < 0 ? -2 * n - 1 : 2 * n);
const field = (num, wire, out) => varint(num * 8 + wire, out);
const bytesOf = (num, payload, out) => { field(num, 2, out); varint(payload.length, out); out.push(...payload); };
const str = (s) => [...new TextEncoder().encode(s)];
function geometry(rings) {
  const out = [];
  let x = 0;
  let y = 0;
  for (const ring of rings) {
    varint((1 & 7) | (1 << 3), out);
    varint(zig(ring[0][0] - x), out); varint(zig(ring[0][1] - y), out);
    [x, y] = ring[0];
    varint((2 & 7) | ((ring.length - 1) << 3), out);
    for (const [px, py] of ring.slice(1)) { varint(zig(px - x), out); varint(zig(py - y), out); x = px; y = py; }
    varint(7 | (1 << 3), out);
  }
  return out;
}
function feature(tags, rings) {
  const out = [];
  const t = [];
  for (const v of tags) varint(v, t);
  bytesOf(2, t, out);
  field(3, 0, out); varint(3, out);
  bytesOf(4, geometry(rings), out);
  return out;
}
function tile() {
  const layer = [];
  bytesOf(1, str('building'), layer);
  // Outer rings clockwise in screen space (positive area), holes the other way.
  const square = [[1000, 1000], [2000, 1000], [2000, 2000], [1000, 2000]];
  const hole = [[1200, 1200], [1200, 1800], [1800, 1800], [1800, 1200]];
  // Half outside the tile, across the east edge.
  const across = [[3900, 100], [4300, 100], [4300, 300], [3900, 300]];
  bytesOf(2, feature([0, 0], [square, hole]), layer);
  bytesOf(2, feature([1, 1], [across]), layer);
  bytesOf(3, str('height'), layer);
  bytesOf(3, str('num_floors'), layer);
  const dbl = []; field(3, 1, dbl); const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, 42.5, true); dbl.push(...b);
  bytesOf(4, dbl, layer);
  const int = []; field(4, 0, int); varint(4, int);
  bytesOf(4, int, layer);
  field(5, 0, layer); varint(4096, layer);
  field(15, 0, layer); varint(2, layer);
  const out = [];
  bytesOf(3, layer, out);
  const other = []; bytesOf(1, str('water'), other); field(5, 0, other); varint(4096, other);
  bytesOf(3, other, out);
  return new Uint8Array(out);
}

check('decodes layer, tags and rings of a hand-made tile', () => {
  const features = decodeTile(tile(), ['building']);
  assert.equal(features.length, 2);
  assert.equal(features[0].props.height, 42.5);
  assert.equal(features[1].props.num_floors, 4);
  assert.equal(features[0].polygons.length, 1, 'the hole belongs to the square, not a polygon of its own');
  assert.equal(features[0].polygons[0].length, 2);
  assert.ok(ringArea(features[0].polygons[0][0]) > 0 && ringArea(features[0].polygons[0][1]) < 0);
  assert.equal(decodeTile(tile(), ['nothing']).length, 0);
});

check('a ring across the edge is cut on it, so both neighbours meet without overlap', () => {
  const cut = clipRing([[3900, 100], [4300, 100], [4300, 300], [3900, 300]], 4096);
  assert.ok(cut.every(([x]) => x <= 4096));
  assert.equal(Math.abs(ringArea(cut)), 196 * 200);
  // The neighbour's half, in its own units, is the other 204 × 200.
  const other = clipRing([[-196, 100], [204, 100], [204, 300], [-196, 300]], 4096);
  assert.equal(Math.abs(ringArea(other)), 204 * 200);
  assert.deepEqual(clipRing([[5000, 0], [6000, 0], [6000, 10]], 4096), []);
});

check('footprints: degrees, heights from the tags, sorted by volume, cut to the cap', () => {
  const { x, y } = tileAt(6.5244, 3.3792, 14);
  const all = footprints(tile(), 14, x, y, { cap: 10 });
  assert.equal(all.length, 2);
  assert.equal(all[0].h, 42.5, 'the tall one first');
  assert.equal(all[0].rings.length, 2, 'courtyard kept');
  assert.equal(all[1].h, 4 * 3 + 1.5);
  const [s, w, n, e] = tileBounds(14, x, y);
  for (const b of all) {
    assert.ok(b.lat > s && b.lat < n && b.lon > w && b.lon < e, 'centroid inside its tile');
    for (const ring of b.rings) for (let i = 0; i < ring.length; i += 2) assert.ok(ring[i] <= e + 1e-12);
  }
  assert.equal(footprints(tile(), 14, x, y, { cap: 1 }).length, 1);
  assert.equal(footprints(tile(), 14, x, y, { skip: () => true }).length, 0, 'a baked box keeps its own');
});

check('heights: tag, then storeys, then type, then a guess from the footprint', () => {
  assert.equal(heightOf({ height: 120 }, 500), 120);
  assert.equal(heightOf({ height: 9999, num_floors: 10 }, 500), 31.5, 'nonsense height ignored');
  assert.equal(heightOf({ class: 'church' }, 500), 16);
  assert.equal(heightOf({}, 40), 4.5, 'a small untyped roof is one storey');
  assert.equal(heightOf({}, 2000), 9);
});

check('the Netherlands is PDOK\'s, Brussels and Cologne are not', () => {
  for (const [lat, lon] of [[52.37, 4.9], [50.85, 5.69], [53.22, 6.57], [51.44, 3.57]]) assert.ok(inNetherlands(lat, lon), `${lat},${lon}`);
  for (const [lat, lon] of [[50.85, 4.35], [51.22, 4.4], [50.94, 6.96], [50.776, 6.083], [51.23, 6.78]]) assert.ok(!inNetherlands(lat, lon), `${lat},${lon}`);
});

check('plan: near inside far, nothing beyond reach, bounded, one level per cell', () => {
  for (const [lat, lon] of [[6.5244, 3.3792], [-23.55, -46.63], [64.15, -21.94], [35.68, 139.77], [44.56, 6.08], [0.001, 179.999]]) {
    const cells = plan(lat, lon, { near: 1500, far: 6500, maxCells: 40 });
    assert.ok(cells.length > 0 && cells.length <= 40);
    assert.equal(new Set(cells.map((c) => c.key)).size, cells.length);
    assert.ok(cells.some((c) => c.mode === 'near'), 'the cell underneath is near');
    assert.ok(cells.every((c) => c.distance <= 6500));
    assert.ok(cells.every((c) => (c.mode === 'near') === (c.distance <= 1500)));
    // The near cell's four children tile it exactly.
    const near = cells.find((c) => c.mode === 'near');
    const kids = tilesOf(near);
    assert.equal(kids.length, 4);
    for (const k of kids) {
      assert.equal(Math.floor(k.x / 2), near.x);
      assert.equal(Math.floor(k.y / 2), near.y);
    }
    // The cell underneath is the first.
    const here = tileAt(lat, lon, 13);
    assert.equal(cells[0].key, `13/${here.x}/${here.y}`);
  }
  assert.ok(plan(45, 6, { far: 30000, maxCells: 12 }).length === 12, 'cut from the outside in');
});

// ---- The stream itself, against a fake loader and a fake scene: a flight
// across a city and back, a dead archive, a climb out of reach. What is
// checked is what a picture cannot prove: that a cell never shows both
// levels at once, and that what stands stays inside the bounds.
{
  const { EllipsoidTerrainProvider } = await import('cesium');
  const { createBuildingStream } = await import('../src/fly/buildingstream.js');
  let clock = 0;
  performance.now = () => clock;
  const standing = new Set();
  const viewer = {
    isDestroyed: () => false,
    terrainProvider: new EllipsoidTerrainProvider(),
    scene: { primitives: {
      // Nothing renders here, so a primitive is "ready" as soon as it is added.
      add(p) { standing.add(p); p._ready = true; return p; },
      remove(p) { standing.delete(p); return true; },
    } },
  };
  // One building in a far tile, ten in each near one: a cell showing both
  // levels at once is then visible in the total.
  const asked = [];
  let failing = 0;
  const loader = {
    async load({ z, x, y, boxes }) {
      asked.push({ z, x, y, boxes });
      if (failing > 0) {
        failing -= 1;
        const error = new Error('archive down');
        error.fatal = true;
        throw error;
      }
      const [s, w, n, e] = tileBounds(z, x, y);
      const many = z === 14 ? 10 : 1;
      return Array.from({ length: many }, (_, i) => {
        const lat = s + ((n - s) * (i + 1)) / (many + 1);
        const lon = w + ((e - w) * (i + 1)) / (many + 1);
        const d = 0.0001;
        return { lat, lon, h: 10, area: 100, rings: [[lon - d, lat - d, lon + d, lat - d, lon + d, lat + d, lon - d, lat + d]] };
      });
    },
  };
  const owned = () => ({ boxes: [[0, 0, 0.001, 0.001]], netherlands: false });
  const stream = createBuildingStream(viewer, { owned, loader });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const step = async (lat, lon, agl = 300, rounds = 3) => {
    for (let i = 0; i < rounds; i += 1) {
      clock += 150;
      stream.update(lat, lon, 0, agl);
      await settle();
      await settle();
    }
    return stream.state();
  };
  const balanced = (st) => st.buildings === st.far + st.near * 40;
  const ok = [];
  // Across Lagos and back, 300 m a step.
  let worst = 0;
  let tilesMax = 0;
  for (let i = 0; i <= 100; i += 1) {
    const t = i <= 50 ? i / 50 : (100 - i) / 50;
    const st = await step(6.45 + 0.12 * t, 3.30 + 0.12 * t);
    if (!balanced(st)) ok.push(`step ${i}: ${st.buildings} buildings for ${st.near} near and ${st.far} far cells`);
    worst = Math.max(worst, st.buildings);
    tilesMax = Math.max(tilesMax, st.tiles);
  }
  let st = await step(6.45, 3.30, 300, 40);
  check('stream: a cell never shows both levels, all the way across and back', () => assert.deepEqual(ok, []));
  check(`stream: bounded (at most ${tilesMax} tiles, ${worst} buildings standing)`, () => {
    assert.ok(tilesMax <= 40 * 4 + 16, `${tilesMax} tiles`);
    assert.ok(st.near >= 1 && st.near + st.far === st.cells, JSON.stringify(st));
    assert.equal(standing.size, st.shownTiles + [...standing].filter((p) => !p.show).length);
  });
  check('stream: the baked boxes are passed to every request', () => {
    assert.ok(asked.length > 0 && asked.every((a) => a.boxes.length === 1));
  });

  // Out of reach: everything goes, nothing is asked for.
  const before = asked.length;
  st = await step(6.45, 3.30, 6000, 5);
  check('stream: above 4,500 m nothing stands and nothing is fetched', () => {
    assert.equal(st.tiles, 0);
    assert.equal(standing.size, 0);
    assert.equal(asked.length, before);
  });

  // The archive is down: the stream stops asking, then comes back.
  failing = 3;
  st = await step(-23.55, -46.63, 300, 4);
  const during = asked.length;
  check('stream: a dead archive is not hammered', () => {
    assert.ok(st.dead, JSON.stringify(st));
    st = null;
  });
  for (let i = 0; i < 20; i += 1) await step(-23.55, -46.63, 300, 1);
  check('stream: ... and nothing is asked while it is down', () => assert.equal(asked.length, during));
  clock += 121000;
  st = await step(-23.55, -46.63, 300, 40);
  check('stream: ... and after two minutes it fills in after all', () => {
    assert.ok(!st.dead && st.near >= 1 && st.buildings > 0, JSON.stringify(st));
  });
  stream.destroy();
  check('stream: destroy leaves nothing standing', () => assert.equal(standing.size, 0));

  // Over Schiphol, with PDOK standing, nothing is downloaded: every tile in
  // reach is the Netherlands', and fetching it only to drop every building
  // in it is megabytes for nothing. Over Brussels the tiles are asked for.
  const dutch = createBuildingStream(viewer, { owned: () => ({ boxes: [], netherlands: true }), loader });
  const ask = asked.length;
  for (let i = 0; i < 20; i += 1) {
    clock += 150;
    dutch.update(52.31, 4.76, 0, 300);
    await settle();
  }
  check('stream: over Schiphol no tile is fetched, and the cells still settle', () => {
    assert.equal(asked.length, ask);
    const s = dutch.state();
    assert.ok(s.cells > 0 && s.near + s.far === s.cells && s.buildings === 0, JSON.stringify(s));
  });
  for (let i = 0; i < 5; i += 1) {
    clock += 150;
    dutch.update(50.85, 4.35, 0, 300);
    await settle();
  }
  check('stream: ... and over Brussels they are', () => assert.ok(asked.length > ask));
  dutch.destroy();
}

// ---- The real archive, at six very different places.
if (process.argv.includes('--live')) {
  const PLACES = {
    'Lagos (DNMM)': [6.5244, 3.3792],
    'Nairobi': [-1.2864, 36.8172],
    'São Paulo (SBSP)': [-23.5505, -46.6333],
    'Tokyo': [35.6812, 139.7671],
    'Reykjavík (BIRK)': [64.1466, -21.9426],
    'Gap, Hautes-Alpes': [44.5594, 6.0786],
  };
  let wire = 0;
  const counting = async (url, options) => {
    const res = await fetch(url, options);
    const body = await res.arrayBuffer();
    wire += Number(res.headers.get('content-length')) || body.byteLength;
    return new Response(body, { status: res.status, headers: res.headers });
  };
  const loader = createLoader({ fetchImpl: counting });
  console.log('\nlive, one tile per zoom per place (cap 2000 near, 700 far):');
  for (const [name, [lat, lon]] of Object.entries(PLACES)) {
    const row = [];
    for (const [z, cap] of [[14, 2000], [13, 700]]) {
      const { x, y } = tileAt(lat, lon, z);
      wire = 0;
      const t0 = performance.now();
      const got = await loader.load({ z, x, y, cap }, undefined);
      const ms = performance.now() - t0;
      const tall = got.filter((b) => b.h >= 20).length;
      const hs = got.map((b) => b.h).sort((a, b) => a - b);
      row.push(`z${z} ${got.length} kept, ${tall} ≥20 m, median ${hs[hs.length >> 1]?.toFixed(1) ?? '-'} m, ${(wire / 1024).toFixed(0)} kB, ${ms.toFixed(0)} ms`);
      if (z === 14 && got.length < 100) {
        failures += 1;
        console.log(`FAIL  ${name}: only ${got.length} buildings in the tile under the city`);
      }
    }
    console.log(`  ${name.padEnd(20)} ${row.join(' | ')}`);
  }
}

if (failures) {
  console.log(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall passed');
