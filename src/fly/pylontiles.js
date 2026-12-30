// The tall thin things: high-voltage pylons and their wires, wind turbines
// and radio masts, for anywhere on earth. This file reads them out of a map
// tile; pylonmesh.js gives them a shape and pylons.js puts them in the world.
//
// Measured 2026-12-28 at 48 paved fields drawn at random, eight a continent:
// 39 have a high-voltage line within about 6.5 km, 33 have its pylons mapped
// one by one. They are what a pilot looks out for on the way in, and not one
// of them stood there: OpenFreeMap's tiles, which the roads and the trees
// come from, leave them out. Overture's `base` archive has them, from
// OpenStreetMap, in the same kind of file as the buildings.
//
// No Cesium and no DOM, so a worker, the page and a Node test all run it.
import { findArchives } from './buildingtiles.js';
import { readParks } from './parktiles.js';
import { readSubstations } from './substationtiles.js';
import { readTanks } from './tanktiles.js';
import { decodeLines, decodePoints, openPMTiles, tileBounds, tileToLonLat } from './vectortile.js';
import { steadyFetch } from './steadyfetch.js';

export const PYLONS_CREDIT = '© OpenStreetMap contributors, Overture Maps Foundation (pylons, wind turbines, masts, car parks, water towers, tanks, substations) ODbL';
/** The archive's deepest zoom, and the first that has these things at all. */
export const PYLON_ZOOM = 13;

const EARTH = 40075016.686;
const SNAP_M = 6; // a pylon this near a line carries it
const LONGEST_SPAN_M = 1100; // further apart than this a pylon between them is not mapped
const SAME_MAST_M = 40; // three operators on one mast are three points

const tagsOf = (props) => {
  try {
    return JSON.parse(props.source_tags ?? '{}') ?? {};
  } catch {
    return {};
  }
};

/** The first number in a tag, or the largest of a list ("110000;220000"). */
const numberIn = (value) => {
  const all = String(value ?? '').split(';').map((s) => parseFloat(s.replace(',', '.'))).filter(Number.isFinite);
  return all.length ? Math.max(...all) : null;
};
const between = (value, low, high) => (value !== null && value >= low && value <= high ? value : null);

/** How tall a pylon is that nobody measured, from the line it carries. */
export function pylonHeight(volts) {
  if (!volts) return 32;
  if (volts >= 330000) return 50;
  if (volts >= 200000) return 40;
  if (volts >= 100000) return 31;
  return 23;
}

/** Hub height and rotor diameter in metres, from the tags or from the power. */
export function turbineSize(tags, height = null) {
  const watts = (() => {
    const m = /([\d.,]+)\s*(k|M)W/.exec(tags['generator:output:electricity'] ?? '');
    return m ? parseFloat(m[1].replace(',', '.')) * (m[2] === 'M' ? 1000 : 1) : null;
  })();
  // About 390 W for every square metre swept, which is what the large ones do.
  const byPower = watts ? Math.min(170, Math.max(4, 2 * Math.sqrt((watts * 1000) / 390 / Math.PI))) : null;
  const rotor = between(numberIn(tags['rotor:diameter']), 2, 260) ?? byPower ?? 80;
  // `height` is to the hub for some mappers and to the tip for others, so it
  // is only used where it cannot be the tip.
  const tagged = between(numberIn(tags['height:hub']), 5, 220);
  const said = between(height, 5, 220);
  const hub = tagged ?? (said && said > rotor * 0.8 && said < rotor * 1.35 ? said : Math.max(rotor * 0.62 + 12, rotor * 0.95));
  return { hub, rotor };
}

/**
 * One tile's things, in degrees and metres.
 *
 * What lies in the tile's margin is the neighbour's, except that a line
 * leaving the tile is remembered in `loose`: which pylon it left from and
 * where it crossed the edge, so that `joined` can hang the wire that crosses.
 */
export function readPylons(bytes, z, x, y) {
  const [south, , north] = tileBounds(z, x, y);
  const metres = (EARTH * Math.cos((((south + north) / 2) * Math.PI) / 180)) / 2 ** z;
  const towers = [];
  const turbines = [];
  const masts = [];
  let extent = 4096;
  for (const p of decodePoints(bytes, ['infrastructure'])) {
    extent = p.extent;
    if (p.x < 0 || p.y < 0 || p.x >= extent || p.y >= extent) continue;
    const kind = p.props.class;
    const at = tileToLonLat(z, x, y, p.x, p.y, extent);
    const spot = { lat: at[1], lon: at[0] };
    const height = numberIn(p.props.height);
    if (kind === 'power_tower') {
      towers.push({ ...spot, x: p.x, y: p.y, height: between(height, 8, 350), volts: 0, cables: 0, dir: null });
    } else if (kind === 'generator') {
      const tags = tagsOf(p.props);
      if (tags['generator:source'] !== 'wind' && tags['generator:method'] !== 'wind_turbine') continue;
      turbines.push({ ...spot, ...turbineSize(tags, height) });
    } else if (kind === 'communication_tower' || kind === 'mobile_phone_tower') {
      const tags = tagsOf(p.props);
      // On a roof it is a few metres of aerial, and the height is the house's.
      if (/roof/.test(`${tags.location} ${tags['tower:construction']}`)) continue;
      const tall = between(height, 8, 650) ?? 30;
      const same = masts.find((m) => Math.hypot(m.x - p.x, m.y - p.y) * (metres / extent) < SAME_MAST_M);
      if (same) same.height = Math.max(same.height, tall);
      else masts.push({ ...spot, x: p.x, y: p.y, height: tall });
    }
  }

  const unit = metres / extent;
  const snap = SNAP_M / unit;
  const spans = new Map(); // 'i/j' -> [i, j]
  const loose = [];
  let lineM = 0;
  let bareM = 0; // of which on a line without one mapped pylon in this tile
  const inside = ([px, py]) => px >= 0 && py >= 0 && px < extent && py < extent;
  for (const { props, lines } of decodeLines(bytes, ['infrastructure'])) {
    if (props.class !== 'power_line') continue;
    const tags = tagsOf(props);
    if (tags.location === 'underground' || tags.location === 'underwater') continue;
    const volts = numberIn(tags.voltage) ?? 0;
    const cables = numberIn(tags.cables) ?? (numberIn(tags.circuits) ?? 0) * 3;
    for (const line of lines) {
      const on = []; // [distance along, tower]
      const out = []; // [distance along, edge, where on it]
      let along = 0;
      let within = 0;
      for (let i = 1; i < line.length; i += 1) {
        const [ax, ay] = line[i - 1];
        const [bx, by] = line[i];
        const length = Math.hypot(bx - ax, by - ay);
        if (!length) continue;
        for (let t = 0; t < towers.length; t += 1) {
          const { x: px, y: py } = towers[t];
          const u = Math.min(length, Math.max(0, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / length));
          const off = Math.hypot(ax + ((bx - ax) * u) / length - px, ay + ((by - ay) * u) / length - py);
          if (off <= snap) on.push([along + u, t]);
        }
        const [a, b] = [inside(line[i - 1]), inside(line[i])];
        if (a && b) within += length;
        for (const [edge, p, q, r, s] of [['W', ax, bx, ay, by], ['N', ay, by, ax, bx], ['E', extent - ax, extent - bx, ay, by], ['S', extent - ay, extent - by, ax, bx]]) {
          if ((p < 0) === (q < 0)) continue;
          const u = p / (p - q);
          const where = r + (s - r) * u;
          if (where >= 0 && where <= extent) {
            out.push([along + length * u, edge, where]);
            within += length * (a ? u : b ? 1 - u : 0);
          }
        }
        along += length;
      }
      lineM += within * unit;
      if (!on.length) { bareM += within * unit; continue; }
      on.sort((p, q) => p[0] - q[0]);
      const row = on.filter(([, t], i) => i === 0 || t !== on[i - 1][1]);
      row.forEach(([s, t], i) => {
        const tower = towers[t];
        // Two ways that share a pylon are two circuits; two that meet end to
        // end on it are one, so an end counts for half.
        tower.cables += s <= snap || along - s <= snap ? cables / 2 : cables;
        // Along the line here: from the pylon before to the one after.
        const from = towers[row[Math.max(0, i - 1)][1]];
        const to = towers[row[Math.min(row.length - 1, i + 1)][1]];
        const [dx, dy] = row.length > 1 ? [to.x - from.x, from.y - to.y]
          : [line[line.length - 1][0] - line[0][0], line[0][1] - line[line.length - 1][1]];
        const size = Math.hypot(dx, dy);
        if (size && (!tower.dir || volts > tower.volts)) tower.dir = [dx / size, dy / size];
        tower.volts = Math.max(tower.volts, volts);
        if (!i) return;
        const j = row[i - 1][1];
        const before = towers[j];
        if (Math.hypot(tower.x - before.x, tower.y - before.y) * unit > LONGEST_SPAN_M) return;
        spans.set(`${Math.min(j, t)}/${Math.max(j, t)}`, [j, t]);
      });
      const [first, last] = [row[0], row[row.length - 1]];
      const enters = out.filter(([s]) => s < first[0]).pop();
      const leaves = out.find(([s]) => s > last[0]);
      if (enters) loose.push({ id: props.id, edge: enters[1], where: enters[2] / extent, tower: first[1] });
      if (leaves) loose.push({ id: props.id, edge: leaves[1], where: leaves[2] / extent, tower: last[1] });
    }
  }
  return {
    towers: towers.map(({ lat, lon, height, volts, cables, dir }) => ({
      lat, lon, height: height ?? pylonHeight(volts), volts, cables, dir: dir ?? [0, 1], strung: Boolean(dir),
    })),
    spans: [...spans.values()],
    turbines,
    masts: masts.map(({ lat, lon, height }) => ({ lat, lon, height })),
    loose,
    lineM,
    bareM,
  };
}

const M = 111320;
const apart = (a, b) => Math.hypot((a.lat - b.lat) * M, (a.lon - b.lon) * M * Math.cos((a.lat * Math.PI) / 180));

/**
 * The wires over a tile's east and south edges; the ones over the other two
 * belong to the neighbours there. Gives pairs of pylons, the second of which
 * stands in the neighbour.
 */
export function joined(tile, east, south) {
  const pairs = [];
  const seen = new Set();
  for (const end of tile.loose) {
    const [next, facing] = end.edge === 'E' ? [east, 'W'] : end.edge === 'S' ? [south, 'N'] : [];
    const other = next?.loose.filter((o) => o.edge === facing && o.id === end.id && Math.abs(o.where - end.where) < 0.004)
      .sort((a, b) => Math.abs(a.where - end.where) - Math.abs(b.where - end.where))[0];
    if (!other) continue;
    const [a, b] = [tile.towers[end.tower], next.towers[other.tower]];
    const key = `${end.tower}/${end.edge}${other.tower}`;
    if (seen.has(key) || apart(a, b) > LONGEST_SPAN_M) continue;
    seen.add(key);
    pairs.push([a, b]);
  }
  return pairs;
}

/**
 * Loads a tile and what its wires need of the two neighbours: `load({x, y})`
 * gives `{towers, spans, turbines, masts, across}`. With `parks: true` it gives
 * the car parks of the same tile instead (parktiles.js), and with
 * `tanks: true` its water towers, tanks and silos (tanktiles.js), with
 * `substations: true` its substations (substationtiles.js): the tile is
 * read once for all of them. A failure to find any
 * archive is `fatal`, as in buildingtiles.js.
 */
export function createPylonLoader({ fetchImpl = steadyFetch, archives = null, open = openPMTiles, keep = 24 } = {}) {
  let reader = null;
  const source = () => {
    reader ??= (async () => {
      let last = null;
      for (const url of archives ?? await findArchives(fetchImpl, 'base')) {
        const candidate = open(url, { fetchImpl });
        try {
          await candidate.header();
          return candidate;
        } catch (error) {
          last = error;
        }
      }
      throw last ?? new Error('no archive');
    })().catch((error) => {
      reader = null;
      error.fatal = true;
      throw error;
    });
    return reader;
  };
  const n = 2 ** PYLON_ZOOM;
  const read = new Map(); // 'x/y' -> promise; a tile is asked for by itself and by its neighbours
  const tileOf = (x, y) => {
    if (y >= n) return Promise.resolve(null);
    const wrapped = x % n;
    const key = `${wrapped}/${y}`;
    if (!read.has(key)) {
      const reading = source().then((archive) => archive.tile(PYLON_ZOOM, wrapped, y))
        .then((bytes) => (bytes
          ? {
            ...readPylons(bytes, PYLON_ZOOM, wrapped, y),
            parks: readParks(bytes, PYLON_ZOOM, wrapped, y),
            tanks: readTanks(bytes, PYLON_ZOOM, wrapped, y),
            substations: readSubstations(bytes, PYLON_ZOOM, wrapped, y),
          } : null));
      reading.catch(() => read.delete(key));
      read.set(key, reading);
      while (read.size > keep) read.delete(read.keys().next().value);
    }
    return read.get(key);
  };
  return {
    async load({ x, y, parks = false, tanks = false, substations = false }) {
      const tile = await tileOf(x, y);
      if (parks) return tile?.parks ?? [];
      if (tanks) return tile?.tanks ?? [];
      if (substations) return tile?.substations ?? [];
      if (!tile) return { towers: [], spans: [], turbines: [], masts: [], across: [] };
      const wants = (edge) => tile.loose.some((end) => end.edge === edge);
      // Without the neighbour one wire ends at the last pylon; no reason to
      // lose the pylons over.
      const [east, south] = await Promise.all([
        wants('E') ? tileOf(x + 1, y).catch(() => null) : null,
        wants('S') ? tileOf(x, y + 1).catch(() => null) : null,
      ]);
      const { towers, spans, turbines, masts } = tile;
      return { towers, spans, turbines, masts, across: joined(tile, east, south) };
    },
    /** For the survey: one tile as it was read. */
    raw: tileOf,
  };
}
