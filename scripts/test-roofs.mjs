#!/usr/bin/env node
// Sloping roofs: is it a roof, and does it sit on its house?
//
//   npm run test:roofs            # seconds, no network
//   npm run test:roofs -- --live  # and a real tile at each of twelve towns
//
// Offline, on houses drawn here in metres and turned any way round:
//   - the slopes cover the footprint, whole, with nothing overlapping;
//   - the ridge is at the height the building had, and nothing is above it;
//   - the end walls close what the slopes leave open;
//   - an L gets two ridges and the wing's runs into the main roof's slope;
//   - what the data says about the roof wins, and Cairo stays flat;
//   - the mesh handed to Cesium faces outward and stands where the house does.
//
// `--live` reads one Overture tile a town and prints how many buildings get
// a slope, the triangles each costs and the time it took: the numbers in
// docs/buildings.md.
import assert from 'node:assert/strict';
import { Cartesian3, Cartographic, Color } from 'cesium';
import { degreeMetres, roofOf, slopingShare, steepness } from '../src/fly/roofs.js';
import { roofGeometry } from '../src/fly/roofmesh.js';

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

const MUNICH = [48.1, 11.75];
/** A footprint in metres as the stream hands it over, turned `deg` degrees. */
function ring(metres, [lat, lon] = MUNICH, deg = 0) {
  const [perLat, perLon] = degreeMetres(lat);
  const c = Math.cos((deg * Math.PI) / 180);
  const s = Math.sin((deg * Math.PI) / 180);
  return metres.flatMap(([x, y]) => [lon + (x * c - y * s) / perLon, lat + (x * s + y * c) / perLat]);
}
const tris = (cap) => Array.from({ length: cap.xyz.length / 9 }, (_, i) => [0, 3, 6].map((k) => [...cap.xyz.subarray(i * 9 + k, i * 9 + k + 3)]));
const flatArea = ([a, b, c]) => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
const top = (cap) => Math.max(...tris(cap).flat().map((p) => p[2]));
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a}, not ${b}`);

const HOUSE = [[0, 0], [12, 0], [12, 8], [0, 8]];
const PORCH = [[0, 0], [12, 0], [12, 6], [8, 6], [8, 8], [0, 8]]; // fills 92 %
const NOTCHED = [[0, 0], [12, 0], [12, 5], [8, 5], [8, 8], [0, 8]]; // 87.5 %
const ELL = [[0, 0], [16, 0], [16, 8], [6, 8], [6, 15], [0, 15]];

check('a gable: two slopes over the whole house, ridge at its height, ends closed', () => {
  for (const deg of [0, 17, 90, 133, 260]) {
    const cap = roofOf(ring(HOUSE, MUNICH, deg), { h: 8, shape: 'gabled' });
    const all = tris(cap);
    const slopes = all.slice(0, cap.slopes);
    near(slopes.reduce((n, t) => n + flatArea(t), 0), 96, 0.5, 'm2 covered');
    near(cap.eave + top(cap), 8, 0.01, 'ridge');
    assert.ok(cap.eave >= 4, `walls of ${cap.eave}`);
    // Two end walls, each a triangle as wide as the house and as high as the roof.
    const ends = all.slice(cap.slopes).reduce((n, [a, b, c]) => n
      + Math.hypot(...[0, 1, 2].map((i) => {
        const [j, k] = [(i + 1) % 3, (i + 2) % 3];
        return (b[j] - a[j]) * (c[k] - a[k]) - (b[k] - a[k]) * (c[j] - a[j]);
      })) / 2, 0);
    near(ends, 8 * top(cap), 0.2, 'm2 of end wall');
  }
});

check('the same house whichever way round and whether or not its outline is closed', () => {
  const one = roofOf(ring(HOUSE), { h: 8, shape: 'gabled' });
  for (const other of [ring([...HOUSE, HOUSE[0]]), ring([HOUSE[0], ...HOUSE.slice(1).reverse()])]) {
    const cap = roofOf(other, { h: 8, shape: 'gabled' });
    assert.equal(cap.xyz.length, one.xyz.length);
    near(cap.eave, one.eave, 0.001, 'eaves');
  }
});

check('hipped: four slopes, no end walls, and it still covers the house', () => {
  const cap = roofOf(ring(HOUSE, MUNICH, 30), { h: 8, shape: 'hipped' });
  assert.equal(cap.slopes, 6);
  assert.equal(cap.xyz.length, 6 * 9);
  near(tris(cap).reduce((n, t) => n + flatArea(t), 0), 96, 0.5, 'm2 covered');
});

check('a recessed door goes under straight eaves, a real notch does not', () => {
  const cover = (shape) => {
    const cap = roofOf(ring(shape), { h: 7, shape: 'gabled' });
    return tris(cap).slice(0, cap.slopes).reduce((n, t) => n + flatArea(t), 0);
  };
  near(cover(PORCH), 96, 0.5, 'm2 over the porch as well');
  near(cover(NOTCHED), 84, 0.5, 'm2, the footprint only');
});

check('an L: two ridges, and the wing\'s ends on the main roof\'s slope', () => {
  for (const deg of [0, 41, 200]) {
    const cap = roofOf(ring(ELL, MUNICH, deg), { h: 8, shape: 'gabled' });
    assert.ok(cap, 'has a roof');
    const c = Math.cos((-deg * Math.PI) / 180);
    const s = Math.sin((-deg * Math.PI) / 180);
    const slopes = tris(cap).slice(0, cap.slopes).map((t) => t.map(([x, y, z]) => [x * c - y * s, x * s + y * c, z]));
    const points = slopes.flat();
    near(Math.max(...points.map((p) => p[2])), 8 - cap.eave, 0.01, 'main ridge');
    // The wing is 6 m wide against 8: its ridge is three quarters as high,
    // and runs 3 m past the join, where the main slope has come up to it.
    const wing = points.filter((p) => Math.abs(p[0] - 3) < 0.05 && p[1] > 4.5);
    near(Math.max(...wing.map((p) => p[2])), (8 - cap.eave) * 0.75, 0.05, 'wing ridge');
    near(Math.min(...wing.filter((p) => p[2] > 0.1).map((p) => p[1])), 5, 0.1, 'where it meets the slope');
  }
});

check('what stays flat: towers, halls, garages, what is tagged flat, a sliver', () => {
  assert.equal(roofOf(ring(HOUSE), { h: 30, shape: 'gabled' }), null);
  assert.equal(roofOf(ring(HOUSE.map(([x, y]) => [x * 5, y * 5])), { h: 9 }), null);
  assert.equal(roofOf(ring(HOUSE), { h: 7, kind: 'garage' }), null);
  assert.equal(roofOf(ring(HOUSE), { h: 7, shape: 'flat' }), null);
  assert.equal(roofOf(ring([[0, 0], [12, 0], [12, 2], [0, 2]]), { h: 7, shape: 'gabled' }), null);
  assert.equal(roofOf(ring(HOUSE.slice(0, 3)), { h: 7, shape: 'gabled' }), null);
});

check('where: towns of tiles and towns of terraces', () => {
  for (const [name, lat, lon, slopes] of [
    ['Munich', 48.1, 11.6, true], ['London', 51.45, -0.3, true], ['Denver', 39.7, -105, true], ['San Diego', 32.8, -117.1, true],
    ['El Paso', 31.8, -106.4, true], ['Sydney', -33.9, 151, true], ['Nairobi', -1.3, 36.8, true], ['Jakarta', -6.2, 106.8, true],
    ['Tokyo', 35.6, 139.7, true], ['Istanbul', 41, 28.9, true], ['Chambery', 45.6, 5.9, true],
    ['Cairo', 30, 31.3, false], ['Riyadh', 24.7, 46.7, false], ['Delhi', 28.6, 77.1, false], ['Mexico City', 19.4, -99.1, false],
    ['Lima', -12, -77, false], ['Marrakech', 31.6, -8, false], ['Athens', 38, 23.8, false], ['Tunis', 36.8, 10.2, false],
  ]) assert.equal(slopingShare(lat, lon) > 0.5, slopes, `${name}: ${slopingShare(lat, lon)}`);
  const got = (lat, lon) => {
    let n = 0;
    for (let i = 0; i < 500; i += 1) if (roofOf(ring(HOUSE, [lat + i * 0.0003, lon]), { h: 7 })) n += 1;
    return n / 500;
  };
  near(got(48.1, 11.6), 0.92, 0.05, 'share in Munich');
  near(got(30, 31.3), 0.07, 0.05, 'share in Cairo');
  assert.ok(steepness(53, 10) > 0.7 && steepness(41, 14) < 0.45);
});

check('the mesh: on its house to the centimetre, and facing outward', () => {
  const at = [46.02, 7.75];
  const outline = ring(HOUSE, at, 25);
  const cap = roofOf(outline, { h: 8, shape: 'gabled' });
  const g = roofGeometry([{ cap, ground: 1600, colour: new Color(0.6, 0.3, 0.2, 0.5) }]);
  const v = g.attributes.position.values;
  const nrm = g.attributes.normal.values;
  assert.equal(v.length, cap.xyz.length);
  const corners = [];
  for (let i = 0; i < outline.length; i += 2) corners.push(Cartesian3.fromDegrees(outline[i], outline[i + 1], 1600 + cap.eave));
  const points = Array.from({ length: v.length / 3 }, (_, i) => new Cartesian3(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]));
  for (const c of corners) assert.ok(Math.min(...points.map((p) => Cartesian3.distance(p, c))) < 0.02, 'every corner of the walls has a corner of the roof');
  near(Math.max(...points.map((p) => Cartographic.fromCartesian(p).height)), 1608, 0.02, 'ridge');
  const middle = Cartesian3.multiplyByScalar(corners.reduce((a, b) => Cartesian3.add(a, b, new Cartesian3())), 0.25, new Cartesian3());
  for (let i = 0; i < points.length; i += 3) {
    const n = new Cartesian3(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]);
    near(Cartesian3.magnitude(n), 1, 1e-3, 'normal');
    const face = Cartesian3.multiplyByScalar(Cartesian3.add(Cartesian3.add(points[i], points[i + 1], new Cartesian3()), points[i + 2], new Cartesian3()), 1 / 3, new Cartesian3());
    assert.ok(Cartesian3.dot(n, Cartesian3.subtract(face, middle, new Cartesian3())) > 0, `triangle ${i / 3} faces in`);
  }
  assert.equal(roofGeometry([]), null);
});

if (process.argv.includes('--live')) {
  const { findArchives, footprints } = await import('../src/fly/buildingtiles.js');
  const { openPMTiles, tileAt } = await import('../src/fly/vectortile.js');
  const [url] = await findArchives();
  const archive = openPMTiles(url);
  const towns = {
    Munich: MUNICH, Chambery: [45.58, 5.9], London: [51.45, -0.35], Warsaw: [52.16, 21.05], Denver: [39.7, -104.95], 'Los Angeles': [33.95, -118.35],
    'Sao Paulo': [-23.62, -46.65], Kumasi: [6.7, -1.6], Cairo: [30.08, 31.3], Jakarta: [-6.25, 106.85], Tokyo: [35.62, 139.7], Auckland: [-36.95, 174.8],
  };
  await Promise.all(Object.entries(towns).map(async ([name, [lat, lon]]) => {
    const { x, y } = tileAt(lat, lon, 14);
    const all = footprints(await archive.tile(14, x, y), 14, x, y);
    const from = process.cpuUsage();
    const caps = all.map((b) => (b.rings.length === 1 && !b.cut ? roofOf(b.rings[0], b) : null)).filter(Boolean);
    const spent = process.cpuUsage(from);
    const each = caps.reduce((n, c) => n + c.xyz.length / 9, 0) / (caps.length || 1);
    console.log(`      ${name}: ${caps.length} of ${all.length} buildings slope (${Math.round((100 * caps.length) / all.length)} %), ${each.toFixed(1)} triangles each, ${((spent.user + spent.system) / 1000).toFixed(0)} ms`);
    if (caps.some((c) => !c.xyz.every(Number.isFinite) || !(c.eave > 2))) { failures += 1; console.log(`FAIL  ${name}: a roof that is no roof`); }
  }));
}

console.log(failures ? `\n${failures} failed` : '\nall good');
process.exit(failures ? 1 : 0);
