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
import { clipRing, decodeTile, ringArea, tileAt, tileBounds, tileId, tileToLonLat } from '../src/fly/vectortile.js';
import {
  createLoader, footprints, heightOf, inNetherlands, onRunway, plan, runwayStrips, tilesOf, wallDepth,
} from '../src/fly/buildingtiles.js';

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
  assert.equal(wallDepth(0, 300, 100), 1.5, 'level ground');
  assert.ok(wallDepth(100, 300, 100) > 7 && wallDepth(100, 300, 100) < 10, 'a villa on a one-in-three slope');
  assert.equal(wallDepth(400, 300, 4000), 13.5, 'never a tower');
  assert.equal(heightOf({ height: 9999, num_floors: 10 }, 500), 31.5, 'nonsense height ignored');
  assert.equal(heightOf({ class: 'church' }, 500), 16);
  assert.equal(heightOf({}, 40), 4.5, 'a small untyped roof is one storey');
  assert.equal(heightOf({}, 2000), 9);
});

// ---- Runway markings traced as roofs.
// A tile with three buildings in a row, each tagged with where its outline
// came from: traced by Google, drawn in OSM, traced by Microsoft.
function sourcedTile(rows) {
  const layer = [];
  bytesOf(1, str('building'), layer);
  rows.forEach(([, ring], i) => bytesOf(2, feature([0, i], [ring]), layer));
  bytesOf(3, str('@geometry_source'), layer);
  for (const [source] of rows) { const v = []; bytesOf(1, str(source), v); bytesOf(4, v, layer); }
  field(5, 0, layer); varint(4096, layer);
  field(15, 0, layer); varint(2, layer);
  const out = [];
  bytesOf(3, layer, out);
  return new Uint8Array(out);
}
const box = (u, v) => [[u, v], [u + 100, v], [u + 100, v + 100], [u, v + 100]];

check('onRunway: the runway and twenty metres either side, thirty past the ends', () => {
  // A 2,000 m runway due east from 0,0 on the equator, 45 m wide.
  const m = 1 / 111320;
  const [strip] = runwayStrips([{ runways: [{ leLat: 0, leLon: 0, heLat: 0, heLon: 2000 * m, lengthFt: 2000 / 0.3048, widthFt: 45 / 0.3048, surface: 'hard' }] }], [-0.1, -0.1, 0.1, 0.1]);
  assert.ok(Math.abs(strip.half - 42.5) < 1e-9, `${strip.half}`);
  assert.ok(onRunway(0, 1000 * m, [strip]), 'the middle');
  assert.ok(onRunway(40 * m, 1000 * m, [strip]), '40 m off the centreline');
  assert.ok(!onRunway(45 * m, 1000 * m, [strip]), '45 m off it');
  assert.ok(!onRunway(-120 * m, 1000 * m, [strip]), 'the apron');
  assert.ok(onRunway(0, -25 * m, [strip]) && onRunway(0, 2025 * m, [strip]), '25 m past either end');
  assert.ok(!onRunway(0, -35 * m, [strip]) && !onRunway(0, 2035 * m, [strip]), '35 m past either end');
  assert.ok(!onRunway(0, 1000 * m, []));
});

check('runwayStrips: only runways that can say where they are, and only near the tile', () => {
  const m = 1 / 111320;
  const rw = (over) => ({ leLat: 0, leLon: 0, heLat: 0, heLon: 2000 * m, lengthFt: 6562, widthFt: 148, surface: 'hard', ...over });
  const strips = (r, bounds = [-0.1, -0.1, 0.1, 0.1]) => runwayStrips([{ runways: [r] }], bounds).length;
  assert.equal(strips(rw({})), 1);
  assert.equal(strips(rw({ surface: 'other' })), 1, 'concrete the index files as other');
  assert.equal(strips(rw({ surface: 'soft' })), 0, 'grass');
  assert.equal(strips(rw({ heLon: 70 })), 0, 'two ends on two continents');
  assert.equal(strips(rw({ heLon: 0 })), 0, 'one end twice');
  assert.equal(strips(rw({ lengthFt: 16000 })), 0, 'ends that do not measure the declared length');
  assert.equal(strips(rw({ leLat: NaN })), 0);
  assert.equal(strips(rw({}), [1, 1, 1.1, 1.1]), 0, 'a tile a hundred kilometres away');
  assert.equal(runwayStrips([{ runways: [rw({ widthFt: 0 })] }], [-0.1, -0.1, 0.1, 0.1])[0].half, 35, 'no width: 30 m');
  assert.deepEqual(runwayStrips(null, [0, 0, 1, 1]), []);
});

check('footprints: a traced roof on a runway goes, a mapped one and one beside it stay', () => {
  const { x, y } = tileAt(-34.0056, 22.3789, 14);
  const bytes = sourcedTile([
    ['Google Open Buildings', box(1000, 2000)],
    ['OpenStreetMap', box(1500, 2000)],
    ['Microsoft ML Buildings', box(2000, 2000)],
    ['Microsoft ML Buildings', box(2000, 3000)],
  ]);
  // A runway through the middle of the first three, east-west.
  const [w] = tileToLonLat(14, x, y, 500, 2050, 4096);
  const [e, lat] = tileToLonLat(14, x, y, 2500, 2050, 4096);
  const length = (e - w) * 111320 * Math.cos((lat * Math.PI) / 180);
  const strips = runwayStrips([{ runways: [{ leLat: lat, leLon: w, heLat: lat, heLon: e, lengthFt: length / 0.3048, widthFt: 148, surface: 'hard' }] }], tileBounds(14, x, y));
  assert.equal(strips.length, 1);
  assert.equal(footprints(bytes, 14, x, y).length, 4, 'without runways, all four');
  const kept = footprints(bytes, 14, x, y, { runways: strips });
  assert.equal(kept.length, 2, 'the OSM one on the runway and the traced one beside it');
  assert.ok(kept.some((b) => onRunway(b.lat, b.lon, strips)), 'the OSM one is still on it');
  assert.equal(kept.filter((b) => !onRunway(b.lat, b.lon, strips)).length, 1);
  // Dropped before the cap: the cap is not spent on markings.
  assert.equal(footprints(bytes, 14, x, y, { runways: strips, cap: 2 }).length, 2);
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
    async load({ z, x, y, boxes, runways }) {
      asked.push({ z, x, y, boxes, runways });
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
  // The runways near a tile, asked for with the tile's bounds.
  const bounded = [];
  const runways = (bounds) => { bounded.push(bounds); return [{ lat1: 0, lon1: 0, lat2: 0, lon2: 0.01, half: 42 }]; };
  const stream = createBuildingStream(viewer, { owned, runways, loader });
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
  check('stream: ... and the runways near each tile, asked for with its bounds', () => {
    assert.ok(asked.every((a) => a.runways?.length === 1 && a.runways[0].half === 42));
    assert.equal(bounded.length, asked.length);
    for (const [i, a] of asked.entries()) assert.deepEqual(bounded[i], tileBounds(a.z, a.x, a.y));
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

  // After dark the streamed buildings have lit windows, the baked towns'
  // kind; by day none are made at all, and at dusk they follow the hour.
  const night = createBuildingStream(viewer, { owned: () => ({ boxes: [], netherlands: false }), loader });
  const at = async (n, rounds) => {
    for (let i = 0; i < rounds; i += 1) {
      clock += 150;
      night.update(6.45, 3.30, n, 300);
      await settle();
      await settle();
    }
    return night.state();
  };
  let day = await at(0, 40);
  const points = () => [...standing].filter((p) => typeof p.get === 'function' && !p.geometryInstances);
  check('stream: by day no window is made', () => {
    assert.ok(day.buildings > 0, JSON.stringify(day));
    assert.equal(day.windows, 0);
    assert.equal(points().length, 0);
  });
  const dark = await at(1, 60);
  check(`stream: after dark the standing buildings have lit windows (${dark.windows})`, () => {
    assert.ok(dark.windows > 0, JSON.stringify(dark));
    // Each fake building is a 22 m square of 10 m: 2 windows a side, 3 floors.
    assert.ok(dark.windows <= dark.buildings * 24, `${dark.windows} for ${dark.buildings} buildings`);
    for (const p of points()) assert.ok(p.length <= 1800);
  });
  day = await at(0, 3);
  check('stream: ... and at dawn they go out', () => {
    assert.equal(day.windows, 0);
    assert.ok(points().every((p) => !p.show));
  });
  night.destroy();
  check('stream: ... and destroy takes the windows too', () => assert.equal(standing.size, 0));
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

// ---- How many footprints stand on runways, at ordinary fields everywhere.
//
//   npm run test:buildings -- --runways [per continent, default 6] [seed]
//
// A seeded draw of hard-runway fields of 4,000 ft or more from the index, the
// same number on each continent, and every zoom-14 tile a runway crosses
// read once (tens of range requests, not a crawl). It counts the footprints
// whose middle is on a runway strip, with and without the runway filter;
// what is left after it is what OSM mappers put there.
if (process.argv.includes('--runways')) {
  const at = process.argv.indexOf('--runways');
  const per = Number(process.argv[at + 1]) || 6;
  const seed0 = Number(process.argv[at + 2]) || 11;
  const { readFileSync } = await import('node:fs');
  const index = JSON.parse(readFileSync(new URL('../public/airports/index.json', import.meta.url), 'utf8'));
  const airports = index.airports.map(([ident, name, lat, lon, , country, rows]) => ({
    ident, name, lat, lon, country,
    runways: rows.map(([leLat, leLon, heLat, heLon, lengthFt, widthFt, surface]) => ({ leLat, leLon, heLat, heLon, lengthFt, widthFt, surface })),
  }));
  const continent = ({ lat, lon }) => {
    if (lon < -30) return lat > 13 ? 'N America' : 'S America';
    if (lon > 110 && lat < -10) return 'Oceania';
    if (lat < 35 && lon < 52 && lon > -20) return 'Africa';
    if (lon > 40 || lat < 35) return 'Asia';
    return 'Europe';
  };
  const pools = {};
  for (const a of airports) {
    if (!a.runways.some((r) => r.surface === 'hard' && r.lengthFt >= 4000)) continue;
    (pools[continent(a)] ??= []).push(a);
  }
  let seed = seed0;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const draw = Object.entries(pools).sort().flatMap(([c, list]) => Array.from({ length: per }, () => [c, list[Math.floor(rnd() * list.length)]]));
  const { findArchives } = await import('../src/fly/buildingtiles.js');
  const { openPMTiles } = await import('../src/fly/vectortile.js');
  const archive = openPMTiles((await findArchives())[0]);
  const totals = {};
  let fieldsBefore = 0;
  let fieldsAfter = 0;
  console.log(`\nlive, footprints on runways, ${per} fields a continent, seed ${seed0}:`);
  for (const [c, a] of draw) {
    const all = runwayStrips([a], [-90, -180, 90, 180]);
    const tiles = new Set();
    for (const s of all) for (let t = 0; t <= 20; t += 1) {
      const { x, y } = tileAt(s.lat1 + ((s.lat2 - s.lat1) * t) / 20, s.lon1 + ((s.lon2 - s.lon1) * t) / 20, 14);
      tiles.add(`${x}/${y}`);
    }
    let before = 0;
    let after = 0;
    for (const key of tiles) {
      const [x, y] = key.split('/').map(Number);
      const strips = runwayStrips([a], tileBounds(14, x, y));
      const bytes = await archive.tile(14, x, y);
      if (!bytes) continue;
      const plain = footprints(bytes, 14, x, y, { cap: 1e6 });
      const kept = footprints(bytes, 14, x, y, { cap: 1e6, runways: strips });
      before += plain.filter((b) => onRunway(b.lat, b.lon, strips)).length;
      after += kept.filter((b) => onRunway(b.lat, b.lon, strips)).length;
    }
    totals[c] ??= { fields: 0, before: 0, after: 0, hit: 0 };
    totals[c].fields += 1;
    totals[c].before += before;
    totals[c].after += after;
    if (before) { totals[c].hit += 1; fieldsBefore += 1; }
    if (after) fieldsAfter += 1;
    if (before) console.log(`  ${c.padEnd(10)} ${a.ident.padEnd(8)} ${a.name.slice(0, 34).padEnd(34)} ${before} on the runway, ${after} after`);
  }
  for (const [c, t] of Object.entries(totals)) console.log(`  ${c.padEnd(10)} ${t.hit} of ${t.fields} fields, ${t.before} footprints on a runway, ${t.after} after`);
  const before = Object.values(totals).reduce((n, t) => n + t.before, 0);
  const after = Object.values(totals).reduce((n, t) => n + t.after, 0);
  console.log(`  all        ${fieldsBefore} of ${draw.length} fields, ${before} footprints on a runway; after: ${fieldsAfter} fields, ${after}`);
}

if (failures) {
  console.log(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall passed');
