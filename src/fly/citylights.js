// The lights of every town in sight, after dark, anywhere on earth.
//
// From a cockpit at night a city is not a glow. It is points — more of them
// than can be counted, thinning into the suburbs, running together towards
// the horizon — and it is in sight from eighty kilometres. Until this file
// the simulator had the street lamps of the three kilometres round the
// aeroplane (streetlights.js), the mapped lamps of the baked fields
// (nightscape.js), and beyond that NASA's night photograph laid flat at a
// quarter strength (nightglow.js): one soft pixel every six hundred metres.
// Over Buenos Aires at 1,500 m that is a faint stain on a black floor.
//
// nightglow.js said what was missing when it was written: "Drawing the
// lights as lamps, sampled out of these tiles, is the version that would
// [make a city]". This is that, done in the browser rather than by a baker,
// so it holds for every town there is: the same tiles, read as numbers, and
// lamps stood where the light came from (citylamps.js has the arithmetic).
//
// The bounds, because this has to run on a tablet:
// - nothing by day, and nothing with `?citylights=0`;
// - network: the night photograph at level 8, where one tile is 150 km of
//   country and 20 to 80 kB — one to four for a whole flight's surroundings,
//   two in flight, a failed one left alone for a minute. And the terrain
//   on a 2.4 km lattice under the lit ground, at level 9: a handful of tiles;
// - memory and frame: a cap on the lamps standing (36,000 on a desktop,
//   9,000 on a touch screen) kept by thinning every pixel alike; the ground
//   is cut into blocks of 16 × 16 pixels, each one point collection, and a
//   frame spends a few milliseconds laying them. A block is only laid again when what it
//   should hold has changed by an eighth, so a town on the horizon is laid
//   once and left.
//
// Close in, the streets take over: within `near` of the eye these lamps are
// not drawn, because streetlights.js has the real streets there and a lamp
// scattered inside a 600 m pixel may stand in a park or a dock. Above the
// height where the street lamps stop, `near` is zero and these are all
// there is.
import {
  Cartesian3,
  Cartographic,
  Color,
  DistanceDisplayCondition,
  NearFarScalar,
  PointPrimitiveCollection,
  sampleTerrain,
} from 'cesium';
import {
  BLOCKS, GLOW_ZOOM, GROUND_SIDE, TILE_PX,
  blockWish, glowMap, horizonM, nodePlace, scatterBlock, tilesAround,
  RUNWAY_CLEAR_M,
} from './citylamps.js';

const TILES = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble'
  + `/default/2016-01-01/GoogleMapsCompatible_Level8/${GLOW_ZOOM}/{y}/{x}.png`;

const TICK_MS = 500;
const IN_FLIGHT = 2;
const RETRY_MS = 60000;
// Terrain for the lamps to stand on, asked at the nodes of a 2.4 km lattice
// (citylamps.js says why not finer). Level 9 has a post about every 600 m.
const GROUND_LEVEL = 9;
const GROUND_BATCH = 800;
// Above the ground by this much: the terrain drawn close to the eye is finer
// than level 9, and a lamp a few metres inside a rise is a lamp not drawn.
const LIFT_M = 25;
// Re-plan when the eye has moved this far, plus a share of its height.
const REPLAN_M = 1200;
// A block is laid again when its lamps should differ by more than this.
const TOLERANCE = 0.125;
const SODIUM = Color.fromCssColorString('#ffb765');
const LED = Color.fromCssColorString('#fff2dc');

/** A tile's pixels, read in the page. Replaced in the tests. */
async function fetchPixels(x, y, signal) {
  const response = await fetch(TILES.replace('{x}', x).replace('{y}', y), { signal });
  if (!response.ok) throw new Error(`night lights: HTTP ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob());
  const canvas = typeof OffscreenCanvas === 'undefined'
    ? Object.assign(document.createElement('canvas'), { width: TILE_PX, height: TILE_PX })
    : new OffscreenCanvas(TILE_PX, TILE_PX);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0, TILE_PX, TILE_PX);
  bitmap.close?.();
  return context.getImageData(0, 0, TILE_PX, TILE_PX).data;
}

/**
 * @param {object} viewer
 * @param {{pixels?: (x: number, y: number, signal: AbortSignal) => Promise<Uint8ClampedArray>,
 *   sample?: typeof sampleTerrain,
 *   runways?: (lat: number, lon: number, reachM: number) => object[] | null}} [options]
 *   `pixels` and `sample` for the tests; `runways` gives treetiles.js'
 *   `clearways` round a point, or null while the airport index is not there
 */
export function createCityLights(viewer, { pixels = fetchPixels, sample = sampleTerrain, runways = () => [] } = {}) {
  const phone = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const budget = phone ? { reach: 45000, cap: 9000 } : { reach: 80000, cap: 36000 };
  const tiles = new Map(); // 'x/y' -> tile
  const blocks = new Map(); // 'x/y/bx/by' -> { points, count, wish, near, alpha, far }
  let queue = []; // blocks to lay, nearest first
  let enabled = true;
  let gone = false;
  let shown = false;
  let lastTick = -Infinity;
  let lastFrame = 0;
  let planned = null; // the eye the standing plan was made for
  let dirty = false;
  let sampling = false;
  let owed = []; // lattice nodes whose ground is still to be asked
  let groundRetryAt = 0; // when a terrain request that failed may be made again
  let eye = null;
  let clear = []; // runway strips round the plan, where no lamp stands
  let clearReady = false;
  // What it has cost, for state(): the last terrain request from asking to
  // answer, the nodes asked in all, and the longest a frame spent laying.
  const stats = { groundMs: 0, groundAsked: 0, layMs: 0 };

  const scene = () => (viewer.isDestroyed?.() ? null : viewer.scene);

  const dropBlock = (key) => {
    const block = blocks.get(key);
    if (block?.points) scene()?.primitives.remove(block.points);
    blocks.delete(key);
  };
  const dropTile = (tile) => {
    tile.control?.abort();
    tiles.delete(tile.key);
    for (const key of [...blocks.keys()]) if (key.startsWith(`${tile.key}/`)) dropBlock(key);
  };

  function request(tile) {
    tile.status = 'loading';
    tile.control = new AbortController();
    const { signal } = tile.control;
    pixels(tile.x, tile.y, signal)
      .then((rgba) => {
        if (signal.aborted || gone) return;
        Object.assign(tile, glowMap(rgba));
        tile.ground = new Float32Array(GROUND_SIDE * GROUND_SIDE).fill(NaN);
        tile.asked = new Uint8Array(GROUND_SIDE * GROUND_SIDE);
        tile.status = 'ready';
        dirty = true;
      })
      .catch(() => {
        if (signal.aborted || gone) return;
        tile.status = 'failed';
        tile.retryAt = performance.now() + RETRY_MS;
      });
  }

  /**
   * Ask the terrain at the lattice nodes lamps were wanted round:
   * what a whole plan's blocks are owed, in one request, one at a time.
   */
  function askGround() {
    if (sampling || !owed.length) return;
    const batch = owed.splice(0, GROUND_BATCH);
    const points = batch.map(({ tile, index }) => {
      const { lat, lon } = nodePlace(tile, index);
      return Cartographic.fromDegrees(lon, lat);
    });
    sampling = true;
    const began = performance.now();
    const settle = (ok) => {
      sampling = false;
      stats.groundMs = Math.round(performance.now() - began);
      stats.groundAsked += points.length;
      if (gone) return;
      let known = 0;
      let sum = 0;
      for (const point of points) {
        if (ok && Number.isFinite(point.height)) { known += 1; sum += point.height; }
      }
      // Nothing came back at all: ask again on a later plan, not this one.
      if (!known) {
        const again = performance.now() + RETRY_MS;
        for (const { tile, index } of batch) { tile.asked[index] = 0; tile.groundAt = again; }
        groundRetryAt = again;
        return;
      }
      // A hole in the terrain (open sea, usually) stands at the batch's mean.
      const fill = sum / known;
      batch.forEach(({ tile, index }, k) => {
        const h = points[k].height;
        tile.ground[index] = Number.isFinite(h) ? h : fill;
      });
      dirty = true;
    };
    Promise.resolve()
      .then(() => sample(viewer.terrainProvider, GROUND_LEVEL, points))
      .then(() => settle(true), () => settle(false));
  }

  /** Decide what every block in reach should hold, and queue what differs. */
  function plan(now) {
    // The runways in reach, kept clear of lamps; asked once a plan. Until the
    // airport index is there this is null, and every block is laid again
    // when it arrives.
    const strips = runways(eye.lat, eye.lon, eye.reach + 10000);
    clear = (strips ?? []).map((r) => ({ ...r, half: Math.max(r.half, RUNWAY_CLEAR_M) }));
    clearReady = strips !== null;
    planned = { ...eye, clearReady };
    dirty = false;
    const wanted = tilesAround(eye.lat, eye.lon, eye.reach);
    const keep = new Set(wanted.map((t) => t.key));
    for (const tile of [...tiles.values()]) if (!keep.has(tile.key)) dropTile(tile);
    let flying = 0;
    for (const tile of tiles.values()) if (tile.status === 'loading') flying += 1;
    for (const t of wanted) {
      let tile = tiles.get(t.key);
      if (!tile) {
        tile = { key: t.key, x: t.x, y: t.y, status: 'queued' };
        tiles.set(t.key, tile);
      }
      const due = tile.status === 'queued' || (tile.status === 'failed' && now > tile.retryAt);
      if (due && flying < IN_FLIGHT) {
        request(tile);
        flying += 1;
      }
    }

    // What the light in reach asks for, and how far that is over the cap.
    const wishes = [];
    let total = 0;
    for (const tile of tiles.values()) {
      if (tile.status !== 'ready') continue;
      for (let by = 0; by < BLOCKS; by += 1) {
        for (let bx = 0; bx < BLOCKS; bx += 1) {
          const wish = blockWish(tile, bx, by, eye);
          if (!wish) continue;
          wishes.push({ key: `${tile.key}/${bx}/${by}`, tile, bx, by, ...wish });
          total += wish.lamps;
        }
      }
    }
    const scale = Math.min(1, budget.cap / Math.max(1, total));
    const standing = new Set();
    queue = [];
    for (const wish of wishes) {
      standing.add(wish.key);
      const lamps = wish.lamps * scale;
      const block = blocks.get(wish.key);
      const stale = !block
        || block.pending
        || block.near !== eye.near
        || block.far !== eye.far
        || block.clearReady !== clearReady
        || Math.abs(block.alpha - eye.alpha) > 0.06
        || Math.abs(lamps - block.wish) > TOLERANCE * Math.max(block.wish, 8);
      if (stale) queue.push({ ...wish, lamps, scale });
    }
    for (const key of [...blocks.keys()]) if (!standing.has(key)) dropBlock(key);
    queue.sort((a, b) => a.distance - b.distance);
  }

  /** Stand one block's lamps, replacing what it had. */
  function lay(job) {
    const view = scene();
    if (!view || job.tile.status !== 'ready') return;
    const lamps = scatterBlock(job.tile, job.bx, job.by, { ...eye, scale: job.scale, clear });
    const tile = job.tile;
    if (!(performance.now() < (tile.groundAt ?? 0))) {
      for (const index of lamps.missing) {
        if (tile.asked[index]) continue;
        tile.asked[index] = 1;
        owed.push({ tile, index });
      }
    }
    const old = blocks.get(job.key);
    let points = null;
    if (lamps.count) {
      points = new PointPrimitiveCollection();
      const see = new DistanceDisplayCondition(eye.near, eye.far);
      // Faded over the last third, so the edge of the lit world is not a line.
      const fade = new NearFarScalar(eye.far * 0.66, 1, eye.far, 0);
      const size = new NearFarScalar(2500, 1.5, 50000, 0.8);
      for (let k = 0; k < lamps.count; k += 1) {
        points.add({
          position: Cartesian3.fromDegrees(lamps.lon[k], lamps.lat[k], lamps.height[k] + LIFT_M),
          color: (lamps.led[k] ? LED : SODIUM).withAlpha((eye.alpha * lamps.shine[k]) / 255),
          pixelSize: 2,
          outlineWidth: 0,
          distanceDisplayCondition: see,
          translucencyByDistance: fade,
          scaleByDistance: size,
        });
      }
      points.show = shown;
      view.primitives.add(points);
    }
    if (old?.points) view.primitives.remove(old.points);
    blocks.set(job.key, {
      points,
      count: lamps.count,
      wish: job.lamps,
      near: eye.near,
      far: eye.far,
      alpha: eye.alpha,
      clearReady,
      // Lamps are still owed where the ground has not answered yet.
      pending: lamps.missing.length > 0,
    });
  }

  const showAll = (on) => {
    shown = on;
    for (const block of blocks.values()) if (block.points) block.points.show = on;
  };

  return {
    /**
     * Every frame. Lays blocks for a few milliseconds; plans twice a second.
     *
     * @param {number} night  0 by day, 1 after civil twilight
     * @param {number} agl    metres above the ground
     * @param {number} [visibilityM]  sky.state.visibility
     * @param {number} [near]  metres round the eye that street lamps have
     */
    update(lat, lon, night = 0, agl = 0, visibilityM = 60000, near = 0) {
      if (gone || !scene()) return;
      const dark = night > 0.04;
      if (!enabled || !dark) {
        if (shown) showAll(false);
        return;
      }
      // A few milliseconds of laying a frame, so a town arrives over a second
      // without a frame being late for it; more when frames are slow anyway.
      const now = performance.now();
      const spend = Math.min(40, Math.max(4, (now - lastFrame) * 0.1));
      lastFrame = now;
      while (eye && queue.length && performance.now() - now < spend) lay(queue.shift());
      stats.layMs = Math.max(stats.layMs, Math.round(performance.now() - now));
      if (!queue.length || owed.length >= GROUND_BATCH) askGround();
      if (now - lastTick < TICK_MS) return;
      lastTick = now;

      const height = Math.max(0, agl);
      // A lamp carries half as far again as the reported visibility, as
      // runwaylamps.js has it for every other lamp here.
      const murk = Number.isFinite(visibilityM) ? Math.max(900, visibilityM * 1.45) : budget.reach;
      // Rounded, so that a breath of haze is not a reason to lay a town again.
      const far = Math.max(2000, Math.round(Math.min(budget.reach, murk, horizonM(height)) / 2000) * 2000);
      eye = { lat, lon, agl: height, reach: far, far, near, alpha: Math.min(1, night * 1.3) };
      if (!shown) showAll(true);
      const moved = planned
        ? Math.hypot((lat - planned.lat) * 111320, (lon - planned.lon) * 111320 * Math.cos((lat * Math.PI) / 180))
        : Infinity;
      const climbed = planned ? Math.abs(height - planned.agl) : Infinity;
      const waiting = [...tiles.values()].some((t) => t.status === 'queued' || (t.status === 'failed' && now > t.retryAt));
      if (groundRetryAt && now > groundRetryAt) {
        groundRetryAt = 0;
        dirty = true;
      }
      if (dirty || waiting
        || moved > REPLAN_M + 0.2 * height
        || climbed > 300 + 0.2 * planned.agl
        || planned.near !== near || planned.far !== far
        || (!planned.clearReady && runways(lat, lon, 0) !== null)
        || Math.abs(planned.alpha - eye.alpha) > 0.06) plan(now);
    },

    /**
     * Whether any lamps are standing and shown. The glow layer is turned
     * down where they are: a photograph laid under them at full strength is
     * a grey sheet, and the lamps are what should be seen.
     */
    get lit() {
      if (!shown) return false;
      for (const block of blocks.values()) if (block.count) return true;
      return false;
    },

    /** For a test or the console: what is loaded and what stands. */
    state() {
      const all = [...blocks.values()];
      return {
        enabled,
        tiles: [...tiles.values()].filter((t) => t.status === 'ready').length,
        failed: [...tiles.values()].filter((t) => t.status === 'failed').length,
        blocks: all.filter((b) => b.points).length,
        lamps: shown ? all.reduce((sum, b) => sum + b.count, 0) : 0,
        queued: queue.length,
        reach: eye?.far ?? 0,
        near: eye?.near ?? 0,
        ...stats,
      };
    },

    toggle(on = !enabled) {
      enabled = on;
      if (!on) {
        for (const key of [...blocks.keys()]) dropBlock(key);
        queue = [];
        planned = null;
        shown = false;
      }
      return enabled;
    },

    destroy() {
      gone = true;
      for (const tile of [...tiles.values()]) dropTile(tile);
      queue = [];
      owed = [];
    },
  };
}
