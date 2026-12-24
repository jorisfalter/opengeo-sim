// How far the ground under the night lights is from the ground.
//
//   node scripts/surface-check.mjs            # every baked field
//   node scripts/surface-check.mjs LEMD LFLI  # these
//   node scripts/surface-check.mjs --before LFLI   # the old way, for comparison
//
// `nightground.js` reads the aerodrome off a grid of terrain probes at most
// 250 m apart, by bilinear interpolation, and asks for everything in the town
// — street lamps, obstructions, a point every 50 m along each road — at its
// own spot. Until 24 December 2026 the town was read off the grid as well,
// over a box round everything, and `--before` rebuilds that box so the two
// can be compared on the same day's terrain.
//
// So it is a ruler, not a test: it asks the terrain service for the height at
// the position of every street lamp, every stop bar and every ten metres of
// road, asks the surface for the same point, and prints the difference. It
// needs the network and takes a few seconds a field, which is why it is not
// in CI. It imports the very code the page runs, so it cannot drift from it.
//
// Two columns, because there are two questions. "ground" is how far the
// surface is from the ground; "light in the ground" is how many of the lights
// themselves — a street lamp is 8 m up its pole, a stop-bar lamp 35 cm, a car
// 80 cm — end up inside it. That second one is what you see:
// `depthTestAgainstTerrain` is on, so a light inside the ground is not dim,
// it is gone. Both compare against the finest terrain the service has; the
// tile that is drawn is coarser and smoother, so they are the pessimistic
// reading. The numbers are in `docs/flight-view.md`, under "the ground under
// them is not flat".
import { readdirSync, readFileSync } from 'node:fs';
import { CesiumTerrainProvider, sampleTerrainMostDetailed, Cartographic } from 'cesium';
import { planGround } from '../src/fly/nightground.js';

const DIR = 'public/fly/nightscape';
const TERRAIN = 'https://terrain.reearth.land/cesium-mesh/ellipsoid';
// What nightscape.js puts on top of the ground, and the roads it drives.
const ABOVE = { lantaarns: 8, stopbalken: 0.35, auto: 0.8 };
const TRAFFIC = new Set(['motorway', 'trunk', 'primary', 'secondary']);
const CAR_STEP_M = 10;
const M_PER_DEG = 111320;
const DEG = Math.PI / 180;

const args = process.argv.slice(2);
const before = args.includes('--before');
const named = args.filter((a) => !a.startsWith('--')).map((name) => name.toUpperCase());
const fields = named.length
  ? named
  : readdirSync(DIR).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5));

const terrain = await CesiumTerrainProvider.fromUrl(TERRAIN, { requestVertexNormals: true });
// Tiles, not probes, are what a terrain round costs: count them.
const tiles = new Set();
const request = terrain.requestTileGeometry.bind(terrain);
terrain.requestTileGeometry = (x, y, level, req) => {
  tiles.add(`${level}/${x}/${y}`);
  return request(x, y, level, req);
};

async function sample(spots) {
  const probes = spots.map(([y, x]) => Cartographic.fromDegrees(x, y));
  await sampleTerrainMostDetailed(terrain, probes);
  return probes.map((p) => p.height);
}

/**
 * The surface, and for each road its line with a height at every vertex.
 * `--before` is the old surface: one grid over everything, and every lamp and
 * car read off it. planGround's grid covers what it is told is aerodrome, so
 * telling it the whole town is aerodrome is exactly the old box.
 */
async function surfaceFor(data, roads) {
  if (!before) {
    const { spots, finish } = planGround(data, data.lat, data.lon, { roads });
    tiles.clear();
    const at = finish(await sample(spots));
    at.tiles = tiles.size;
    at.lamp = (i) => at.lamps[i];
    return at;
  }
  const everything = [
    ...(data.floods ?? []),
    ...(data.lamps ?? []),
    ...(data.obstructions ?? []),
    ...roads.flatMap((road) => road.line),
  ];
  const { spots, finish } = planGround(
    { ...data, floods: everything, lamps: [], obstructions: [] }, data.lat, data.lon, { roads: [] });
  tiles.clear();
  const at = finish(await sample(spots));
  at.tiles = tiles.size;
  at.lamp = (i) => at(...data.lamps[i]);
  at.roads = roads.map((road) => ({ ...road, line: road.line.map(([y, x]) => [y, x, at(y, x)]) }));
  return at;
}

/** Every CAR_STEP_M along each road: where it is, and the height a car there is given. */
function carSpots(roads, lat0) {
  const out = [];
  const perLon = M_PER_DEG * Math.cos(lat0 * DEG);
  for (const road of roads) {
    for (let i = 0; i + 1 < road.line.length; i += 1) {
      const a = road.line[i];
      const b = road.line[i + 1];
      const pieces = Math.max(1, Math.round(Math.hypot((b[0] - a[0]) * M_PER_DEG, (b[1] - a[1]) * perLon) / CAR_STEP_M));
      for (let k = 0; k < pieces; k += 1) {
        const t = k / pieces;
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
      }
    }
  }
  return out;
}

const spread = (list, above) => {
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
    gone: (100 * list.filter((d) => d + above < 0).length) / list.length,
  };
};

const show = (what, s) => {
  if (!s) { console.log(`  ${what}: geen`); return; }
  console.log(`  ${what}: ${s.n} · grond mediaan ${s.median.toFixed(1)} m`
    + ` · 5% ${s.low.toFixed(1)} · 95% ${s.high.toFixed(1)} · ergste ${s.worst.toFixed(1)} m`
    + ` · grond te laag ${s.sunk.toFixed(1)}% · licht in de grond ${s.gone.toFixed(1)}%`);
};

for (const icao of fields) {
  const data = JSON.parse(readFileSync(`${DIR}/${icao}.json`, 'utf8'));
  const roads = (data.roads ?? []).filter((road) => TRAFFIC.has(road.kind));
  const at = await surfaceFor(data, roads);
  const cars = carSpots(at.roads, data.lat);
  const spots = [
    ...(data.lamps ?? []).map(([y, x], i) => [y, x, 'lantaarns', at.lamp(i)]),
    ...(data.holds ?? []).map(([y, x]) => [y, x, 'stopbalken', at(y, x)]),
    ...cars.map(([y, x, h]) => [y, x, 'auto', h]),
  ];
  const truth = await sample(spots);
  const per = { lantaarns: [], stopbalken: [], auto: [] };
  spots.forEach(([, , kind, drawn], i) => {
    if (!Number.isFinite(truth[i])) return;
    // Positive is ground drawn above the real ground. Negative is below it.
    per[kind].push(drawn - truth[i]);
  });
  console.log(`${icao} ${data.icao === icao ? '' : `(${data.icao}) `}${before ? '(vóór) ' : ''}`
    + `· ${at.probes} probes (raster ${at.gridProbes}, cel ${Math.round(at.cell)} m) · ${at.tiles} tegels`);
  show('lantaarns', spread(per.lantaarns, ABOVE.lantaarns));
  show('stopbalken', spread(per.stopbalken, ABOVE.stopbalken));
  show('auto\'s', spread(per.auto, ABOVE.auto));
}
