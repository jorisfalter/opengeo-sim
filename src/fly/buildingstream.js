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
  ShowGeometryInstanceAttribute,
  sampleTerrain,
  sampleTerrainMostDetailed,
} from 'cesium';
import {
  createLoader, onPaved, pavedGround, plan, tileOwned, tilesOf, tracedOnPaved, wallDepth,
} from './buildingtiles.js';
import { widthOf } from './paving.js';
import { tileBounds } from './vectortile.js';
import { READ_ROOFS, WINDOW_COLOURS, colourOf, wallAppearance } from './facade.js';
import { windowSpots } from './windowspots.js';
import { LAP_M } from './roofs.js';
import { ROOFS_AT_ONCE, SLOPED, roofPrimitive } from './roofmesh.js';
import { startLoader } from './tileworker.js';

const GRID = 9; // ground samples per tile side
const STEEP_M = 8; // a lattice square that falls more than this is measured per building
const FAR_STEEP_LEVEL = 13; // terrain level for that in the far ring
const RETRY_MS = 30000;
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
 * @param {{owned?: () => {boxes: number[][], netherlands: boolean}, ready?: Promise<unknown>,
 *   onStatus?: (message: string) => void, loader?: object}} [options]
 *   `owned` is scenery.owned: where the baked world has the buildings already.
 *   Nothing is asked for before `ready` settles, because a tile built before
 *   the boxes are registered would draw a second copy of a baked town.
 *   `runways(bounds)` gives the runway strips (buildingtiles' `runwayStrips`)
 *   that reach into a tile's [south, west, north, east], where a traced
 *   footprint is a runway marking and not a building.
 */
export function createBuildingStream(viewer, { owned = () => ({ boxes: [], netherlands: false }), runways = () => [], ready = Promise.resolve(), onStatus, loader = null } = {}) {
  const phone = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const budget = phone
    ? { near: 1200, far: 4500, maxCells: 24, nearCap: 800, farCap: 250, nearWindows: 500, farWindows: 120 }
    : { near: 1500, far: 6500, maxCells: 40, nearCap: 2000, farCap: 700, nearWindows: 1800, farWindows: 500 };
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
    for (const { primitive } of tile.roofs ?? []) scene()?.primitives.remove(primitive);
    tile.roofs = null;
    tile.toRoof = null;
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
    const provider = viewer.terrainProvider;
    if (tile.z >= 14) {
      try {
        await sampleTerrainMostDetailed(provider, points);
      } catch {
        await sampleTerrain(provider, 11, points);
      }
    } else await sampleTerrain(provider, 11, points);
    const heights = points.map((p) => (Number.isFinite(p.height) ? p.height : NaN));
    const known = heights.filter(Number.isFinite);
    if (known.length < heights.length / 2) throw new Error('no terrain under the tile');
    const fill = known.reduce((a, b) => a + b, 0) / known.length;
    return { south, west, north, east, heights: heights.map((h) => (Number.isFinite(h) ? h : fill)) };
  }

  /**
   * Height of the ground at a point, and the lowest corner of the lattice
   * square it is in. The building's walls go down to the lowest corner, so
   * on a slope the uphill side is buried rather than the downhill side
   * hanging in the air: the lattice is 300 m apart and the terrain drawn is
   * finer than that.
   */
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
      relief: Math.max(a, b, d, e) - Math.min(a, b, d, e),
    };
  };

  /**
   * The ground each building stands on: `b.ground` and `b.foot`, its lowest
   * wall. On the flat the lattice will do. Where a square of it falls more
   * than STEEP_M it does not: between posts 300 m apart a hollow is missed
   * whole, and the houses of Saint-Barthélemy stood on their foundations
   * like towers of ten floors. Those buildings are measured one by one. The
   * points of a tile share a few terrain tiles, so it is a handful of
   * requests and not thousands.
   */
  async function settle(tile) {
    const g = tile.ground;
    const square = ((g.north - g.south) * 111320) / (GRID - 1);
    const steep = [];
    for (const b of tile.buildings) {
      const at = groundAt(g, b.lat, b.lon);
      b.ground = at.h;
      b.foot = Math.min(at.h, at.low) - 1.5;
      if (at.relief > STEEP_M) steep.push({ b, relief: at.relief, point: Cartographic.fromDegrees(b.lon, b.lat) });
    }
    if (!steep.length) return;
    try {
      const points = steep.map((s) => s.point);
      if (tile.z >= 14) await sampleTerrainMostDetailed(viewer.terrainProvider, points);
      else await sampleTerrain(viewer.terrainProvider, FAR_STEEP_LEVEL, points);
    } catch {
      return; // the lattice's answer stands
    }
    for (const { b, relief, point } of steep) {
      if (!Number.isFinite(point.height)) continue;
      b.ground = point.height;
      b.foot = point.height - wallDepth(relief, square, b.area);
    }
  }

  /**
   * Where one tile's lit windows are, kept as plain numbers: the points
   * themselves are only made after dark (lightUp), so a flight by day pays
   * a few typed arrays for them and no primitives. Thinned evenly to the tile's share, so a dense block
   * does not spend the whole budget on its first street.
   */
  function windowsOf(tile, cap) {
    const lat = [];
    const lon = [];
    const height = [];
    const tone = [];
    for (const b of tile.buildings) {
      const flat = b.rings[0];
      // The ring as [lat, lon], closed: a cut footprint comes back open.
      const ring = [];
      for (let i = 0; i < flat.length; i += 2) ring.push([flat[i + 1], flat[i]]);
      if (ring.length > 2) ring.push(ring[0]);
      const base = b.ground;
      windowSpots(ring, b.cap?.eave ?? b.h, base, (la, lo, h, t) => {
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
        show: !w.off?.has(k),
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

  // The pavement of the fields come past, by code: see pavedGround. A few,
  // because the next field's arrives before the last one is out of sight.
  const paved = new Map();
  const isPaved = (b) => [...paved.values()].some((ground) => tracedOnPaved(ground, b));

  /** Take what stands on a field's pavement out of a tile that is built. */
  function clearTile(tile, ground) {
    if (tile.traced?.length && tile.primitive && !tile.primitive.ready) return false;
    const away = new Set();
    for (const b of tile.traced ?? []) {
      if (b.gone || !tracedOnPaved(ground, b)) continue;
      const attributes = tile.primitive?.getGeometryInstanceAttributes(b.id);
      if (!attributes) continue;
      attributes.show = ShowGeometryInstanceAttribute.toValue(false, attributes.show);
      b.gone = true;
      away.add(b.id);
      // Its lit windows with it.
      const w = tile.windows;
      for (let k = 0; w && k < w.tones.length; k += 1) {
        if (Math.abs(w.spots[k * 3] - b.lat) > 0.001 || !onPaved(ground, w.spots[k * 3], w.spots[k * 3 + 1])) continue;
        if (w.points) w.points.get(k).show = false;
        (w.off ??= new Set()).add(k);
      }
    }
    if (away.size) unroof(tile, away);
    return true;
  }

  /** Put the next few hundred of a tile's sloping roofs on, not yet shown. */
  function roofOver(tile) {
    const houses = tile.toRoof.splice(0, ROOFS_AT_ONCE);
    if (!tile.toRoof.length) tile.toRoof = null;
    const primitive = roofPrimitive(houses, appearance, Boolean(tile.primitive?.show));
    if (!primitive) return;
    scene()?.primitives.add(primitive);
    // Kept only where a building may still have to go: see clearTile.
    (tile.roofs ??= []).push({ primitive, houses: tile.traced?.length ? houses : null, count: houses.length });
  }

  /** Take the roofs off buildings that are gone, by their id in the tile. */
  function unroof(tile, ids) {
    if (tile.toRoof) tile.toRoof = tile.toRoof.filter((house) => !ids.has(house.id));
    if (!tile.toRoof?.length) tile.toRoof = null;
    tile.roofs = (tile.roofs ?? []).flatMap((batch) => {
      const houses = batch.houses?.filter((house) => !ids.has(house.id));
      if (!houses || houses.length === batch.houses.length) return [batch];
      const primitive = roofPrimitive(houses, appearance, batch.primitive.show);
      scene()?.primitives.remove(batch.primitive);
      if (!primitive) return [];
      scene()?.primitives.add(primitive);
      return [{ primitive, houses, count: houses.length }];
    });
  }

  function build(tile) {
    const instances = [];
    if (paved.size) tile.buildings = tile.buildings.filter((b) => !b.traced || !isPaved(b));
    tile.windows = tile.buildings.length
      ? windowsOf(tile, tile.z >= 14 ? budget.nearWindows : budget.farWindows)
      : null;
    for (const b of tile.buildings) {
      const [outer, ...holes] = b.rings.map((flat) => Cartesian3.fromDegreesArray(flat));
      instances.push(new GeometryInstance({
        geometry: new PolygonGeometry({
          polygonHierarchy: new PolygonHierarchy(outer, holes.map((h) => new PolygonHierarchy(h))),
          height: b.foot,
          extrudedHeight: b.ground + (b.cap ? b.cap.eave + LAP_M : b.h),
          // A sloping roof goes on in its own primitive; and nobody sees
          // the underside of a house.
          closeTop: !b.cap,
          closeBottom: false,
          vertexFormat: PerInstanceColorAppearance.VERTEX_FORMAT,
        }),
        id: instances.length,
        attributes: {
          color: ColorGeometryInstanceAttribute.fromColor(colourOf(b)),
          show: new ShowGeometryInstanceAttribute(true),
        },
      }));
    }
    tile.count = instances.length;
    // [lat, lon, wall bottom, ground] a building, for scripts/test-footing.mjs.
    tile.feet = Float32Array.from(tile.buildings.flatMap((b) => [b.lat, b.lon, b.foot, b.ground]));
    // Kept for the test that checks a baked box is left alone: two numbers
    // a building, against the kilobytes of geometry it has.
    tile.centres = Float32Array.from(tile.buildings.flatMap((b) => [b.lat, b.lon]));
    // The machine-traced ones, for when the field's pavement comes later.
    tile.traced = tile.buildings
      .map((b, id) => (b.traced ? { id, lat: b.lat, lon: b.lon, area: b.area, rings: [b.rings[0]] } : null))
      .filter(Boolean);
    const capped = tile.buildings.flatMap((b, id) => (b.cap ? [{ id, cap: b.cap, ground: b.ground, colour: colourOf(b) }] : []));
    tile.toRoof = capped.length ? capped : null;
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
    source.load({ z: tile.z, x: tile.x, y: tile.y, cap: tile.z >= 14 ? budget.nearCap : budget.farCap, boxes, netherlands, runways: strips, roofs: READ_ROOFS, sloped: SLOPED }, signal)
      .then(async (buildings) => {
        if (signal.aborted || gone) return;
        tile.buildings = buildings;
        tile.ground = buildings.length ? await groundOf(tile) : null;
        if (signal.aborted || gone) return;
        if (tile.ground) await settle(tile);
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
    return tile && tile.status === 'built' && (!tile.primitive || tile.primitive.ready)
      && !tile.toRoof && (tile.roofs ?? []).every(({ primitive }) => primitive.ready);
  });

  const showCell = (cell, mode, on) => {
    for (const t of tilesOf({ ...cell, mode })) {
      const tile = tiles.get(`${t.z}/${t.x}/${t.y}`);
      if (tile?.primitive) tile.primitive.show = on;
      for (const { primitive } of tile?.roofs ?? []) primitive.show = on;
    }
  };

  return {
    /**
     * A field's pavement has arrived: no traced roof stands on it, in the
     * tiles still to come and in the ones already standing.
     */
    pave(icao, surfaces) {
      const ground = pavedGround(surfaces, widthOf);
      if (!ground || gone) return;
      paved.delete(icao);
      paved.set(icao, ground);
      while (paved.size > 4) paved.delete(paved.keys().next().value);
      for (const tile of tiles.values()) if (tile.status === 'built') (tile.toClear ??= []).push(ground);
    },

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

      for (const tile of tiles.values()) {
        if (tile.toClear) tile.toClear = tile.toClear.filter((ground) => !clearTile(tile, ground));
        if (tile.toClear?.length === 0) tile.toClear = null;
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
      } else {
        // In a tick of its own: the walls' geometry is made on a worker, a
        // roof's is not.
        for (const tile of tiles.values()) {
          if (tile.toRoof && (!nearest || tile.distance < nearest.distance)) nearest = tile;
        }
        if (nearest) roofOver(nearest);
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

    /**
     * The level a zoom-13 cell ('13/x/y') is drawn at right now: 'near',
     * 'far', or null. skyline.js hides its towers where this is 'near',
     * because there every building already stands at its own height.
     */
    shown: (cell) => cells.get(cell)?.shown ?? null,

    /** For a test or the console: what is wanted, loaded and standing. */
    state() {
      const all = [...tiles.values()];
      let shownTiles = 0;
      let buildings = 0;
      let windows = 0;
      let slopes = 0;
      for (const tile of all) {
        if (tile.primitive?.show) { shownTiles += 1; buildings += tile.count ?? 0; }
        for (const { primitive, count } of tile.roofs ?? []) if (primitive.show) slopes += count;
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
        slopes,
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
