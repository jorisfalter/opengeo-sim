// The skyline, drawn: tall buildings at their real height out to eight
// kilometres, where the streamed buildings are still 9 m boxes.
//
// What is drawn and from where is in skylinetiles.js. This is the Cesium
// side, and it is buildingstream.js' smaller sibling: one batched
// `Primitive` per zoom-14 tile, stood on the terrain, with the lit windows
// the other buildings have after dark.
//
// A tower must never stand twice. Within 1.5 km buildingstream.js draws
// every footprint with its height from Overture, towers included, so a
// tile's towers are hidden in the same frame as the zoom-13 cell it lies in
// is shown at full detail (`near(cell)`), and come back when the cell goes
// back to boxes. Under a tower the far ring still draws its 9 m box, from
// the same OpenStreetMap footprint; the tower encloses it.
//
// The bounds, because this has to run on a tablet:
// - network: three tiles in flight, nearest first, aborted when no longer
//   wanted. A city-centre tile is 100–400 kB on the wire and it is the tile
//   the street paint has usually fetched already; a village's is 20 kB.
// - memory: at most `maxTiles` tiles of at most `cap` towers each (36 × 300
//   on a desktop, 16 × 120 on a touch screen).
// - frame: decoding in a worker, one tile's instances built per tick.
//
// With them come the church towers, domes and minarets of the same tile
// (steepletiles.js). Those stand at any distance, over whatever block the
// building stream or a baked box has for the church itself.
//
// It follows the building stream's switch (`?buildings=0`), and
// `?skyline=0` switches off this alone. `__fly.skyline.state()` says what
// it is doing.
import {
  Cartesian2,
  Cartesian3,
  Cartographic,
  ColorGeometryInstanceAttribute,
  DistanceDisplayCondition,
  GeometryInstance,
  NearFarScalar,
  PerInstanceColorAppearance,
  PolygonGeometry,
  PolygonHierarchy,
  PointPrimitiveCollection,
  Primitive,
  sampleTerrain,
} from 'cesium';
import { CARPET_M, cellOf, createSkylineLoader, skylinePlan } from './skylinetiles.js';
import { tileBounds } from './vectortile.js';
import { WINDOW_COLOURS, pick, wallAppearance } from './facade.js';
import { windowSpots } from './windowspots.js';
import { STEEPLES, footSteeples, steeplePrimitive } from './steeples.js';
import { paintedAppearance } from './tanks.js';
import { startLoader } from './tileworker.js';

const GRID = 5; // ground samples per tile side: 400–600 m apart, as the far ring's
const RETRY_MS = 30000;
const OUTAGE_MS = 120000;
const IN_FLIGHT = 3;
const TICK_MS = 100;
const HIGH_AGL_M = 4500; // the building stream's ceiling, for the same reason
const WINDOW_RANGE_M = 12000;

/**
 * @param {object} viewer
 * @param {{owned?: () => {boxes: number[][], netherlands: boolean}, ready?: Promise<unknown>,
 *   near?: (cell: string) => boolean, loader?: object}} [options]
 *   `owned` is scenery.owned: where the baked world has the buildings, at
 *   their heights, already. `near(cell)` says whether buildingstream.js is
 *   showing that zoom-13 cell at full detail. Nothing is asked for before
 *   `ready` settles, as in buildingstream.js.
 */
export function createSkyline(viewer, { owned = () => ({ boxes: [], netherlands: false }), near = () => false, ready = Promise.resolve(), loader = null } = {}) {
  const phone = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const budget = phone
    ? { reach: 5000, maxTiles: 16, cap: 120, windows: 200 }
    : { reach: 8000, maxTiles: 36, cap: 300, windows: 600 };
  const walls = { wallLight: 1 };
  const appearance = wallAppearance(walls);
  const light = new Cartesian2(1, 0); // for the church towers: tanks.js' day and night
  const painted = paintedAppearance(light);
  const tiles = new Map(); // 'z/x/y' -> tile
  let source = null;
  let enabled = true;
  let started = false;
  let outageUntil = 0;
  let gone = false;
  let lastPlan = null;
  let lastTick = -Infinity;
  let high = false;
  let lit = 0;
  Promise.resolve(ready).catch(() => {}).then(() => { started = true; });

  const scene = () => (viewer.isDestroyed?.() ? null : viewer.scene);

  const drop = (tile) => {
    tile.control?.abort();
    if (tile.primitive) scene()?.primitives.remove(tile.primitive);
    tile.primitive = null;
    for (const { primitive } of tile.steeples ?? []) scene()?.primitives.remove(primitive);
    tile.steeples = null;
    if (tile.windows?.points) scene()?.primitives.remove(tile.windows.points);
    tile.windows = null;
    tiles.delete(tile.key);
  };

  /** Ground under a tile, as a GRID × GRID lattice of ellipsoid heights. */
  async function groundOf(tile) {
    const [south, west, north, east] = tileBounds(tile.z, tile.x, tile.y);
    const points = [];
    for (let r = 0; r < GRID; r += 1) {
      for (let c = 0; c < GRID; c += 1) {
        points.push(Cartographic.fromDegrees(west + ((east - west) * c) / (GRID - 1), south + ((north - south) * r) / (GRID - 1)));
      }
    }
    await sampleTerrain(viewer.terrainProvider, 11, points);
    const heights = points.map((p) => (Number.isFinite(p.height) ? p.height : NaN));
    const known = heights.filter(Number.isFinite);
    if (known.length < heights.length / 2) throw new Error('no terrain under the tile');
    const fill = known.reduce((a, b) => a + b, 0) / known.length;
    return { south, west, north, east, heights: heights.map((h) => (Number.isFinite(h) ? h : fill)) };
  }

  /** Height of the ground at a point, and the lowest corner of its lattice square. */
  const groundAt = (g, lat, lon) => {
    const fx = Math.min(GRID - 1.0001, Math.max(0, ((lon - g.west) / (g.east - g.west)) * (GRID - 1)));
    const fy = Math.min(GRID - 1.0001, Math.max(0, ((lat - g.south) / (g.north - g.south)) * (GRID - 1)));
    const c = Math.floor(fx);
    const r = Math.floor(fy);
    const tx = fx - c;
    const ty = fy - r;
    const at = (rr, cc) => g.heights[rr * GRID + cc];
    const a = at(r, c);
    const b = at(r, c + 1);
    const d = at(r + 1, c);
    const e = at(r + 1, c + 1);
    return {
      h: a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + d * (1 - tx) * ty + e * tx * ty,
      low: Math.min(a, b, d, e),
    };
  };

  /**
   * Where a tile's lit windows are, as plain numbers; the points are only
   * made after dark. Thinned evenly to the tile's share, and never below
   * the carpet: those windows are the far ring's own.
   */
  function windowsOf(tile) {
    const spots = [];
    const tones = [];
    for (const b of tile.towers) {
      const flat = b.rings[0];
      const ring = [];
      for (let i = 0; i < flat.length; i += 2) ring.push([flat[i + 1], flat[i]]);
      if (ring.length > 2) ring.push(ring[0]);
      const ground = groundAt(tile.ground, b.lat, b.lon).h;
      const floor = b.from > 0 ? 0 : ground + CARPET_M;
      windowSpots(ring, b.h - b.from, ground + b.from, (la, lo, h, t) => {
        if (h < floor) return;
        spots.push(la, lo, h);
        tones.push(t);
      });
    }
    const n = Math.min(tones.length, budget.windows);
    if (!n) return null;
    const stride = tones.length / n;
    const kept = new Float64Array(n * 3);
    const keptTones = new Uint8Array(n);
    for (let k = 0; k < n; k += 1) {
      const i = Math.floor(k * stride);
      kept.set(spots.slice(i * 3, i * 3 + 3), k * 3);
      keptTones[k] = tones[i];
    }
    return { spots: kept, tones: keptTones, points: null, alpha: -1 };
  }

  /** Make one tile's window points, once, after dark. */
  function lightUp(tile) {
    const w = tile.windows;
    const points = new PointPrimitiveCollection();
    const see = new DistanceDisplayCondition(0, WINDOW_RANGE_M);
    const scale = new NearFarScalar(300, 2, 5000, 1);
    for (let k = 0; k < w.tones.length; k += 1) {
      points.add({
        position: Cartesian3.fromDegrees(w.spots[k * 3 + 1], w.spots[k * 3], w.spots[k * 3 + 2]),
        color: WINDOW_COLOURS[w.tones[k]],
        pixelSize: 2.5,
        outlineWidth: 0,
        distanceDisplayCondition: see,
        scaleByDistance: scale,
      });
    }
    points.show = false;
    w.points = points;
    scene()?.primitives.add(points);
  }

  /** Fade a tile's windows to the hour, and show them with their towers. */
  function shine(tile) {
    const w = tile.windows;
    if (!w?.points) return;
    const on = lit > 0.04 && Boolean(tile.primitive?.show);
    w.points.show = on;
    if (!on) return;
    const alpha = Math.min(1, lit * 1.8);
    if (Math.abs(alpha - w.alpha) < 0.01) return;
    w.alpha = alpha;
    for (let k = 0; k < w.points.length; k += 1) {
      w.points.get(k).color = WINDOW_COLOURS[w.tones[k]].withAlpha(alpha);
    }
  }

  /** The church towers of a tile; the ones the map has in parts for close by only. */
  function raise(tile) {
    tile.steeples = [];
    for (const parted of [false, true]) {
      const list = tile.churches.filter((s) => s.parted === parted);
      const primitive = steeplePrimitive(list, painted);
      if (!primitive) continue;
      scene()?.primitives.add(primitive);
      tile.steeples.push({ primitive, parted, count: list.length });
    }
    tile.churches = null;
  }

  function build(tile) {
    raise(tile);
    if (!tile.towers.length) {
      tile.count = 0;
      return;
    }
    const instances = [];
    tile.windows = windowsOf(tile);
    for (const b of tile.towers) {
      const ground = groundAt(tile.ground, b.lat, b.lon);
      const [outer, ...holes] = b.rings.map((flat) => Cartesian3.fromDegreesArray(flat));
      // A part that starts in the air starts there; everything else goes
      // down to the lowest corner of its lattice square, so on a slope it
      // is buried rather than floating.
      const base = b.from > 0 ? ground.h + b.from : Math.min(ground.h, ground.low) - 1.5;
      instances.push(new GeometryInstance({
        geometry: new PolygonGeometry({
          polygonHierarchy: new PolygonHierarchy(outer, holes.map((h) => new PolygonHierarchy(h))),
          height: base,
          extrudedHeight: ground.h + b.h,
          vertexFormat: PerInstanceColorAppearance.VERTEX_FORMAT,
        }),
        attributes: { color: ColorGeometryInstanceAttribute.fromColor(pick(b.lat, b.lon)) },
      }));
    }
    tile.count = instances.length;
    let top = 0;
    for (const b of tile.towers) top = Math.max(top, b.h);
    tile.top = top;
    tile.towers = null; // the geometry has it now
    tile.ground = null;
    tile.primitive = new Primitive({
      geometryInstances: instances,
      appearance,
      asynchronous: true,
      releaseGeometryInstances: true,
      show: false,
    });
    scene()?.primitives.add(tile.primitive);
  }

  function request(tile) {
    tile.status = 'loading';
    tile.control = new AbortController();
    const signal = tile.control.signal;
    source ??= loader ?? startLoader(
      () => new Worker(new URL('./skylineworker.js', import.meta.url), { type: 'module' }),
      createSkylineLoader,
    );
    const { boxes, netherlands } = owned();
    source.load({ z: tile.z, x: tile.x, y: tile.y, cap: budget.cap, boxes, netherlands, spires: STEEPLES }, signal)
      .then(async (found) => {
        if (signal.aborted || gone) return;
        if (!found.towers.length && !found.steeples.length) {
          tile.status = 'built';
          tile.count = 0;
          return;
        }
        tile.towers = found.towers;
        const [ground, churches] = await Promise.all([
          found.towers.length ? groundOf(tile) : null,
          found.steeples.length ? footSteeples(viewer, found.steeples) : [],
        ]);
        tile.ground = ground;
        tile.churches = churches;
        if (signal.aborted || gone) return;
        tile.status = 'ground';
      })
      .catch((error) => {
        if (signal.aborted || gone) return;
        tile.status = 'failed';
        tile.retryAt = performance.now() + RETRY_MS;
        tile.towers = null;
        // The tile set itself could not be found: stop asking for a while.
        // Said in the console only; the city is then as it was before there
        // was a skyline, which is not worth a notice in the cockpit.
        if (error?.fatal) {
          outageUntil = performance.now() + OUTAGE_MS;
          for (const t of tiles.values()) if (t.status === 'failed') t.retryAt = Math.max(t.retryAt, outageUntil);
          console.warn(`skyline: ${error.message}`);
        }
      });
  }

  return {
    /** Every frame, after buildingstream's update: `near` is read here. */
    update(lat, lon, night = 0, agl = 0) {
      if (Math.abs(night - lit) > 0.02 || (night !== lit && (night === 0 || night === 1))) {
        lit = night;
        walls.wallLight = 1 - 0.88 * lit;
        light.x = walls.wallLight;
      }
      if (!enabled || gone || !started || !scene()) return;

      // Every frame, not every tick: the building stream swaps a cell to
      // full detail in one frame, and for the tenth of a second until the
      // next tick the towers would stand twice, flickering.
      for (const tile of tiles.values()) {
        const close = near(tile.cell);
        if (tile.primitive) tile.primitive.show = tile.primitive.ready && !close;
        for (const { primitive, parted } of tile.steeples ?? []) primitive.show = close || !parted;
      }

      const now = performance.now();
      if (now - lastTick < TICK_MS) return;
      lastTick = now;

      const isHigh = agl > HIGH_AGL_M;
      const moved = !lastPlan || isHigh !== high
        || Math.hypot((lat - lastPlan.lat) * 111320, (lon - lastPlan.lon) * 111320 * Math.cos((lat * Math.PI) / 180)) > 200;
      if (moved) {
        lastPlan = { lat, lon };
        high = isHigh;
        const wanted = new Map((high ? [] : skylinePlan(lat, lon, budget)).map((t) => [t.key, t]));
        for (const [key, t] of wanted) {
          const tile = tiles.get(key);
          if (tile) tile.distance = t.distance;
          else tiles.set(key, { ...t, cell: cellOf(t), status: 'queued' });
        }
        for (const tile of [...tiles.values()]) if (!wanted.has(tile.key)) drop(tile);
      }

      if (now >= outageUntil) {
        let flying = 0;
        for (const tile of tiles.values()) if (tile.status === 'loading') flying += 1;
        if (flying < IN_FLIGHT) {
          const queue = [...tiles.values()]
            .filter((t) => t.status === 'queued' || (t.status === 'failed' && now > t.retryAt))
            .sort((a, b) => a.distance - b.distance);
          for (const tile of queue.slice(0, IN_FLIGHT - flying)) request(tile);
        }
      }

      let nearest = null;
      for (const tile of tiles.values()) {
        if (tile.status === 'ground' && (!nearest || tile.distance < nearest.distance)) nearest = tile;
      }
      if (nearest) {
        build(nearest);
        nearest.status = 'built';
      }

      if (lit > 0.04) {
        let dark = null;
        for (const tile of tiles.values()) {
          if (tile.windows && !tile.windows.points && tile.primitive?.show
            && (!dark || tile.distance < dark.distance)) dark = tile;
        }
        if (dark) lightUp(dark);
      }
      for (const tile of tiles.values()) shine(tile);
    },

    /** For a test or the console: what is loaded and standing. */
    state() {
      const all = [...tiles.values()];
      let shownTiles = 0;
      let towers = 0;
      let hidden = 0;
      let windows = 0;
      let tallest = 0;
      let steeples = 0;
      for (const tile of all) {
        for (const { primitive, count } of tile.steeples ?? []) if (primitive.show) steeples += count;
        if (tile.primitive?.show) {
          shownTiles += 1;
          towers += tile.count ?? 0;
          tallest = Math.max(tallest, tile.top ?? 0);
        } else if (tile.primitive) hidden += tile.count ?? 0;
        if (tile.windows?.points?.show) windows += tile.windows.points.length;
      }
      return {
        enabled,
        dead: performance.now() < outageUntil,
        tiles: all.length,
        loading: all.filter((t) => t.status === 'loading').length,
        waiting: all.filter((t) => t.status === 'queued' || t.status === 'ground').length,
        failed: all.filter((t) => t.status === 'failed').length,
        shownTiles,
        towers,
        hidden,
        tallest,
        steeples,
        windows,
      };
    },

    toggle(on = !enabled) {
      enabled = on;
      if (!on) {
        for (const tile of [...tiles.values()]) drop(tile);
        lastPlan = null;
      }
      return enabled;
    },

    destroy() {
      gone = true;
      for (const tile of [...tiles.values()]) drop(tile);
      source?.stop?.();
    },
  };
}
