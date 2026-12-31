// Trees everywhere the baked boxes are not, planted around the aeroplane.
//
// Where they stand is treetiles.js; this is the Cesium side. A zoom-13 cell
// (the building stream's cells, buildingtiles.plan) is fetched and scattered
// once, and comes back cut into squares of about 600 m. Only the squares
// within reach of the aeroplane are planted, one billboard collection each,
// and a square is let go again when it falls behind — so what stands is a
// disc of trees that travels with the aeroplane, and its size is the bound.
//
// The bounds, because this has to run on a tablet:
// - nothing above HIGH_AGL_M, where a tree is under a pixel, and nothing
//   with `?trees=0`;
// - memory and frame: the trees within `budget.reach` (a desktop 1.6 km at
//   42 m apart, at most 8,000; a touch screen 0.9 km at 60 m, at most
//   1,600), nearest squares first; the scattering is done in a worker; the planting goes through
//   trees.js' slices, one square at a time, so it never holds a frame;
// - network: one tile per cell, 10 to 190 kB and the same tile the street
//   lamps and the painted roads read, two in flight, nearest first, aborted
//   when no longer wanted; a failed cell waits before it is asked again, and
//   if the tile service cannot be found the stream stops asking for two
//   minutes. And one picture of the measured canopy (canopy.js, 263 kB) per
//   four cells, which the browser keeps for a year; `canopy: false` plants
//   the mapped woods alone. The trees mapped one by one, street trees and
//   rows (mappedtrees.js), come from the tile the pylons read anyway
//   (`mapped`), and are waited for at most MAPPED_WAIT_MS after the woods.
//
// The trees fade in over the last quarter of the reach, so a square never
// appears: it is planted invisible and walks into view.
//
// `__fly.trees.state()` says what it is doing, which is what
// scripts/test-trees.mjs reads.
import { Cartesian3, Color, NearFarScalar } from 'cesium';
import { plan } from './buildingtiles.js';
import { plantSpots } from './trees.js';
import { mergeMapped } from './mappedtrees.js';
import { TREE_ZOOM, createTreeLoader, unpack } from './treetiles.js';
import { startLoader } from './tileworker.js';

const TICK_MS = 100;
const IN_FLIGHT = 2;
const RETRY_MS = 30000;
const OUTAGE_MS = 120000;
// A twenty-metre tree seen from here is three pixels on a desktop screen,
// and at the speeds flown up here a square is behind before it is planted.
const HIGH_AGL_M = 2500;
// Half the diagonal of a square at the equator, where they are largest: a
// square is planted when any of it could be within reach.
const CHUNK_REACH_M = 440;
// How much nearer a waiting square has to be than the farthest one standing
// before they change places, so two squares at one distance do not take
// turns.
const SWAP_M = 150;
const METERS_PER_DEGREE = 111320;
// How long a cell's woods wait for its street trees: the tile they are in
// is the pylons', a megabyte or more in a city, and the woods should not
// stand back for it. A cell whose tile comes later goes without them.
const MAPPED_WAIT_MS = 8000;

/**
 * @param {object} viewer
 * @param {{owned?: () => number[][], runways?: (bounds: number[]) => object[],
 *   ready?: Promise<unknown>, onStatus?: (message: string) => void, loader?: object,
 *   plant?: Function, canopy?: boolean, mapped?: Function}} [options]
 *   `owned` gives the boxes ([south, west, north, east]) whose woods somebody
 *   else plants. `runways(bounds)` gives treetiles' `clearways` for a tile.
 *   Nothing is asked for before `ready` settles, because a tile scattered
 *   before the boxes are known would plant a baked wood a second time.
 *   `mapped(request, signal)` is pylons.js' shared `pylonSource().load`,
 *   which gives a tile's mapped trees for `{x, y, trees: true}`; without it
 *   only the woods are planted. `loader`, `plant` and `mappedWaitMs` are
 *   for the test.
 */
export function createTreeStream(viewer, { owned = () => [], runways = () => [], ready = Promise.resolve(), onStatus, loader = null, plant = plantSpots, canopy = true, mapped = null, mappedWaitMs = MAPPED_WAIT_MS } = {}) {
  const phone = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  // The reach and the spacing are chosen so that the ceiling is never met:
  // unbroken forest out to reach + CHUNK_REACH_M is 7,400 trees at 42 m on a
  // desktop and 1,570 at 60 m on a touch screen. The ceiling is there for a
  // map that is denser than a forest can be, and when it is met the trees
  // stop short of where they fade, which shows as an edge.
  const budget = phone
    ? { reach: 900, trees: 1600, maxCells: 6, spacing: 60 }
    : { reach: 1600, trees: 8000, maxCells: 9, spacing: 42 };
  const fade = new NearFarScalar(budget.reach * 0.75, 1, budget.reach, 0);
  const cells = new Map(); // 'z/x/y' -> cell
  let source = null;
  let enabled = true;
  let started = false;
  let gone = false;
  let lastTick = -Infinity;
  let lastPlan = null;
  let outageUntil = 0;
  let told = false;
  let standing = 0; // trees in planted squares, planted or about to be
  let growing = null; // the square being planted now
  // A billboard is not lit by anything, so a tree is told the hour: by night
  // it is as dark as the walls of the building stream (1 - 0.88 × night),
  // or a wood would stand pale green on black ground.
  let lit = 0;
  let shade = Color.WHITE;

  Promise.resolve(ready).catch(() => {}).then(() => { started = true; });

  const scene = () => (viewer.isDestroyed?.() ? null : viewer.scene);

  const uproot = (chunk) => {
    if (!chunk.planting) return;
    scene()?.primitives.remove(chunk.planting.billboards);
    standing -= chunk.looks.length;
    if (growing === chunk) growing = null;
    chunk.planting = null;
  };

  const drop = (cell) => {
    cell.control?.abort();
    for (const chunk of cell.chunks ?? []) uproot(chunk);
    cells.delete(cell.key);
  };

  const dropAll = () => {
    for (const cell of [...cells.values()]) drop(cell);
    lastPlan = null;
  };

  function request(cell) {
    cell.status = 'loading';
    cell.control = new AbortController();
    const signal = cell.control.signal;
    source ??= loader ?? startLoader(
      () => new Worker(new URL('./treeworker.js', import.meta.url), { type: 'module' }),
      createTreeLoader,
    );
    let strips = [];
    try {
      strips = runways(cell.bbox) ?? [];
    } catch {
      // Without the airport index the woods are planted as mapped.
    }
    const boxes = owned();
    const woods = source.load({ z: TREE_ZOOM, x: cell.x, y: cell.y, spacing: budget.spacing, boxes, strips, canopy }, signal);
    // Asked for together; never a reason for the woods to fail.
    const single = mapped
      ? Promise.race([
        Promise.resolve().then(() => mapped({ x: cell.x, y: cell.y, trees: true }, signal)).catch(() => null),
        woods.then(() => new Promise((done) => { setTimeout(done, mappedWaitMs, null); }), () => null),
      ])
      : null;
    Promise.all([woods, single])
      .then(([result, more]) => {
        if (signal.aborted || gone) return;
        const skip = boxes.length
          ? (lat, lon) => boxes.some(([s, w, n, e]) => lat >= s && lat <= n && lon >= w && lon <= e)
          : null;
        const merged = more ? mergeMapped(result, more, TREE_ZOOM, cell.x, cell.y, { spacing: budget.spacing, skip, strips }) : result;
        cell.chunks = merged.chunks;
        cell.count = merged.count;
        cell.single = merged.mapped ?? 0;
        cell.status = 'built';
      })
      .catch((error) => {
        if (signal.aborted || gone) return;
        cell.status = 'failed';
        cell.retryAt = performance.now() + RETRY_MS;
        if (error?.fatal) {
          outageUntil = performance.now() + OUTAGE_MS;
          if (!told) {
            told = true;
            const message = `Trees outside the baked towns are unavailable (${error.message}).`;
            console.warn(message);
            onStatus?.(message);
          }
        }
      });
  }

  function grow(chunk) {
    const spots = new Array(chunk.looks.length);
    for (let k = 0; k < spots.length; k += 1) {
      spots[k] = {
        position: Cartesian3.fromDegrees(chunk.spots[k * 2 + 1], chunk.spots[k * 2]),
        ...unpack(chunk.looks[k]),
      };
    }
    chunk.planting = plant(viewer, spots, { fade, color: shade });
    standing += spots.length;
    growing = chunk;
  }

  return {
    /**
     * Every frame, next to the building stream; works ten times a second.
     *
     * @param {number} [agl] metres above the ground
     * @param {number} [night] 0 by day, 1 after civil twilight
     */
    update(lat, lon, agl = 0, night = 0) {
      if (!enabled || gone || !started || !scene()) return;
      const now = performance.now();
      if (now - lastTick < TICK_MS) return;
      lastTick = now;
      if (Math.abs(night - lit) > 0.03 || (night !== lit && (night === 0 || night === 1))) {
        lit = night;
        const level = 1 - 0.88 * lit;
        shade = new Color(level, level, level, 1);
        for (const cell of cells.values()) {
          for (const chunk of cell.chunks ?? []) {
            const standingNow = chunk.planting?.billboards;
            if (!standingNow?.length) continue;
            for (let i = 0; i < standingNow.length; i += 1) standingNow.get(i).color = shade;
          }
        }
      }
      if (agl > HIGH_AGL_M) {
        // Climbed out of reach: thousands of billboards nobody can see.
        if (cells.size) dropAll();
        return;
      }

      const k = Math.cos((lat * Math.PI) / 180);
      const far = budget.reach + CHUNK_REACH_M;
      if (now >= outageUntil && (!lastPlan || Math.hypot((lat - lastPlan.lat) * METERS_PER_DEGREE, (lon - lastPlan.lon) * METERS_PER_DEGREE * k) > 150)) {
        lastPlan = { lat, lon };
        const wanted = plan(lat, lon, { near: far, far: far * 1.3, maxCells: budget.maxCells });
        const keep = new Set();
        for (const c of wanted) {
          keep.add(c.key);
          const cell = cells.get(c.key);
          // A cell already there is kept a little beyond reach, or a circuit
          // along its edge fetches and scatters it again every lap.
          if (!cell && c.distance <= far) {
            cells.set(c.key, { key: c.key, x: c.x, y: c.y, bbox: c.bbox, status: 'queued', distance: c.distance });
          } else if (cell) cell.distance = c.distance;
        }
        for (const cell of [...cells.values()]) if (!keep.has(cell.key)) drop(cell);
      }

      if (now >= outageUntil) {
        let flying = 0;
        for (const cell of cells.values()) if (cell.status === 'loading') flying += 1;
        if (flying < IN_FLIGHT) {
          const queue = [...cells.values()]
            .filter((c) => c.status === 'queued' || (c.status === 'failed' && now > c.retryAt))
            .sort((a, b) => a.distance - b.distance);
          for (const cell of queue.slice(0, IN_FLIGHT - flying)) request(cell);
        }
      }

      // The squares: let go what has fallen behind, and find the nearest one
      // within reach that is not standing yet.
      let next = null;
      for (const cell of cells.values()) {
        for (const chunk of cell.chunks ?? []) {
          const d = Math.hypot((lat - chunk.lat) * METERS_PER_DEGREE, (lon - chunk.lon) * METERS_PER_DEGREE * k);
          chunk.distance = d;
          if (chunk.planting) {
            // Kept a little beyond reach as well, for the same circuit.
            if (d > far * 1.25) uproot(chunk);
          } else if (d <= far && (!next || d < next.distance)) next = chunk;
        }
      }
      // One square at a time, each finished before the next is begun, so
      // two woods never share a frame's allowance.
      if (growing && (growing.planting?.tally.finished ?? true)) growing = null;
      if (next && !growing) {
        if (standing + next.looks.length > budget.trees) {
          // Full. Give up the farthest square standing if it is farther
          // than the one waiting: the trees belong round the aeroplane.
          let farthest = null;
          for (const cell of cells.values()) {
            for (const chunk of cell.chunks ?? []) {
              if (chunk.planting && (!farthest || chunk.distance > farthest.distance)) farthest = chunk;
            }
          }
          if (farthest && farthest.distance > next.distance + SWAP_M) uproot(farthest);
        }
        if (standing + next.looks.length <= budget.trees) grow(next);
      }
    },

    /** For a test or the console: what is wanted, loaded and standing. */
    state() {
      const all = [...cells.values()];
      let squares = 0;
      let planted = 0;
      let longest = 0;
      for (const cell of all) {
        for (const chunk of cell.chunks ?? []) {
          if (!chunk.planting) continue;
          squares += 1;
          planted += chunk.planting.planted ?? 0;
          longest = Math.max(longest, chunk.planting.tally?.longest ?? 0);
        }
      }
      return {
        enabled,
        canopy,
        dead: performance.now() < outageUntil,
        cells: all.length,
        loading: all.filter((c) => c.status === 'loading').length,
        failed: all.filter((c) => c.status === 'failed').length,
        built: all.filter((c) => c.status === 'built').length,
        mapped: all.reduce((sum, c) => sum + (c.count ?? 0), 0),
        single: all.reduce((sum, c) => sum + (c.single ?? 0), 0),
        squares,
        wanted: standing,
        trees: planted,
        sliceMs: Math.round(longest * 10) / 10,
        budget: budget.trees,
        reach: budget.reach,
      };
    },

    toggle(on = !enabled) {
      enabled = on;
      if (!on) dropAll();
      return enabled;
    },

    destroy() {
      gone = true;
      dropAll();
      source?.stop?.();
    },
  };
}
