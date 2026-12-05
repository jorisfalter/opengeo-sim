// How far the ground surface in `nightscape.js` is from the ground.
//
//   node scripts/surface-check.mjs            # every baked field
//   node scripts/surface-check.mjs LEMD LFLI  # these
//
// The lamps at a field are laid on a grid of terrain probes at most 250 m
// apart, read per lamp by bilinear interpolation. That is a compromise: a
// probe per lamp is four thousand terrain requests and makes a taxiway
// undulate with the elevation model, one height for the whole field put
// Barajas' taxiway lamps twenty metres in the air. The question this answers
// is what the compromise costs, and it is not a question a test can settle
// with a threshold, because the answer is different at Schiphol and at a
// field in the Alps.
//
// So it is a ruler, not a test: it asks the terrain service for the height at
// the position of every street lamp and every stop bar, asks the surface for
// the same point, and prints the difference. It needs the network and takes a
// minute a field, which is why it is not in CI.
//
// A lamp that reads low is the one that matters: `depthTestAgainstTerrain` is
// on, so a lamp under the drawn tile is not dim, it is gone. The numbers as
// they stood on 5 December 2026 are in `docs/flight-view.md`, under "the
// ground under them is not flat".
import { readdirSync, readFileSync } from 'node:fs';
import { CesiumTerrainProvider, sampleTerrainMostDetailed, Cartographic } from 'cesium';

const DIR = 'public/fly/nightscape';
const TERRAIN = 'https://terrain.reearth.land/cesium-mesh/ellipsoid';
// The same four numbers as nightscape.js. Change them there and here, and
// the point of this script is that you can see what the change bought.
const CELL_M = 250;
const MAX_CELLS = 48;
const PAD_M = 300;
const SLACK_M = 1;

const M_PER_DEG = 111320;
const DEG = Math.PI / 180;

const fields = process.argv.slice(2).length
  ? process.argv.slice(2).map((name) => name.toUpperCase())
  : readdirSync(DIR).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5));

const terrain = await CesiumTerrainProvider.fromUrl(TERRAIN, { requestVertexNormals: true });

/** The surface nightscape.js builds, outside a browser. */
async function surfaceFor(data) {
  const { lat, lon } = data;
  const all = { south: lat, north: lat, west: lon, east: lon };
  const widen = ([y, x]) => {
    if (y < all.south) all.south = y;
    if (y > all.north) all.north = y;
    if (x < all.west) all.west = x;
    if (x > all.east) all.east = x;
  };
  for (const line of data.taxiways ?? []) line.forEach(widen);
  for (const ring of data.terminals ?? []) ring.forEach(widen);
  for (const road of data.roads ?? []) road.line.forEach(widen);
  (data.holds ?? []).forEach(widen);
  (data.floods ?? []).forEach(widen);
  (data.lamps ?? []).forEach(widen);
  (data.obstructions ?? []).forEach(widen);
  const pad = PAD_M / M_PER_DEG;
  const south = all.south - pad;
  const north = all.north + pad;
  const west = all.west - pad / Math.cos(lat * DEG);
  const east = all.east + pad / Math.cos(lat * DEG);
  const spanN = (north - south) * M_PER_DEG;
  const spanE = (east - west) * M_PER_DEG * Math.cos(lat * DEG);
  const cell = Math.max(CELL_M, spanN / MAX_CELLS, spanE / MAX_CELLS);
  const rows = Math.max(1, Math.ceil(spanN / cell));
  const cols = Math.max(1, Math.ceil(spanE / cell));
  const grid = [];
  for (let r = 0; r <= rows; r += 1) {
    for (let c = 0; c <= cols; c += 1) {
      grid.push(Cartographic.fromDegrees(
        west + ((east - west) * c) / cols,
        south + ((north - south) * r) / rows));
    }
  }
  await sampleTerrainMostDetailed(terrain, grid);
  const h = grid.map((p) => p.height);
  const k = (r, c) => h[r * (cols + 1) + c];
  const at = (y, x) => {
    const fr = Math.min(rows, Math.max(0, ((y - south) / (north - south)) * rows));
    const fc = Math.min(cols, Math.max(0, ((x - west) / (east - west)) * cols));
    const r0 = Math.min(rows - 1, Math.floor(fr));
    const c0 = Math.min(cols - 1, Math.floor(fc));
    const ty = fr - r0;
    const tx = fc - c0;
    const lower = k(r0, c0) + (k(r0, c0 + 1) - k(r0, c0)) * tx;
    const upper = k(r0 + 1, c0) + (k(r0 + 1, c0 + 1) - k(r0 + 1, c0)) * tx;
    return lower + (upper - lower) * ty + SLACK_M;
  };
  at.probes = grid.length;
  at.cell = cell;
  return at;
}

const spread = (list) => {
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => a - b);
  const q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  return {
    n: list.length,
    median: q(0.5),
    low: q(0.05),
    high: q(0.95),
    worst: list.reduce((most, d) => (Math.abs(d) > Math.abs(most) ? d : most), 0),
    sunk: (100 * list.filter((d) => d < 0).length) / list.length,
  };
};

const show = (what, s) => {
  if (!s) { console.log(`  ${what}: geen`); return; }
  console.log(`  ${what}: ${s.n} stuks · mediaan ${s.median.toFixed(1)} m`
    + ` · 5% ${s.low.toFixed(1)} · 95% ${s.high.toFixed(1)}`
    + ` · ergste ${s.worst.toFixed(1)} m · onder de grond ${s.sunk.toFixed(1)}%`);
};

for (const icao of fields) {
  const data = JSON.parse(readFileSync(`${DIR}/${icao}.json`, 'utf8'));
  const at = await surfaceFor(data);
  const spots = [
    ...(data.lamps ?? []).map(([y, x]) => [y, x, 'lantaarns']),
    ...(data.holds ?? []).map(([y, x]) => [y, x, 'stopbalken']),
  ];
  const truth = spots.map(([y, x]) => Cartographic.fromDegrees(x, y));
  await sampleTerrainMostDetailed(terrain, truth);
  const per = { lantaarns: [], stopbalken: [] };
  spots.forEach(([y, x, kind], i) => {
    const ground = truth[i].height;
    if (!Number.isFinite(ground)) return;
    // Positive is a lamp above the ground, which you can see. Negative is a
    // lamp inside it, which you cannot.
    per[kind].push(at(y, x) - ground);
  });
  console.log(`${icao} ${data.icao === icao ? '' : `(${data.icao}) `}`
    + `· ${at.probes} probes, cel ${Math.round(at.cell)} m`);
  show('lantaarns', spread(per.lantaarns));
  show('stopbalken', spread(per.stopbalken));
}
