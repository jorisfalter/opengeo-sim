// An aerodrome's taxi routes and stands when Overpass does not answer.
//
// ground.js asks Overpass for the taxiways, runways and stands of a field as
// one graph, and everything that moves on the ground hangs on that answer:
// the aeroplanes that taxi and park, the Taxi button, a start at a stand.
// Overpass is free and shared and regularly too busy. Measured from here on
// an ordinary afternoon, 3 of 8 airports got no answer (Hong Kong and Denver
// refused after 12 s, Auckland silent for the full 50 s), and such a field
// then has a runway aeroplanes appear on and vanish from, and an empty apron.
//
// The same OpenStreetMap lines are in the vector tiles the paving falls back
// on (pavingtiles.js): runway and taxiway centrelines, and the gates as
// points. What a tile does not have is the thing that makes lines a graph,
// the node two ways share where they meet. So the junctions are found again
// from the geometry: two lines that cross meet there, and a line that ends
// on another one joins it. That is right on an aerodrome, where nothing
// bridges anything else that an aeroplane rolls on.
//
// It is a stand-in and stays one. A tile has no lanes between the stands, no
// parking positions and no holding points; aerodrome.js already knows what
// to do without each of those. The answer is given in Overpass's own form
// (`out body; >; out skel`), so ground.js builds its graph from it with the
// code it has. No Cesium and no network in `stitch`; scripts/test-groundtiles.mjs
// runs it in node.
import { createPavingTiles } from './pavingtiles.js';

const M = 111320;
// Two points this close are one. A tile rounds to 0.6 m at the equator, and
// each of two tiles rounds the same node its own way.
const SNAP_M = 1.5;
// A line that ends this close to another one ends on it: the vertex it
// shared with it can have been simplified away from the other line.
const JOIN_M = 2.5;
// The cell of the grid the stretches are looked up in.
const CELL_M = 80;
const KINDS = new Set(['runway', 'taxiway']);
// From the door of a gate to where the nose wheel stops in front of it: the
// length of a jet bridge and the nose of the aeroplane, more or less.
const NOSE_STOP_M = 28;
// A gate this close to a taxiway has no apron in front of it to stand on,
// and one this far from any is not at an apron of this field.
const GATE_NEAR_M = 25;
const GATE_FAR_M = 500;
// How far round the point to read. Overpass is asked for six kilometres; a
// tile is 1.5 km across at Amsterdam and every tile is a request, so this is
// what holds the terminal and the runways of all but the largest fields.
export const TILE_RADIUS_M = 4500;
// And never more tiles than this for one field: nearer the pole the radius
// gives way.
export const MOST_TILES = 49;

/**
 * Lines and gates, as a tile gives them, made into the answer Overpass would
 * have given: nodes with ids, and ways that share a node where they meet.
 *
 * @param {{elements: object[]}} data  from `aerowaysFromTiles(…, { gates: true })`:
 *   ways with `geometry`, gates as nodes; surfaces are ignored
 * @returns {{elements: object[], standIn: true}}
 */
export function stitch(data) {
  const ways = (data?.elements ?? []).filter((e) => e.type === 'way' && KINDS.has(e.tags?.aeroway) && e.geometry?.length > 1);
  const gates = (data?.elements ?? []).filter((e) => e.type === 'node' && e.tags?.aeroway === 'gate');
  const all = [...ways.flatMap((way) => way.geometry), ...gates];
  if (!all.length) return { elements: [], standIn: true };
  // Flat metres round the middle: an aerodrome is small enough for that.
  const lat0 = all.reduce((sum, p) => sum + p.lat, 0) / all.length;
  const lon0 = all.reduce((sum, p) => sum + p.lon, 0) / all.length;
  const east = M * Math.cos((lat0 * Math.PI) / 180);
  const flat = (p) => [(p.lon - lon0) * east, (p.lat - lat0) * M];
  const lines = ways.map((way) => {
    const points = [];
    for (const p of way.geometry) {
      const q = flat(p);
      const last = points[points.length - 1];
      if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 0.05) points.push(q);
    }
    return { way, points, extra: points.map(() => []) };
  });

  // Every stretch of every line, by the cells of a grid it runs through.
  // A cell is a number, not a string: this runs while the page draws.
  const cell = (x, y) => (x + 1048576) * 2097152 + (y + 1048576);
  const grid = new Map();
  const cellsOf = (a, b, grow, each) => {
    const x0 = Math.floor((Math.min(a[0], b[0]) - grow) / CELL_M);
    const x1 = Math.floor((Math.max(a[0], b[0]) + grow) / CELL_M);
    const y0 = Math.floor((Math.min(a[1], b[1]) - grow) / CELL_M);
    const y1 = Math.floor((Math.max(a[1], b[1]) + grow) / CELL_M);
    for (let x = x0; x <= x1; x += 1) for (let y = y0; y <= y1; y += 1) each(cell(x, y));
  };
  lines.forEach((line, i) => {
    for (let s = 1; s < line.points.length; s += 1) {
      const stretch = [i, s]; // the same one in every cell, to know it again by
      cellsOf(line.points[s - 1], line.points[s], 0, (key) => {
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(stretch);
      });
    }
  });
  // A stretch that runs through several of the cells asked about comes once.
  const nearby = (a, b, grow) => {
    const found = [];
    let seen = null;
    cellsOf(a, b, grow, (key) => {
      const here = grid.get(key);
      if (!here) return;
      if (!found.length && !seen) { found.push(...here); return; }
      seen ??= new Set(found);
      for (const one of here) if (!seen.has(one)) { seen.add(one); found.push(one); }
    });
    return found;
  };

  // Where two lines cross, both get a point there, and it is the same point.
  lines.forEach((line, i) => {
    for (let s = 1; s < line.points.length; s += 1) {
      const a = line.points[s - 1];
      const b = line.points[s];
      for (const [j, t] of nearby(a, b, 0)) {
        if (j <= i) continue;
        const c = lines[j].points[t - 1];
        const d = lines[j].points[t];
        const [rx, ry, sx, sy] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]];
        const cross = rx * sy - ry * sx;
        if (Math.abs(cross) < 1e-9) continue; // side by side: the ends below see to it
        const u = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / cross;
        const v = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / cross;
        if (u < 0 || u > 1 || v < 0 || v > 1) continue;
        const at = [a[0] + rx * u, a[1] + ry * u];
        line.extra[s].push({ t: u, at });
        lines[j].extra[t].push({ t: v, at });
      }
    }
  });
  // Where a line ends on another one, that one gets the end as a point.
  lines.forEach((line, i) => {
    for (const p of [line.points[0], line.points[line.points.length - 1]]) {
      for (const [j, t] of nearby(p, p, JOIN_M)) {
        if (j === i) continue;
        const c = lines[j].points[t - 1];
        const d = lines[j].points[t];
        const [sx, sy] = [d[0] - c[0], d[1] - c[1]];
        const len = sx * sx + sy * sy;
        const v = len ? ((p[0] - c[0]) * sx + (p[1] - c[1]) * sy) / len : 0;
        if (v <= 0 || v >= 1) continue; // at a corner of it: the same point already
        if (Math.hypot(c[0] + sx * v - p[0], c[1] + sy * v - p[1]) > JOIN_M) continue;
        lines[j].extra[t].push({ t: v, at: p });
      }
    }
  });

  // Where each gate looks out on a taxiway: the point of the nearest one,
  // which runs along the apron in front of the terminal. That taxiway gets a
  // node there. ground.js and aerodrome.js go by nodes, for which way a stand
  // faces and for the way off it, and a tile keeps none on a straight
  // stretch: the nearest could be hundreds of metres along, or on the other
  // side of the pier with the building in between.
  const taxi = lines.filter((line) => line.way.tags.aeroway === 'taxiway');
  const feet = gates.map((gate) => {
    const p = flat(gate);
    // No arrays made in here: a hub has two hundred gates and four thousand
    // stretches of taxiway, and this runs while the page draws.
    let off = Infinity;
    let on = null;
    let at = 0;
    let t = 0;
    for (const line of taxi) {
      const { points } = line;
      for (let s = 1; s < points.length; s += 1) {
        const c = points[s - 1];
        const sx = points[s][0] - c[0];
        const sy = points[s][1] - c[1];
        const len = sx * sx + sy * sy;
        const v = len ? Math.max(0, Math.min(1, ((p[0] - c[0]) * sx + (p[1] - c[1]) * sy) / len)) : 0;
        const d = Math.hypot(c[0] + sx * v - p[0], c[1] + sy * v - p[1]);
        if (d < off) { off = d; on = line; at = s; t = v; }
      }
    }
    if (!on || off < GATE_NEAR_M || off > GATE_FAR_M) return null;
    const c = on.points[at - 1];
    const d = on.points[at];
    const q = [c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t];
    if (t > 0 && t < 1) on.extra[at].push({ t, at: q });
    return { off, p, q };
  });

  // One node for every place, whichever line it was read from.
  const nodes = [];
  const byCell = new Map();
  const nodeAt = (p) => {
    const cx = Math.floor(p[0] / SNAP_M);
    const cy = Math.floor(p[1] / SNAP_M);
    for (let x = cx - 1; x <= cx + 1; x += 1) {
      for (let y = cy - 1; y <= cy + 1; y += 1) {
        for (const id of byCell.get(cell(x, y)) ?? []) {
          const q = nodes[id - 1].at;
          if (Math.hypot(q[0] - p[0], q[1] - p[1]) <= SNAP_M) return id;
        }
      }
    }
    nodes.push({ at: p });
    const key = cell(cx, cy);
    if (!byCell.has(key)) byCell.set(key, []);
    byCell.get(key).push(nodes.length);
    return nodes.length;
  };
  const out = [];
  for (const line of lines) {
    const ids = [];
    const add = (p) => {
      const id = nodeAt(p);
      if (ids[ids.length - 1] !== id) ids.push(id);
    };
    add(line.points[0]);
    for (let s = 1; s < line.points.length; s += 1) {
      for (const { at } of line.extra[s].sort((a, b) => a.t - b.t)) add(at);
      add(line.points[s]);
    }
    if (ids.length > 1) out.push({ type: 'way', id: 0, nodes: ids, tags: line.way.tags });
  }
  const unflat = (at) => ({ lat: lat0 + at[1] / M, lon: lon0 + at[0] / east });
  const elements = nodes.map(({ at }, i) => ({ type: 'node', id: i + 1, ...unflat(at) }));
  for (const way of out) elements.push({ ...way, id: elements.length + 1 });
  // The gates. A gate is the door in the terminal, and an aeroplane put on
  // it stands with its nose through the wall; where it really stops is out
  // on the apron in front of that door. So each becomes a parking position
  // drawn the way OpenStreetMap draws one, a short line from where the nose
  // wheel stops towards the taxiway. A gate with no taxiway in reach, or one
  // that is all but on it, stays the point it was.
  gates.forEach((gate, i) => {
    const foot = feet[i];
    const ref = gate.tags.ref ? { ref: gate.tags.ref } : {};
    if (!foot) {
      elements.push({ type: 'node', id: elements.length + 1, lat: gate.lat, lon: gate.lon, tags: { aeroway: 'gate', ...ref } });
      return;
    }
    const { off, p, q } = foot;
    const towards = (m) => unflat([p[0] + ((q[0] - p[0]) * m) / off, p[1] + ((q[1] - p[1]) * m) / off]);
    // Never short of that where there is room for it: a line this near a door
    // is the way onto the stand, and nearer the door the nose is through it.
    const stop = { type: 'node', id: elements.length + 1, ...towards(Math.min(NOSE_STOP_M, off - 2)) };
    const lead = { type: 'node', id: elements.length + 2, ...towards(Math.min(NOSE_STOP_M + 20, off)) };
    elements.push(stop, lead, { type: 'way', id: elements.length + 3, nodes: [stop.id, lead.id], tags: { aeroway: 'parking_position', ...ref } });
  });
  return { elements, standIn: true };
}

/** The tiles round a point, [south, west, north, east], small enough to ask for. */
export function tileBox(lat, lon, zoom = 14) {
  // A tile's size on the ground, both ways: Mercator stretches them alike.
  const tileM = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
  const most = Math.floor(Math.sqrt(MOST_TILES));
  // A box of 2r touches at most ceil(2r / tile) + 1 tiles a side.
  const radius = Math.min(TILE_RADIUS_M, ((most - 1) * tileM) / 2);
  const dLat = radius / M;
  const dLon = radius / (M * Math.cos((lat * Math.PI) / 180));
  return [lat - dLat, lon - dLon, lat + dLat, lon + dLon];
}

/**
 * Asks the tiles for the ground round a point; answers like Overpass, or
 * rejects — also when the tiles have no taxiway there, because that is not
 * an answer worth standing in with.
 */
export function createGroundTiles({ tiles = createPavingTiles({ gates: true }) } = {}) {
  return async (lat, lon) => {
    const data = stitch(await tiles(tileBox(lat, lon)));
    if (!data.elements.some((e) => e.tags?.aeroway === 'taxiway')) throw new Error('no taxiways in the tiles');
    return data;
  };
}
