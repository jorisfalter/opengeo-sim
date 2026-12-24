// The ground the night is laid on: what to ask the terrain for, and how to
// read the answer.
//
// Two kinds of thing stand on it, and they want different answers.
//
// The aerodrome is levelled ground. Its lamps come in rows — edge lights
// every fifty metres, stop bars of seven — and a row that undulates with the
// metre of noise in a 30 m elevation model looks broken. So the aerodrome is
// read off a coarse grid of probes, at most 250 m apart, by bilinear
// interpolation: that follows Barajas' 37 m slope and not the noise.
//
// The town is not levelled. Annemasse is built on a hillside whose folds are
// shorter than a cell, and read off the same grid a quarter of its street
// lamps were given ground below the real one, up to 32 m below: forty-seven
// were buried pole and all, and a fifth of the cars on its roads drove
// through the hill (`scripts/surface-check.mjs`). With
// `depthTestAgainstTerrain` on, a light inside the ground is not dim; it is
// gone. So everything in the town is asked for where it actually is: a probe
// at each street lamp, each obstruction and each beacon, and one every
// ROAD_STEP_M along every road that carries traffic, which a car then reads
// between.
//
// That sounds like the four thousand terrain requests the grid was invented
// to avoid, and it is not: `sampleTerrainMostDetailed` fetches tiles, not
// points, and every point in a tile is answered from the one fetch. The town
// lies inside the tiles the grid used to cover anyway. Measured at Annemasse,
// Chambéry and Schiphol: the same level-14 tiles, or fewer, because the grid
// no longer reaches over a town box into empty hillside.
//
// No Cesium here: the caller turns `spots` into Cartographics, asks once, and
// hands the heights back. That is what lets scripts/surface-check.mjs measure
// exactly this code and scripts/test-nightscape.mjs test it against a made-up
// hillside without the network.

const M_PER_DEG = 111320;
const DEG = Math.PI / 180;

// The aerodrome grid: probes this far apart at the least, no more than this
// many cells a side, and this much margin round the outermost point.
export const SURFACE_CELL_M = 250;
export const SURFACE_MAX_CELLS = 48;
export const SURFACE_PAD_M = 300;
// The terrain that is drawn is not the terrain that was probed: it is a
// coarser tile, and the elevation model has a metre of noise either way.
// Measured at Barajas, a fifth of the lamps within 2.5 km stood just under
// the drawn ground and vanished. A metre up, they are a metre up, which
// from a cockpit five metres off the ground is nothing you can see.
export const SURFACE_SLACK_M = 1;
// How often a road is probed. The elevation model's cells are 25 to 30 m;
// fifty metres follows a road over a hill without asking twice per cell.
export const ROAD_STEP_M = 50;

const metresPerLon = (lat) => M_PER_DEG * Math.cos(lat * DEG);

/** A polyline with a vertex at least every `step` metres, as [lat, lon]. */
function densify(line, step, lat0) {
  const out = [];
  for (let i = 0; i < line.length; i += 1) {
    const a = line[i];
    out.push([a[0], a[1]]);
    const b = line[i + 1];
    if (!b) break;
    const length = Math.hypot((b[1] - a[1]) * metresPerLon(lat0), (b[0] - a[0]) * M_PER_DEG);
    const pieces = Math.ceil(length / step);
    for (let k = 1; k < pieces; k += 1) {
      const t = k / pieces;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

/**
 * What to ask the terrain for at one field.
 *
 * `roads` are the roads that will carry cars (the caller knows which kinds
 * do); `beacons` are `{ lat, lon }`. Returns `{ spots, finish }`: `spots` is
 * every [lat, lon] to probe, in one round, and `finish(heights)` takes the
 * answers in the same order (a non-finite height is a probe that failed) and
 * returns the surface, or null when too few came back to trust.
 *
 * The surface is a function `(lat, lon)` reading the aerodrome grid, metres
 * above the ellipsoid with the slack added, and carries:
 *   lamps[i], obstructions[i], beacons[i]  the ground at each, slack added
 *   roads[i]   the i-th road, its `line` now [[lat, lon, ground + slack], ...]
 *              with a vertex ROAD_STEP_M apart at most
 *   centre     the grid at the field, without slack (for the checks)
 *   range      how much the grid moves under the aerodrome's own points
 *   probes     how many probes this cost
 */
export function planGround(data, lat, lon, { roads = data.roads ?? [], beacons = [] } = {}) {
  // The grid covers the aerodrome and nothing else: everything beyond it is
  // asked for at its own spot. The one number reported afterwards is
  // measured at the aerodrome's own points rather than over the box round
  // them: a box round Madrid's two crossing pairs is nine kilometres across
  // and its corners fall in the Jarama valley, which reads 152 m for a field
  // that moves 37.
  const all = { south: lat, north: lat, west: lon, east: lon };
  const onField = [];
  const aerodrome = (point) => {
    const [y, x] = point;
    if (y < all.south) all.south = y;
    if (y > all.north) all.north = y;
    if (x < all.west) all.west = x;
    if (x > all.east) all.east = x;
    onField.push(point);
  };
  for (const line of data.taxiways ?? []) line.forEach(aerodrome);
  for (const ring of data.terminals ?? []) ring.forEach(aerodrome);
  (data.holds ?? []).forEach(aerodrome);
  (data.floods ?? []).forEach(aerodrome);
  const pad = SURFACE_PAD_M / M_PER_DEG;
  const south = all.south - pad;
  const north = all.north + pad;
  const west = all.west - pad / Math.cos(lat * DEG);
  const east = all.east + pad / Math.cos(lat * DEG);
  const spanN = (north - south) * M_PER_DEG;
  const spanE = (east - west) * metresPerLon(lat);
  const cell = Math.max(SURFACE_CELL_M, spanN / SURFACE_MAX_CELLS, spanE / SURFACE_MAX_CELLS);
  const rows = Math.max(1, Math.ceil(spanN / cell));
  const cols = Math.max(1, Math.ceil(spanE / cell));

  const spots = [];
  for (let r = 0; r <= rows; r += 1) {
    for (let c = 0; c <= cols; c += 1) {
      spots.push([south + ((north - south) * r) / rows, west + ((east - west) * c) / cols]);
    }
  }
  const gridEnd = spots.length;
  const own = (list) => {
    const from = spots.length;
    for (const [y, x] of list) spots.push([y, x]);
    return from;
  };
  const lampsAt = own(data.lamps ?? []);
  const obstructionsAt = own(data.obstructions ?? []);
  const beaconsAt = own(beacons.map((b) => [b.lat, b.lon]));
  const dense = roads.map((road) => densify(road.line, ROAD_STEP_M, lat));
  const roadsAt = dense.map((line) => own(line));

  function finish(heights) {
    const found = heights.filter(Number.isFinite);
    if (found.length < heights.length / 2) return null;
    const gridFound = heights.slice(0, gridEnd).filter(Number.isFinite).sort((a, b) => a - b);
    // Half the grid or more, as before, and a hole in it is filled with the
    // grid's median.
    if (gridFound.length < gridEnd / 2) return null;
    const median = gridFound[Math.floor(gridFound.length / 2)];
    const h = heights.slice(0, gridEnd).map((v) => (Number.isFinite(v) ? v : median));
    // `rows` and `cols` are at least one and `r0`, `c0` are clamped into
    // [0, rows-1] and [0, cols-1], so `r0 + 1` and `c0 + 1` are always inside
    // the grid. `k` is lifted out because the lookup is called per lamp.
    const k = (r, c) => h[r * (cols + 1) + c];
    const raw = (y, x) => {
      const fr = Math.min(rows, Math.max(0, ((y - south) / (north - south)) * rows));
      const fc = Math.min(cols, Math.max(0, ((x - west) / (east - west)) * cols));
      const r0 = Math.min(rows - 1, Math.floor(fr));
      const c0 = Math.min(cols - 1, Math.floor(fc));
      const ty = fr - r0;
      const tx = fc - c0;
      const lower = k(r0, c0) + (k(r0, c0 + 1) - k(r0, c0)) * tx;
      const upper = k(r0 + 1, c0) + (k(r0 + 1, c0 + 1) - k(r0 + 1, c0)) * tx;
      return lower + (upper - lower) * ty;
    };
    const at = (y, x) => raw(y, x) + SURFACE_SLACK_M;
    // A town probe that failed — its tile did not come — falls back to the
    // grid, which is what every lamp stood on before.
    const ground = (i) => (Number.isFinite(heights[i])
      ? heights[i] + SURFACE_SLACK_M
      : at(spots[i][0], spots[i][1]));
    const read = (from, count) => Array.from({ length: count }, (_, j) => ground(from + j));

    let low = Infinity;
    let high = -Infinity;
    for (const [y, x] of onField) {
      const v = raw(y, x);
      if (v < low) low = v;
      if (v > high) high = v;
    }
    at.lamps = read(lampsAt, (data.lamps ?? []).length);
    at.obstructions = read(obstructionsAt, (data.obstructions ?? []).length);
    at.beacons = read(beaconsAt, beacons.length);
    at.roads = dense.map((line, i) => ({
      ...roads[i],
      line: line.map(([y, x], j) => [y, x, ground(roadsAt[i] + j)]),
    }));
    // The slack is for the drawn position, not for the telemetry: reported
    // with it, the field's height reads a metre above what the terrain
    // actually said, and that number is what the checks in scripts/ print.
    at.centre = raw(lat, lon);
    at.probes = spots.length;
    at.gridProbes = gridEnd;
    at.cell = cell;
    at.range = onField.length ? high - low : 0;
    return at;
  }

  return { spots, finish };
}
