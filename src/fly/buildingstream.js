// Buildings everywhere the baked boxes are not, streamed around the aeroplane.
//
// What it draws and from where is in buildingtiles.js; this is the Cesium
// side: one batched `Primitive` per tile, so a tile is one draw call however
// many houses it holds, placed on the terrain and swapped between the two
// levels of detail without a building ever standing twice.
//
// The bounds, because this has to run on a tablet:
// - memory: at most `maxCells` cells, each at most four tiles, each at most
//   `cap` buildings. On a desktop that is 2,000 per near tile and 700 per
//   far one, on a touch screen 800 and 250; the far ring is cut from the
//   outside in when there are more cells than that.
// - frame: decoding happens in a worker; the main thread does its book-
//   keeping ten times a second and builds one tile's instances per tick at
//   most, and Cesium makes the geometry on its own workers.
// - network: three tiles in flight at once, nearest first; a tile that is no
//   longer wanted is aborted; a tile that failed waits before it is asked
//   again; and if the archive itself cannot be found the stream stops asking
//   and says so once, leaving the baked boxes to stand on their own.
//
// `?buildings=0` switches it off. `__fly.buildings.state()` says what it is
// doing, which is what scripts/test-buildings.mjs reads.
import {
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
  sampleTerrainMostDetailed,
} from 'cesium';
import { createLoader, plan, tileOwned, tilesOf } from './buildingtiles.js';
import { tileBounds } from './vectortile.js';
import { WINDOW_COLOURS, pick, wallAppearance } from './facade.js';
import { windowSpots } from './windowspots.js';
import { startLoader } from './tileworker.js';

// Ground samples per tile side, and the terrain level a far tile is sampled
// at, are in the budget below. It was 9 everywhere and level 11 far: a
// lattice 200 m apart near and 400 m far, which on flat ground is plenty and
// in hills put the ground of one house in eight in Gap, and one in five in
// Genova, more than four metres above or below the terrain it stands on
// (scripts/test-footing.mjs). The houses sunk into a hillside went missing;
// the ones on a valley floor stood on stilts. What a finer lattice costs is
// main-thread time: Cesium finds the height of a point by walking every
// triangle of its terrain tile, 12-23 µs a point measured here, so 25 × 25
// is about 12 ms a near tile on a desktop and 17 × 17 a third of that.
const RETRY_MS = 30000;
// A lattice square whose corners differ by more than this (a slope of about
// one in nine at the near spacing of 70 m) has its buildings sampled exactly.
const STEEP_M = 8;
const OUTAGE_MS = 120000; // after the archive could not be found at all
const IN_FLIGHT = 3;
const TICK_MS = 100;
// Above this a 9 m house is under a pixel even straight down, and at 450 kt
// a new cell comes into reach every half minute: megabytes for nothing.
const HIGH_AGL_M = 4500;
// Lit windows, the same points the baked towns have (windowspots.js). The
// near ring is within 1.5 km and the far ring within 6.5, so this is well
// inside the range the baked windows are drawn to.
const WINDOW_RANGE_M = 9000;

/**
 * @param {object} viewer
 * @param {{owned?: () => {boxes: number[][], netherlands: boolean}, runways?: (bounds: number[]) => object[],
 *   ready?: Promise<unknown>, onStatus?: (message: string) => void, loader?: object}} [options]
 *   `owned` is scenery.owned: where the baked world has the buildings already.
 *   Nothing is asked for before `ready` settles, because a tile built before
 *   the boxes are registered would draw a second copy of a baked town.
 *   `runways(bounds)` gives the runway strips (buildingtiles' `runwayStrips`)
 *   that reach into a tile's [south, west, north, east], where a traced
 *   footprint is a runway marking and not a building.
 */
export function createBuildingStream(viewer, { owned = () => ({ boxes: [], netherlands: false }), runways = () => [], ready = Promise.resolve(), onStatus, loader = null } = {}) {
  const phone = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  // Far tiles are sampled at level 13 on a desktop, which is about what the
  // globe draws two to six kilometres out, and level 12 on a touch screen,
  // a quarter of the terrain tiles to download.
  const budget = phone
    ? { near: 1200, far: 4500, maxCells: 24, nearCap: 800, farCap: 250, nearWindows: 500, farWindows: 120, nearGrid: 17, farGrid: 17, farLevel: 12, steepCap: 150 }
    : { near: 1500, far: 6500, maxCells: 40, nearCap: 2000, farCap: 700, nearWindows: 1800, farWindows: 500, nearGrid: 25, farGrid: 17, farLevel: 13, steepCap: 600 };
  const walls = { wallLight: 1 };
  const appearance = wallAppearance(walls);
  const tiles = new Map(); // 'z/x/y' -> tile
  const cells = new Map(); // 'z/x/y' of the zoom-13 cell -> { shown: mode | null }
  let wanted = new Map(); // cell key -> cell from plan()
  let source = null;
  let enabled = true;
  let started = false;
  let outageUntil = 0; // the archive could not be found: stop asking for a while
  let told = false;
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
    if (tile.windows?.points) scene()?.primitives.remove(tile.windows.points);
    tile.windows = null;
    tiles.delete(tile.key);
  };

  /** Ground under a tile, as an n × n lattice of ellipsoid heights. */
  async function groundOf(tile) {
    const [south, west, north, east] = tileBounds(tile.z, tile.x, tile.y);
    const n = tile.z >= 14 ? budget.nearGrid : budget.farGrid;
    const points = [];
    for (let r = 0; r < n; r += 1) {
      for (let c = 0; c < n; c += 1) {
        points.push(Cartographic.fromDegrees(west + ((east - west) * c) / (n - 1), south + ((north - south) * r) / (n - 1)));
      }
    }
    const provider = viewer.terrainProvider;
    if (tile.z >= 14) {
      try {
        await sampleTerrainMostDetailed(provider, points);
      } catch {
        await sampleTerrain(provider, budget.farLevel, points);
      }
    } else await sampleTerrain(provider, budget.farLevel, points);
    const heights = points.map((p) => (Number.isFinite(p.height) ? p.height : NaN));
    const known = heights.filter(Number.isFinite);
    if (known.length < heights.length / 2) throw new Error('no terrain under the tile');
    const fill = known.reduce((a, b) => a + b, 0) / known.length;
    const g = { south, west, north, east, n, heights: heights.map((h) => (Number.isFinite(h) ? h : fill)), exact: null };
    if (tile.z >= 14) await steepGround(tile, g);
    return g;
  }

  /**
   * On a steep lattice square the blend of its four corners can be metres
   * off the ground drawn (on Genova's hillsides 5-8 % of houses ended more
   * than 4 m sunk; 2-5 % with this). Near tiles sample those buildings exactly, steepest
   * first and at most budget.steepCap a tile (16 µs each), so the cost stays a few
   * milliseconds where the ground is flat or the tile is far.
   */
  async function steepGround(tile, g) {
    const steep = [];
    tile.buildings.forEach((b, i) => {
      const { relief } = groundAt(g, b.lat, b.lon);
      if (relief > STEEP_M) steep.push([relief, i]);
    });
    if (!steep.length) return;
    steep.sort((a, b) => b[0] - a[0]);
    const pick = steep.slice(0, budget.steepCap);
    const points = pick.map(([, i]) => Cartographic.fromDegrees(tile.buildings[i].lon, tile.buildings[i].lat));
    try {
      await sampleTerrainMostDetailed(viewer.terrainProvider, points);
    } catch {
      return; // the lattice stands
    }
    g.exact = new Float64Array(tile.buildings.length).fill(NaN);
    pick.forEach(([, i], k) => { if (Number.isFinite(points[k].height)) g.exact[i] = points[k].height; });
  }

  /**
   * Height of the ground at a point, and the lowest corner of the lattice
   * square it is in. The building's walls go down to the lowest corner, so
   * on a slope the uphill side is buried rather than the downhill side
   * hanging in the air: the lattice is 70-200 m apart and the terrain drawn
   * is finer than that.
   */
  const groundAt = (g, lat, lon) => {
    const { n } = g;
    const fx = Math.min(n - 1.0001, Math.max(0, ((lon - g.west) / (g.east - g.west)) * (n - 1)));
    const fy = Math.min(n - 1.0001, Math.max(0, ((lat - g.south) / (g.north - g.south)) * (n - 1)));
    const c = Math.floor(fx);
    const r = Math.floor(fy);
    const tx = fx - c;
    const ty = fy - r;
    const at = (rr, cc) => g.heights[rr * n + cc];
    const a = at(r, c);
    const b = at(r, c + 1);
    const d = at(r + 1, c);
    const e = at(r + 1, c + 1);
    const low = Math.min(a, b, d, e);
    return {
      h: a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + d * (1 - tx) * ty + e * tx * ty,
      low,
      relief: Math.max(a, b, d, e) - low,
    };
  };

  /** groundAt, with the exact height where steepGround found one. */
  const footOf = (g, b, i) => {
    const ground = groundAt(g, b.lat, b.lon);
    const exact = g.exact?.[i];
    if (Number.isFinite(exact)) {
      ground.h = exact;
      ground.low = Math.min(ground.low, exact);
    }
    return ground;
  };

  /**
   * Where one tile's lit windows are, kept as plain numbers: the points
   * themselves are only made after dark (lightUp), so a flight by day pays
   * a few typed arrays for them and no primitives. Thinned evenly to the tile's share, so a dense block
   * does not spend the whole budget on its first street.
   */
  function windowsOf(tile, ground, cap) {
    const lat = [];
    const lon = [];
    const height = [];
    const tone = [];
    for (const [i, b] of tile.buildings.entries()) {
      const flat = b.rings[0];
      // The ring as [lat, lon], closed: a cut footprint comes back open.
      const ring = [];
      for (let k = 0; k < flat.length; k += 2) ring.push([flat[k + 1], flat[k]]);
      if (ring.length > 2) ring.push(ring[0]);
      const base = footOf(ground, b, i).h;
      windowSpots(ring, b.h, base, (la, lo, h, t) => {
        lat.push(la); lon.push(lo); height.push(h); tone.push(t);
      });
    }
    const stride = lat.length > cap ? lat.length / cap : 1;
    const n = Math.min(lat.length, cap);
    const spots = new Float64Array(n * 3);
    const tones = new Uint8Array(n);
    for (let k = 0; k < n; k += 1) {
      const i = Math.floor(k * stride);
      spots[k * 3] = lat[i];
      spots[k * 3 + 1] = lon[i];
      spots[k * 3 + 2] = height[i];
      tones[k] = tone[i];
    }
    return n ? { spots, tones, points: null, alpha: -1 } : null;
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

  /** Fade a tile's windows to the hour, and show them with their buildings. */
  function shine(tile) {
    const w = tile.windows;
    if (!w?.points) return;
    const on = lit > 0.04 && Boolean(tile.primitive?.show);
    w.points.show = on;
    if (!on) return;
    // A window comes on earlier than a street lamp does, as in scenery.js.
    const alpha = Math.min(1, lit * 1.8);
    if (Math.abs(alpha - w.alpha) < 0.01) return;
    w.alpha = alpha;
    for (let k = 0; k < w.points.length; k += 1) {
      w.points.get(k).color = WINDOW_COLOURS[w.tones[k]].withAlpha(alpha);
    }
  }

  function build(tile) {
    const instances = [];
    tile.windows = tile.buildings.length
      ? windowsOf(tile, tile.ground, tile.z >= 14 ? budget.nearWindows : budget.farWindows)
      : null;
    // [lat, lon, wall bottom, ground] a building, for scripts/test-footing.mjs.
    const feet = new Float32Array(tile.buildings.length * 4);
    for (const [i, b] of tile.buildings.entries()) {
      const ground = footOf(tile.ground, b, i);
      const [outer, ...holes] = b.rings.map((flat) => Cartesian3.fromDegreesArray(flat));
      const base = Math.min(ground.h, ground.low) - 1.5;
      feet.set([b.lat, b.lon, base, ground.h], instances.length * 4);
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
    tile.feet = feet.subarray(0, instances.length * 4);
    // Kept for the test that checks a baked box is left alone: two numbers
    // a building, against the kilobytes of geometry it has.
    tile.centres = Float32Array.from(tile.buildings.flatMap((b) => [b.lat, b.lon]));
    tile.buildings = null; // the geometry has it now
    tile.ground = null;
    if (!instances.length) return;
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
    const { boxes, netherlands } = owned();
    if (tileOwned(tile.z, tile.x, tile.y, { boxes, netherlands })) {
      // Nothing of ours could stand here: done, and empty, without asking.
      tile.status = 'built';
      tile.count = 0;
      return;
    }
    tile.status = 'loading';
    tile.control = new AbortController();
    const signal = tile.control.signal;
    source ??= loader ?? startLoader(
      () => new Worker(new URL('./buildingworker.js', import.meta.url), { type: 'module' }),
      createLoader,
    );
    let strips = [];
    try {
      strips = runways(tileBounds(tile.z, tile.x, tile.y)) ?? [];
    } catch {
      // Without the index a tile is drawn as it comes, markings and all.
    }
    source.load({ z: tile.z, x: tile.x, y: tile.y, cap: tile.z >= 14 ? budget.nearCap : budget.farCap, boxes, netherlands, runways: strips }, signal)
      .then(async (buildings) => {
        if (signal.aborted || gone) return;
        tile.buildings = buildings;
        tile.ground = buildings.length ? await groundOf(tile) : null;
        if (signal.aborted || gone) return;
        tile.status = 'ground';
      })
      .catch((error) => {
        if (signal.aborted || gone) return;
        tile.status = 'failed';
        tile.retryAt = performance.now() + RETRY_MS;
        tile.buildings = null;
        // The archive itself is not there — the release list is down, or
        // both releases answer 410. Stop asking for two minutes rather
        // than retrying every tile against a service that is not answering,
        // and say so once a session, not once a tile.
        if (error?.fatal) {
          outageUntil = performance.now() + OUTAGE_MS;
          for (const t of tiles.values()) if (t.status === 'failed') t.retryAt = Math.max(t.retryAt, outageUntil);
          if (!told) {
            told = true;
            const message = `Buildings outside the baked towns are unavailable (${error.message}); flying on the baked ones.`;
            console.warn(message);
            onStatus?.(message);
          }
        }
      });
  }

  /** Whether every tile a cell needs at a mode is built, or known empty. */
  const complete = (cell, mode) => tilesOf({ ...cell, mode }).every((t) => {
    const tile = tiles.get(`${t.z}/${t.x}/${t.y}`);
    return tile && tile.status === 'built' && (!tile.primitive || tile.primitive.ready);
  });

  const showCell = (cell, mode, on) => {
    for (const t of tilesOf({ ...cell, mode })) {
      const tile = tiles.get(`${t.z}/${t.x}/${t.y}`);
      if (tile?.primitive) tile.primitive.show = on;
    }
  };

  return {
    /**
     * Every frame, next to scenery.update; does its work ten times a second.
     *
     * @param {number} [agl] metres above the ground; above HIGH_AGL_M
     *   nothing is asked for and what stands is let go.
     */
    update(lat, lon, night = 0, agl = 0) {
      if (Math.abs(night - lit) > 0.02 || (night !== lit && (night === 0 || night === 1))) {
        lit = night;
        walls.wallLight = 1 - 0.88 * lit;
      }
      if (!enabled || gone || !started || !scene()) return;
      const now = performance.now();
      if (now - lastTick < TICK_MS) return;
      lastTick = now;
      if (now < outageUntil) return;

      // Re-plan when the aeroplane has moved a couple of hundred metres, or
      // has climbed out of (or come back into) reach.
      const isHigh = agl > HIGH_AGL_M;
      const moved = !lastPlan || isHigh !== high
        || Math.hypot((lat - lastPlan.lat) * 111320, (lon - lastPlan.lon) * 111320 * Math.cos((lat * Math.PI) / 180)) > 200;
      if (moved) {
        lastPlan = { lat, lon };
        high = isHigh;
        wanted = new Map((high ? [] : plan(lat, lon, budget)).map((cell) => {
          // A little hysteresis, or a cell on the line swaps level and
          // downloads itself again every time a circuit passes it.
          if (cells.get(cell.key)?.shown === 'near' && cell.distance <= budget.near * 1.3) cell.mode = 'near';
          return [cell.key, cell];
        }));
        const needed = new Set();
        for (const [key, cell] of wanted) {
          for (const t of tilesOf(cell)) needed.add(`${t.z}/${t.x}/${t.y}`);
          // Keep what a cell is showing until its replacement is complete.
          const shown = cells.get(key)?.shown;
          if (shown && shown !== cell.mode) for (const t of tilesOf({ ...cell, mode: shown })) needed.add(`${t.z}/${t.x}/${t.y}`);
          for (const t of tilesOf(cell)) {
            const k = `${t.z}/${t.x}/${t.y}`;
            const tile = tiles.get(k);
            if (!tile) tiles.set(k, { key: k, ...t, status: 'queued', distance: cell.distance });
            else tile.distance = cell.distance;
          }
        }
        for (const tile of [...tiles.values()]) if (!needed.has(tile.key)) drop(tile);
        for (const key of [...cells.keys()]) if (!wanted.has(key)) cells.delete(key);
      }

      // Fetch, nearest first.
      let flying = 0;
      for (const tile of tiles.values()) if (tile.status === 'loading') flying += 1;
      if (flying < IN_FLIGHT) {
        const queue = [...tiles.values()]
          .filter((t) => t.status === 'queued' || (t.status === 'failed' && now > t.retryAt))
          .sort((a, b) => a.distance - b.distance);
        for (const tile of queue.slice(0, IN_FLIGHT - flying)) request(tile);
      }

      // Build at most one tile a tick: constructing two thousand instances
      // is a few milliseconds, and a burst of them is a stutter.
      let nearest = null;
      for (const tile of tiles.values()) {
        if (tile.status === 'ground' && (!nearest || tile.distance < nearest.distance)) nearest = tile;
      }
      if (nearest) {
        build(nearest);
        nearest.status = 'built';
      }

      // After dark, the windows of one standing tile a tick, nearest first;
      // and every tile's windows follow its buildings and the hour.
      if (lit > 0.04) {
        let dark = null;
        for (const tile of tiles.values()) {
          if (tile.windows && !tile.windows.points && tile.primitive?.show
            && (!dark || tile.distance < dark.distance)) dark = tile;
        }
        if (dark) lightUp(dark);
      }

      // Swap a cell to its wanted mode only once all of that mode is there,
      // and then hide the other mode in the same frame: never both at once.
      for (const [key, cell] of wanted) {
        const state = cells.get(key) ?? { shown: null };
        cells.set(key, state);
        if (state.shown === cell.mode || !complete(cell, cell.mode)) continue;
        if (state.shown) {
          showCell(cell, state.shown, false);
          for (const t of tilesOf({ ...cell, mode: state.shown })) {
            const tile = tiles.get(`${t.z}/${t.x}/${t.y}`);
            if (tile) drop(tile);
          }
        }
        showCell(cell, cell.mode, true);
        state.shown = cell.mode;
      }
      for (const tile of tiles.values()) shine(tile);
    },

    /** For a test or the console: what is wanted, loaded and standing. */
    state() {
      const all = [...tiles.values()];
      let shownTiles = 0;
      let buildings = 0;
      let windows = 0;
      for (const tile of all) {
        if (tile.primitive?.show) { shownTiles += 1; buildings += tile.count ?? 0; }
        if (tile.windows?.points?.show) windows += tile.windows.points.length;
      }
      const near = [...cells.entries()].filter(([, c]) => c.shown === 'near').length;
      return {
        enabled,
        dead: performance.now() < outageUntil,
        cells: wanted.size,
        near,
        far: [...cells.values()].filter((c) => c.shown === 'far').length,
        tiles: all.length,
        loading: all.filter((t) => t.status === 'loading').length,
        failed: all.filter((t) => t.status === 'failed').length,
        shownTiles,
        buildings,
        windows,
      };
    },

    /** [lat, lon, wall bottom, ground, tile zoom] of every building standing, for a test. */
    footings() {
      const out = [];
      for (const tile of tiles.values()) {
        if (!tile.primitive?.show || !tile.feet) continue;
        for (let i = 0; i < tile.feet.length; i += 4) out.push([...tile.feet.subarray(i, i + 4), tile.z]);
      }
      return out;
    },

    /** [lat, lon] of every building standing, for a test. */
    centroids() {
      const out = [];
      for (const tile of tiles.values()) {
        if (!tile.primitive?.show || !tile.centres) continue;
        for (let i = 0; i < tile.centres.length; i += 2) out.push([tile.centres[i], tile.centres[i + 1]]);
      }
      return out;
    },

    toggle(on = !enabled) {
      enabled = on;
      if (!on) {
        for (const tile of [...tiles.values()]) drop(tile);
        cells.clear();
        lastPlan = null;
      }
      return enabled;
    },

    destroy() {
      gone = true;
      for (const tile of [...tiles.values()]) drop(tile);
      cells.clear();
      source?.stop?.();
    },
  };
}
