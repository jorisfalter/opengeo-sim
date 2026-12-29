// An aerodrome's taxiways and aprons when Overpass does not answer.
//
// osmpaving.js asks Overpass, a free service that is shared by everybody and
// is regularly too busy: it then takes up to fifty seconds to hear nothing,
// and the field has its runways and no other concrete at all. The same
// OpenStreetMap lines are in the vector tiles the roads, trees and street
// lamps are read from (OpenFreeMap, the OpenMapTiles schema): the `aeroway`
// layer has the runways, taxiways and aprons with their names. What a tile
// does not carry is the width and the surface, which the index has for the
// runways, and the lanes between stands (`taxilane`), so Overpass stays the
// better answer and this is the stand-in.
//
// The answer is given in Overpass's own form, so that there is one
// conversion (`surfacesFromOverpass`) and not two. No Cesium in here;
// scripts/test-paving.mjs runs it in node.
import { findStreetTiles, tileUrl } from './streettiles.js';
import { clipRing, decodeLines, decodePoints, decodeTile, readTile, ringArea, tileAt, tileToLonLat } from './vectortile.js';

// The deepest zoom there is: a tile unit is 0.6 m at the equator. Nine to
// twenty-five tiles to an airport.
const ZOOM = 14;
// More than this is not an airport but a mistake in the index.
const MOST_TILES = 64;
const LINES = new Set(['runway', 'taxiway']);
// A taxiway that comes back to where it began is a loop round some grass, and
// a taxiway can also be mapped as the outline of its asphalt. The tiles make
// a surface of both. Told apart by how wide the surface is on average: this
// narrow is always asphalt, and up to the second it is when a centreline runs
// over it. The rest are loops, and drawn as the line they were.
const SLAB_M = 25;
const SLAB_LINED_M = 60;
const EARTH = 40075016.686;
// How far apart the two halves of a line cut at a tile's edge may be. Each
// tile rounds its own points, which moves the cut along the edge, and the
// more so the flatter the line crosses it. A runway has to be whole again or
// it gets thresholds in its middle; for a taxiway it makes no difference.
const JOIN_M = { runway: 40, taxiway: 5 };
const M_PER_DEG = 111320;
// A tile takes a tenth of a second. A connection that is taken and then never
// answered must not keep the field, and its lamps, waiting for ever.
const PATIENCE_MS = 20000;
const patiently = (url) => fetch(url, { signal: AbortSignal.timeout?.(PATIENCE_MS) });

/** The parts of a line inside the tile square, cut exactly at its edge. */
export function clipLine(line, extent) {
  const out = [];
  let run = null;
  for (let i = 1; i < line.length; i += 1) {
    const [ax, ay] = line[i - 1];
    const dx = line[i][0] - ax;
    const dy = line[i][1] - ay;
    let from = 0;
    let to = 1;
    for (const [d, room] of [[-dx, ax], [dx, extent - ax], [-dy, ay], [dy, extent - ay]]) {
      if (d === 0) { if (room < 0) to = -1; } else if (d < 0) from = Math.max(from, room / d);
      else to = Math.min(to, room / d);
    }
    if (from >= to) { run = null; continue; }
    if (!run || from > 0) out.push(run = [[ax + dx * from, ay + dy * from]]);
    run.push([ax + dx * to, ay + dy * to]);
    if (to < 1) run = null;
  }
  return out;
}

/** Whether a point is inside a ring, both in tile units. */
function inside([u, v], ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > v) !== (yj > v) && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** The average width of a ring, in its own units: 2 × area / outline. */
function meanWidth(ring) {
  let around = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    around += Math.hypot(ring[i][0] - ring[j][0], ring[i][1] - ring[j][1]);
  }
  return around ? (2 * Math.abs(ringArea(ring))) / around : 0;
}

const apart = (a, b) => Math.hypot((a.lat - b.lat) * M_PER_DEG,
  (a.lon - b.lon) * M_PER_DEG * Math.cos((a.lat * Math.PI) / 180));

/** Lines cut at the edges of tiles, put together again where they were cut. */
function joined(pieces) {
  const list = [...pieces];
  for (let i = 0; i < list.length; i += 1) {
    for (;;) {
      const a = list[i];
      let best = JOIN_M[a.kind];
      let pick = null;
      for (let j = i + 1; j < list.length; j += 1) {
        const b = list[j];
        if (b.kind !== a.kind || b.ref !== a.ref) continue;
        for (const [enda, tileA] of a.cut.entries()) {
          for (const [endb, tileB] of b.cut.entries()) {
            if (!tileA || !tileB || tileA === tileB) continue;
            const d = apart(a.points.at(-enda), b.points.at(-endb));
            if (d <= best) { best = d; pick = { j, enda, endb }; }
          }
        }
      }
      if (!pick) break;
      const [b] = list.splice(pick.j, 1);
      // Turned so that `a` ends and `b` begins at the cut.
      const head = pick.enda ? a.points : [...a.points].reverse();
      const tail = pick.endb ? [...b.points].reverse() : b.points;
      list[i] = {
        ...a,
        points: [...head, ...tail.slice(1)],
        cut: [a.cut[1 - pick.enda], b.cut[1 - pick.endb]],
      };
    }
  }
  return list;
}

/**
 * The aeroways of a set of tiles, as an Overpass answer.
 *
 * A runway is only taken as a line. As a surface it says nothing about being
 * grass or asphalt, and the line or the index has the paved ones.
 *
 * @param {Array<{x: number, y: number, z: number, bytes: Uint8Array}>} tiles
 * @param {number[]} [box]  [south, west, north, east]; what has no point in
 *   it is another field's
 * @param {{gates?: boolean}} [more]  the gates as well, as nodes: the doors
 *   of the terminal, which is all a tile knows about where aeroplanes stand
 *   (groundtiles.js)
 */
export function aerowaysFromTiles(tiles, box = null, { gates = false } = {}) {
  const pieces = [];
  const areas = [];
  const doors = [];
  for (const { x, y, z, bytes } of tiles) {
    const name = `${x}/${y}`;
    const place = (points, extent) => points.map(([u, v]) => {
      const [lon, lat] = tileToLonLat(z, x, y, u, v, extent);
      return { lat, lon };
    });
    const line = (kind, ref, points, extent) => {
      const onEdge = (point) => (point.some((u) => u < 1e-6 || u > extent - 1e-6) ? name : null);
      for (const part of clipLine(points, extent)) {
        pieces.push({ kind, ref, cut: [onEdge(part[0]), onEdge(part.at(-1))], points: place(part, extent) });
      }
    };
    if (gates) {
      for (const { extent, props, x: u, y: v } of decodePoints(bytes, ['aeroway'])) {
        // Inside the square only: the buffer round a tile repeats its neighbour's.
        if (props.class !== 'gate' || u < 0 || v < 0 || u >= extent || v >= extent) continue;
        doors.push({ ...place([[u, v]], extent)[0], ref: props.ref ?? null });
      }
    }
    // The middles of the taxiway centrelines, to tell the surfaces by.
    const middles = [];
    for (const { extent, props, lines } of decodeLines(bytes, ['aeroway'])) {
      if (!LINES.has(props.class)) continue;
      for (const each of lines) {
        line(props.class, props.ref ?? null, each, extent);
        if (props.class !== 'taxiway') continue;
        for (let i = 1; i < each.length; i += 1) middles.push([(each[i][0] + each[i - 1][0]) / 2, (each[i][1] + each[i - 1][1]) / 2]);
      }
    }
    const [, lat] = tileToLonLat(z, x, y, 0.5, 0.5, 1);
    const tileM = (EARTH * Math.cos((lat * Math.PI) / 180)) / 2 ** z;
    for (const { extent, props, polygons } of decodeTile(bytes, ['aeroway'])) {
      for (const polygon of polygons) {
        if (props.class === 'taxiway') {
          const wide = (meanWidth(polygon[0]) * tileM) / extent;
          const slab = wide < SLAB_M || (wide < SLAB_LINED_M && middles.some((at) => inside(at, polygon[0])));
          if (!slab) {
            line('taxiway', props.ref ?? null, [...polygon[0], polygon[0][0]], extent);
            continue;
          }
        } else if (props.class !== 'apron') continue;
        const [outer, ...holes] = polygon.map((ring) => clipRing(ring, extent));
        if (!outer.length) continue;
        const closed = (ring) => place([...ring, ring[0]], extent);
        areas.push({
          kind: props.class, ref: props.ref ?? null, outer: closed(outer), holes: holes.filter((h) => h.length).map(closed),
        });
      }
    }
  }
  const near = (points) => !box
    || points.some((p) => p.lat >= box[0] && p.lat <= box[2] && p.lon >= box[1] && p.lon <= box[3]);
  const tagsOf = ({ kind, ref }) => ({ aeroway: kind, ...(ref ? { ref } : {}) });
  const elements = [];
  for (const area of areas) {
    if (!near(area.outer)) continue;
    elements.push({
      type: 'relation',
      id: elements.length + 1,
      tags: { ...tagsOf(area), area: 'yes' },
      members: [{ role: 'outer', geometry: area.outer }, ...area.holes.map((geometry) => ({ role: 'inner', geometry }))],
    });
  }
  for (const piece of joined(pieces)) {
    if (near(piece.points)) elements.push({ type: 'way', id: elements.length + 1, tags: tagsOf(piece), geometry: piece.points });
  }
  for (const door of doors) {
    if (!near([door])) continue;
    elements.push({ type: 'node', id: elements.length + 1, lat: door.lat, lon: door.lon, tags: tagsOf({ kind: 'gate', ref: door.ref }) });
  }
  return { elements };
}

/** Asks the tiles for a box; answers like Overpass, or rejects. */
export function createPavingTiles({ fetchImpl = patiently, gates = false } = {}) {
  let found = null;
  return async ([south, west, north, east]) => {
    if (!found) {
      found = findStreetTiles(fetchImpl);
      found.catch(() => { found = null; });
    }
    const template = await found;
    const a = tileAt(north, west, ZOOM);
    const b = tileAt(south, east, ZOOM);
    const wanted = [];
    for (let x = a.x; x <= b.x; x += 1) for (let y = a.y; y <= b.y; y += 1) wanted.push({ x, y, z: ZOOM });
    if (!wanted.length || wanted.length > MOST_TILES) throw new Error(`${wanted.length} tiles for one field`);
    const tiles = await Promise.all(wanted.map(async (tile) => {
      const { decoded } = await readTile(fetchImpl, tileUrl(template, tile.z, tile.x, tile.y), (bytes) => bytes);
      return decoded ? { ...tile, bytes: decoded } : null;
    }));
    return aerowaysFromTiles(tiles.filter(Boolean), [south, west, north, east], { gates });
  };
}
