// Lights at night anywhere, checked without a browser.
//
//   node scripts/test-streets.mjs           offline, seconds
//   node scripts/test-streets.mjs --live    and OpenFreeMap's real tiles
//
// Three things the night everywhere is made of, each tested for what a
// picture cannot prove:
//
// - streettiles.js: which roads get lamps and where — only in built-up land,
//   forty metres apart, inside the tile square, never in a tunnel or on a
//   service road, thinned evenly to a cap;
// - streetlights.js: nothing fetched by day or high up, bounded at night,
//   a dead service left alone, a baked field's own lamps left alone;
// - nightfield.js: a field's taxiways and aprons, from the pavement payload,
//   come out like the baked nightscape of the same field.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { streetLamps, createStreetLoader, LAMP_SPACING_M } from '../src/fly/streettiles.js';
import { fieldFromPaving } from '../src/fly/nightfield.js';
import { tileAt, tileBounds } from '../src/fly/vectortile.js';

const realNow = performance.now.bind(performance);
let bad = 0;
const check = async (what, fn) => {
  try {
    await fn();
    console.log(`ok    ${what}`);
  } catch (error) {
    bad += 1;
    console.log(`FAIL  ${what}\n      ${error.message}`);
  }
};

// ---- A tiny vector-tile writer, enough for a test tile.
const varint = (n, out) => {
  let v = n;
  while (v >= 0x80) { out.push((v % 128) | 0x80); v = Math.floor(v / 128); }
  out.push(v);
};
const zz = (n) => (n < 0 ? -2 * n - 1 : 2 * n);
const field = (num, wire, out) => varint(num * 8 + wire, out);
const bytesOf = (num, payload, out) => { field(num, 2, out); varint(payload.length, out); out.push(...payload); };
const text = (s) => [...new TextEncoder().encode(s)];
/** Geometry commands for lines (type 2) or rings (type 3). */
function geometry(parts, closed) {
  const out = [];
  let x = 0;
  let y = 0;
  for (const part of parts) {
    varint((1 & 7) | (1 << 3), out);
    varint(zz(part[0][0] - x), out); varint(zz(part[0][1] - y), out);
    [x, y] = part[0];
    const rest = part.slice(1);
    varint((2 & 7) | (rest.length << 3), out);
    for (const [px, py] of rest) {
      varint(zz(px - x), out); varint(zz(py - y), out);
      x = px; y = py;
    }
    if (closed) varint(7 | (1 << 3), out);
  }
  return out;
}
/** layers: { name: [{type: 2|3, props: {k: string}, parts: [[[x, y], ...]]}] } */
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
      bytesOf(4, geometry(f.parts, f.type === 3), feature);
      bytesOf(2, feature, layer);
    }
    for (const k of keys) bytesOf(3, text(k), layer);
    for (const v of values) { const value = []; bytesOf(1, text(v), value); bytesOf(4, value, layer); }
    field(5, 0, layer); varint(extent, layer);
    field(15, 0, layer); varint(2, layer);
    bytesOf(3, layer, out);
  }
  return new Uint8Array(out);
}

// A zoom-13 tile at 45° N: about 3.46 km across, so 4096 units are 0.85 m.
const Z = 13;
const { x: TX, y: TY } = tileAt(45, 6, Z);
const [S, , N] = tileBounds(Z, TX, TY);
const tileM = (40075016.686 * Math.cos((((S + N) / 2) * Math.PI) / 180)) / 2 ** Z;
const unitM = tileM / 4096;
// A town in the western half; the eastern half is fields.
const town = [[[0, 0], [2048, 0], [2048, 4096], [0, 4096]]];
// Written clockwise on screen (MVT's y runs down), which is what an outer
// ring is; the other way round it would be a hole.
const road = (cls, y, extra = {}) => ({ type: 2, props: { class: cls, ...extra }, parts: [[[-200, y], [4300, y]]] });
const bytes = tile({
  landuse: [
    { type: 3, props: { class: 'residential' }, parts: town },
    { type: 3, props: { class: 'farmland' }, parts: [[[2048, 0], [4096, 0], [4096, 4096], [2048, 4096]]] },
  ],
  transportation: [
    road('minor', 500),
    road('primary', 1500),
    road('service', 2500),
    road('minor', 3000, { brunnel: 'tunnel' }),
    road('path', 3500),
  ],
});

await check('streets: lamps only on lit roads, only in town', () => {
  const r = streetLamps(bytes, Z, TX, TY, { cap: 1e6 });
  // Two lit roads across the town half (2048 units, about 1.74 km): one
  // lamp every forty metres on each.
  const each = Math.floor((2048 * unitM) / LAMP_SPACING_M);
  assert.ok(Math.abs(r.count - 2 * each) <= 2, `${r.count} lamps for ${2 * each} expected`);
  const [, west, , east] = tileBounds(Z, TX, TY);
  const mid = west + (east - west) / 2;
  for (let k = 0; k < r.count; k += 1) {
    assert.ok(r.lamps[k * 2 + 1] >= west && r.lamps[k * 2 + 1] <= mid + 1e-9, 'a lamp outside the town');
  }
});

await check('streets: forty metres apart, inside the tile, and the same lamps twice', () => {
  const a = streetLamps(bytes, Z, TX, TY, { cap: 1e6 });
  const b = streetLamps(bytes, Z, TX, TY, { cap: 1e6 });
  assert.deepEqual([...a.lamps], [...b.lamps]);
  assert.deepEqual([...a.led], [...b.led]);
  const [south, west, north, east] = tileBounds(Z, TX, TY);
  for (let k = 0; k < a.count; k += 1) {
    const lat = a.lamps[k * 2];
    const lon = a.lamps[k * 2 + 1];
    assert.ok(lat >= south && lat <= north && lon >= west && lon <= east);
  }
  const gap = (a.lamps[3] - a.lamps[1]) * 111320 * Math.cos((a.lamps[0] * Math.PI) / 180);
  assert.ok(Math.abs(gap - LAMP_SPACING_M) < 0.5, `${gap.toFixed(2)} m between two lamps`);
  const leds = a.led.reduce((s, v) => s + v, 0) / a.count;
  assert.ok(leds > 0.15 && leds < 0.55, `LED share ${leds.toFixed(2)}`);
});

await check('streets: thinned evenly to the cap, not cut off at the first road', () => {
  const r = streetLamps(bytes, Z, TX, TY, { cap: 30 });
  assert.equal(r.count, 30);
  const lats = new Set();
  for (let k = 0; k < r.count; k += 1) lats.add(r.lamps[k * 2].toFixed(4));
  assert.equal(lats.size, 2, 'both roads keep lamps');
  const full = streetLamps(bytes, Z, TX, TY, { cap: 1e6 });
  assert.equal(r.litKm, full.litKm, 'litKm is about the road, not the cap');
});

await check('streets: no town, no lamps', () => {
  const empty = tile({ transportation: [road('minor', 500), road('primary', 1500)] });
  assert.equal(streetLamps(empty, Z, TX, TY).count, 0);
});

await check('streets: the loader — a missing tile is empty, a missing service is fatal', async () => {
  const fetched = [];
  const good = createStreetLoader({
    fetchImpl: async (url) => {
      fetched.push(url);
      if (url.endsWith('/planet')) return { ok: true, json: async () => ({ tiles: ['https://t.example/p/{z}/{x}/{y}.pbf'] }) };
      if (url.includes(`/${Z}/${TX}/${TY}.pbf`)) return { ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(0) };
      return { ok: false, status: 404 };
    },
  });
  const here = await good.load({ z: Z, x: TX, y: TY, cap: 1e6 });
  assert.ok(here.count > 0);
  const sea = await good.load({ z: Z, x: TX + 1, y: TY, cap: 1e6 });
  assert.equal(sea.count, 0);
  assert.equal(fetched.filter((u) => u.endsWith('/planet')).length, 1, 'the TileJSON is read once');
  const dead = createStreetLoader({ fetchImpl: async () => ({ ok: false, status: 503 }) });
  await assert.rejects(dead.load({ z: Z, x: TX, y: TY, cap: 10 }), (error) => error.fatal === true);
});

// ---- The stream, against a fake loader and a fake scene.
{
  const { EllipsoidTerrainProvider } = await import('cesium');
  const { createStreetLights } = await import('../src/fly/streetlights.js');
  let clock = 0;
  performance.now = () => clock;
  const standing = new Set();
  const viewer = {
    isDestroyed: () => false,
    terrainProvider: new EllipsoidTerrainProvider(),
    scene: { primitives: { add(p) { standing.add(p); return p; }, remove(p) { standing.delete(p); return true; } } },
  };
  const asked = [];
  let failing = 0;
  // Every cell gets a 10 × 10 grid of lamps over its middle.
  const loader = {
    async load({ z, x, y, cap }) {
      asked.push(`${z}/${x}/${y}`);
      if (failing > 0) {
        failing -= 1;
        const error = new Error('service down');
        error.fatal = true;
        throw error;
      }
      const [s, w, n, e] = tileBounds(z, x, y);
      const many = Math.min(cap, 100);
      const lamps = new Float64Array(many * 2);
      for (let i = 0; i < many; i += 1) {
        lamps[i * 2] = s + ((n - s) * (0.05 + 0.09 * Math.floor(i / 10)));
        lamps[i * 2 + 1] = w + ((e - w) * (0.05 + 0.09 * (i % 10)));
      }
      return { lamps, led: new Uint8Array(many), count: many, litKm: 4 };
    },
  };
  let box = null;
  const owned = () => (box ? { key: 'box', has: (lat, lon) => lat >= box[0] && lat <= box[2] && lon >= box[1] && lon <= box[3] } : { key: '', has: () => false });
  const streets = createStreetLights(viewer, { owned, loader });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const step = async (lat, lon, night, agl = 300, rounds = 3) => {
    for (let i = 0; i < rounds; i += 1) {
      clock += 250;
      streets.update(lat, lon, night, agl);
      for (let k = 0; k < 4; k += 1) await settle();
    }
    return streets.state();
  };

  let st = await step(45, 6, 0, 300, 10);
  await check('stream: nothing is fetched by day', () => {
    assert.equal(asked.length, 0);
    assert.equal(st.cells, 0);
  });
  st = await step(45, 6, 1, 300, 30);
  await check(`stream: after dark the cells round the aeroplane light up (${st.cells} cells, ${st.lamps} lamps)`, () => {
    assert.ok(st.cells >= 1 && st.cells <= 8, JSON.stringify(st));
    assert.equal(st.built, st.cells);
    assert.equal(st.lamps, st.cells * 100);
    assert.equal(standing.size, st.cells);
  });
  // Across 30 km of country and back: bounded all the way.
  let most = 0;
  for (let i = 0; i <= 60; i += 1) {
    const t = i <= 30 ? i / 30 : (60 - i) / 30;
    const s = await step(45 + 0.27 * t, 6, 1, 300, 1);
    most = Math.max(most, s.cells, standing.size);
  }
  await check(`stream: bounded on a flight across country (at most ${most} cells)`, () => assert.ok(most <= 8));
  st = await step(45, 6, 1, 300, 30);
  const before = st.lamps;
  box = [44.9, 5.9, 45.1, 6.1];
  st = await step(45, 6, 1, 300, 30);
  await check('stream: where a baked field has its own lamps, none are laid', () => {
    assert.ok(before > 0 && st.lamps < before, `${before} → ${st.lamps}`);
    for (const p of standing) {
      for (let k = 0; k < p.length; k += 1) {
        const c = p.get(k).position;
        const lat = Math.asin(c.z / Math.hypot(c.x, c.y, c.z)) * (180 / Math.PI);
        const lon = Math.atan2(c.y, c.x) * (180 / Math.PI);
        assert.ok(!(lat >= 44.9 && lat <= 45.1 && lon >= 5.9 && lon <= 6.1), `${lat}, ${lon} inside the box`);
      }
    }
  });
  box = null;
  st = await step(45, 6, 0, 300, 3);
  await check('stream: by day what stands is hidden, not thrown away', () => {
    assert.equal(st.lamps, 0);
    assert.ok(st.cells > 0 && [...standing].every((p) => !p.show));
  });
  const n = asked.length;
  st = await step(45, 6, 1, 4000, 5);
  await check('stream: above 3,000 m nothing stands and nothing is fetched', () => {
    assert.equal(st.cells, 0);
    assert.equal(standing.size, 0);
    assert.equal(asked.length, n);
  });
  failing = 2;
  st = await step(-1.29, 36.82, 1, 300, 6);
  const during = asked.length;
  for (let i = 0; i < 20; i += 1) await step(-1.29, 36.82, 1, 300, 1);
  await check('stream: a dead service is not hammered', () => {
    assert.ok(streets.state().dead);
    assert.equal(asked.length, during);
  });
  clock += 121000;
  st = await step(-1.29, 36.82, 1, 300, 40);
  await check('stream: ... and after two minutes it lights up after all', () => assert.ok(st.lamps > 0, JSON.stringify(st)));
  streets.destroy();
  await check('stream: destroy leaves nothing standing', () => assert.equal(standing.size, 0));
}

// ---- A field lit from its pavement, against the baked file of the same field.
await check('field: Schiphol from its pavement looks like Schiphol baked', () => {
  const paving = JSON.parse(readFileSync('public/fly/paving/EHAM.json', 'utf8'));
  const baked = JSON.parse(readFileSync('public/fly/nightscape/EHAM.json', 'utf8'));
  const airport = { ident: 'EHAM', lat: baked.lat, lon: baked.lon };
  const lit = fieldFromPaving(paving, airport);
  assert.equal(lit.from, 'paving');
  const metres = (lines) => lines.reduce((sum, line) => {
    for (let i = 1; i < line.length; i += 1) {
      sum += Math.hypot((line[i][0] - line[i - 1][0]) * 111320,
        (line[i][1] - line[i - 1][1]) * 111320 * Math.cos((line[i][0] * Math.PI) / 180));
    }
    return sum;
  }, 0);
  const a = metres(lit.taxiways);
  const b = metres(baked.taxiways);
  console.log(`      taxiways ${(a / 1000).toFixed(1)} km against ${(b / 1000).toFixed(1)} km baked, `
    + `${lit.floods.length} masts against ${baked.floods.length}`);
  assert.ok(a > 0.7 * b && a < 1.4 * b, 'taxiway length');
  assert.ok(lit.floods.length > 0.7 * baked.floods.length && lit.floods.length < 1.4 * baked.floods.length, 'masts');
  assert.deepEqual(lit.holds, []);
});

await check('field: drawn runways and taxiway outlines carry no lamps; nothing to light is null', () => {
  const airport = { ident: 'XXXX', lat: 45, lon: 6 };
  const line = [[45, 6], [45.001, 6.001], [45.002, 6.001]];
  assert.equal(fieldFromPaving({ surfaces: [{ kind: 'runway', drawn: true, points: line }] }, airport), null);
  assert.equal(fieldFromPaving({ surfaces: [{ kind: 'taxiway', area: true, points: [...line, line[0]] }] }, airport), null);
  assert.equal(fieldFromPaving({ surfaces: [] }, airport), null);
  const one = fieldFromPaving({ surfaces: [{ kind: 'taxiway', area: false, points: line }] }, airport);
  assert.equal(one.taxiways.length, 1);
  assert.equal(one.icao, 'XXXX');
});

// ---- The real tiles, at five very different places.
if (process.argv.includes('--live')) {
  const PLACES = {
    Gap: [44.559, 6.079], Lagos: [6.5244, 3.3792], Reykjavik: [64.1466, -21.9426],
    Tokyo: [35.68, 139.76], Nairobi: [-1.286, 36.817],
  };
  let wire = 0;
  const loader = createStreetLoader({
    fetchImpl: async (url, init) => {
      const res = await fetch(url, init);
      const length = Number(res.headers.get('content-length'));
      if (Number.isFinite(length)) wire += length;
      return res;
    },
  });
  for (const [name, [lat, lon]] of Object.entries(PLACES)) {
    const { x, y } = tileAt(lat, lon, 13);
    const before = wire;
    const t0 = realNow();
    const r = await loader.load({ z: 13, x, y, cap: 4000 });
    console.log(`      ${name}: ${r.count} lamps, ${r.litKm.toFixed(0)} km of street lit, `
      + `${((wire - before) / 1024).toFixed(0)} kB on the wire, ${(realNow() - t0).toFixed(0)} ms`);
  }
}

console.log(bad ? `\n${bad} failed` : '\nall passed');
process.exit(bad ? 1 : 0);
