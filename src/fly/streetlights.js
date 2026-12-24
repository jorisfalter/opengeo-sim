// Street lamps everywhere, streamed around the aeroplane after dark.
//
// What is lit and where the lamps stand is streettiles.js; this is the
// Cesium side. One zoom-13 cell is one point collection, laid on the
// terrain, and the cells are the building stream's (buildingtiles.plan), so
// the two streams agree about what is near.
//
// The bounds, because this has to run on a tablet:
// - nothing at all by day, nothing above HIGH_AGL_M (where nightglow.js has
//   the city as a glow and a lamp is under a pixel), and nothing with
//   `?streets=0`;
// - memory and frame: at most `maxCells` cells of at most `cap` lamps, on a
//   desktop 8 × 4,000 and on a touch screen 4 × 1,500; the lamps are laid in
//   a worker and a tick builds one cell at most;
// - network: one tile per cell, 30 to 190 kB, two in flight, nearest first,
//   aborted when no longer wanted, cached by the browser for as long as the
//   tile set lives; a failed cell waits before it is asked again, and if the
//   tile service cannot be found the stream stops asking for two minutes.
//
// Where a baked field already stands its street lamps as OpenStreetMap maps
// them (nightscape.js), `owned` says so and no lamp is laid within fifty
// metres of one: a mapped street keeps exactly its mapped lamps, and the
// streets nobody mapped lamps on are lit like any other.
import {
  Cartesian3,
  Cartographic,
  Color,
  DistanceDisplayCondition,
  NearFarScalar,
  PointPrimitiveCollection,
  sampleTerrain,
  sampleTerrainMostDetailed,
} from 'cesium';
import { plan } from './buildingtiles.js';
import { murkRange } from './runwaylamps.js';
import { STREET_ZOOM, createStreetLoader } from './streettiles.js';
import { tileBounds } from './vectortile.js';
import { startLoader } from './tileworker.js';

const GRID = 13; // ground samples per cell side: about 300 m apart
const TICK_MS = 200;
const IN_FLIGHT = 2;
const RETRY_MS = 30000;
const OUTAGE_MS = 120000;
// Above this the nightglow layer is at full strength and a street lamp is
// a fraction of a pixel.
const HIGH_AGL_M = 3000;
// The lamp on its pole, as nightscape.js stands its mapped ones, plus the
// metre of slack it gives them for the drawn terrain being coarser than the
// probed one.
const LAMP_HEIGHT_M = 9;
const LAMP_RANGE_M = 9000;
const SODIUM = Color.fromCssColorString('#ffb765');
const LED = Color.fromCssColorString('#fff2dc');

/**
 * @param {object} viewer
 * @param {{owned?: () => {key: string, has: (lat: number, lon: number) => boolean},
 *   onStatus?: (message: string) => void, loader?: object}} [options]
 *   `owned` is where somebody else lays the street lamps already; when its
 *   `key` changes the standing cells are laid again without the owned ones.
 */
export function createStreetLights(viewer, { owned = () => ({ key: '', has: () => false }), onStatus, loader = null } = {}) {
  const phone = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const budget = phone
    ? { reach: 1800, maxCells: 4, cap: 1500 }
    : { reach: 2800, maxCells: 8, cap: 4000 };
  const cells = new Map(); // 'z/x/y' -> cell
  let source = null;
  let enabled = true;
  let gone = false;
  let lit = 0;
  let murked = -1;
  let ownedKey = '';
  let lastTick = -Infinity;
  let lastPlan = null;
  let outageUntil = 0;
  let told = false;
  let shown = false;

  const scene = () => (viewer.isDestroyed?.() ? null : viewer.scene);

  const drop = (cell) => {
    cell.control?.abort();
    if (cell.points) scene()?.primitives.remove(cell.points);
    cell.points = null;
    cells.delete(cell.key);
  };

  /** Ground under a cell, as a GRID × GRID lattice of ellipsoid heights. */
  async function groundOf(cell) {
    const [south, west, north, east] = tileBounds(cell.z, cell.x, cell.y);
    const points = [];
    for (let r = 0; r < GRID; r += 1) {
      for (let c = 0; c < GRID; c += 1) {
        points.push(Cartographic.fromDegrees(west + ((east - west) * c) / (GRID - 1), south + ((north - south) * r) / (GRID - 1)));
      }
    }
    const provider = viewer.terrainProvider;
    try {
      await sampleTerrainMostDetailed(provider, points);
    } catch {
      await sampleTerrain(provider, 11, points);
    }
    const heights = points.map((p) => (Number.isFinite(p.height) ? p.height : NaN));
    const known = heights.filter(Number.isFinite);
    if (known.length < heights.length / 2) throw new Error('no terrain under the cell');
    const fill = known.reduce((a, b) => a + b, 0) / known.length;
    return { south, west, north, east, heights: heights.map((h) => (Number.isFinite(h) ? h : fill)) };
  }

  const groundAt = (g, lat, lon) => {
    const fx = Math.min(GRID - 1.0001, Math.max(0, ((lon - g.west) / (g.east - g.west)) * (GRID - 1)));
    const fy = Math.min(GRID - 1.0001, Math.max(0, ((lat - g.south) / (g.north - g.south)) * (GRID - 1)));
    const c = Math.floor(fx);
    const r = Math.floor(fy);
    const tx = fx - c;
    const ty = fy - r;
    const at = (rr, cc) => g.heights[rr * GRID + cc];
    return at(r, c) * (1 - tx) * (1 - ty) + at(r, c + 1) * tx * (1 - ty)
      + at(r + 1, c) * (1 - tx) * ty + at(r + 1, c + 1) * tx * ty;
  };

  /** The distance a lamp carries in this weather, shared by every lamp. */
  const reach = () => {
    const far = murked < 0 ? LAMP_RANGE_M : murkRange(LAMP_RANGE_M, murked);
    return {
      see: new DistanceDisplayCondition(0, far),
      // Faded over the last third, as nightscape.js does, so the edge of the
      // lamps is not a line on the ground.
      fade: new NearFarScalar(far * 0.66, 1, far, 0),
    };
  };

  function build(cell, mine) {
    if (cell.points) scene()?.primitives.remove(cell.points);
    cell.points = null;
    cell.count = 0;
    const { lamps, led } = cell.lamps;
    if (!led.length) return;
    const points = new PointPrimitiveCollection();
    const { see, fade } = reach();
    const scale = new NearFarScalar(300, 2, 6000, 1);
    const alpha = Math.min(1, lit * 1.3);
    const tones = [];
    for (let k = 0; k < led.length; k += 1) {
      const lat = lamps[k * 2];
      const lon = lamps[k * 2 + 1];
      if (mine.has(lat, lon)) continue;
      points.add({
        position: Cartesian3.fromDegrees(lon, lat, groundAt(cell.ground, lat, lon) + LAMP_HEIGHT_M),
        color: (led[k] ? LED : SODIUM).withAlpha(alpha),
        pixelSize: 3,
        outlineWidth: 0,
        distanceDisplayCondition: see,
        translucencyByDistance: fade,
        scaleByDistance: scale,
      });
      tones.push(led[k]);
    }
    cell.tones = tones;
    cell.alpha = alpha;
    cell.count = points.length;
    if (!points.length) return;
    points.show = false;
    cell.points = points;
    scene()?.primitives.add(points);
  }

  function request(cell) {
    cell.status = 'loading';
    cell.control = new AbortController();
    const signal = cell.control.signal;
    source ??= loader ?? startLoader(
      () => new Worker(new URL('./streetworker.js', import.meta.url), { type: 'module' }),
      createStreetLoader,
    );
    source.load({ z: cell.z, x: cell.x, y: cell.y, cap: budget.cap }, signal)
      .then(async (lamps) => {
        if (signal.aborted || gone) return;
        cell.lamps = lamps;
        cell.litKm = lamps.litKm;
        cell.ground = lamps.count ? await groundOf(cell) : null;
        if (signal.aborted || gone) return;
        cell.status = 'ground';
      })
      .catch((error) => {
        if (signal.aborted || gone) return;
        cell.status = 'failed';
        cell.retryAt = performance.now() + RETRY_MS;
        if (error?.fatal) {
          outageUntil = performance.now() + OUTAGE_MS;
          if (!told) {
            told = true;
            const message = `Street lamps outside the baked fields are unavailable (${error.message}).`;
            console.warn(message);
            onStatus?.(message);
          }
        }
      });
  }

  const showAll = (on) => {
    shown = on;
    for (const cell of cells.values()) if (cell.points) cell.points.show = on;
  };

  return {
    /**
     * Every frame; does its work five times a second.
     *
     * @param {number} night  0 by day, 1 after civil twilight
     * @param {number} agl    metres above the ground
     * @param {number} [visibilityM]  sky.state.visibility
     */
    update(lat, lon, night = 0, agl = 0, visibilityM = 60000) {
      const now = performance.now();
      if (now - lastTick < TICK_MS) return;
      lastTick = now;
      const dark = night > 0.04;
      const low = agl <= HIGH_AGL_M;
      if (!enabled || gone || !scene() || !dark || !low) {
        if (shown) showAll(false);
        // Climbed out of reach: let the lamps go, they are megabytes of
        // points nobody can see. By day they are only hidden, so dusk and
        // dawn in one place do not fetch the town twice.
        if (!low) for (const cell of [...cells.values()]) drop(cell);
        if (!low) lastPlan = null;
        lit = night;
        return;
      }

      // The hour and the weather, which every standing lamp follows.
      const alpha = Math.min(1, night * 1.3);
      const murk = Math.abs(visibilityM - murked) >= 400 || murked < 0;
      if (murk) murked = visibilityM;
      lit = night;
      const { see, fade } = murk ? reach() : {};
      for (const cell of cells.values()) {
        if (!cell.points) continue;
        const recolour = Math.abs(alpha - cell.alpha) > 0.02;
        if (!recolour && !murk) continue;
        cell.alpha = alpha;
        for (let k = 0; k < cell.points.length; k += 1) {
          const point = cell.points.get(k);
          if (recolour) point.color = (cell.tones[k] ? LED : SODIUM).withAlpha(alpha);
          if (murk) {
            point.distanceDisplayCondition = see;
            point.translucencyByDistance = fade;
          }
        }
      }
      if (now < outageUntil) {
        if (!shown) showAll(true);
        return;
      }

      // A baked field arrived or left: lay the standing cells again.
      const mine = owned();
      if (mine.key !== ownedKey) {
        ownedKey = mine.key;
        for (const cell of cells.values()) if (cell.status === 'built') cell.status = 'ground';
      }

      if (!lastPlan || Math.hypot((lat - lastPlan.lat) * 111320, (lon - lastPlan.lon) * 111320 * Math.cos((lat * Math.PI) / 180)) > 200) {
        lastPlan = { lat, lon };
        const wanted = plan(lat, lon, { near: budget.reach, far: budget.reach * 1.25, maxCells: budget.maxCells });
        const keep = new Set();
        for (const c of wanted) {
          keep.add(c.key);
          const cell = cells.get(c.key);
          // A cell already standing is kept a little beyond reach, or a
          // circuit along its edge fetches it again every lap.
          if (!cell && c.distance <= budget.reach) {
            cells.set(c.key, { key: c.key, z: STREET_ZOOM, x: c.x, y: c.y, status: 'queued', distance: c.distance });
          } else if (cell) cell.distance = c.distance;
        }
        for (const cell of [...cells.values()]) if (!keep.has(cell.key)) drop(cell);
      }

      let flying = 0;
      for (const cell of cells.values()) if (cell.status === 'loading') flying += 1;
      if (flying < IN_FLIGHT) {
        const queue = [...cells.values()]
          .filter((c) => c.status === 'queued' || (c.status === 'failed' && now > c.retryAt))
          .sort((a, b) => a.distance - b.distance);
        for (const cell of queue.slice(0, IN_FLIGHT - flying)) request(cell);
      }

      // One cell a tick: four thousand points is a few milliseconds.
      let nearest = null;
      for (const cell of cells.values()) {
        if (cell.status === 'ground' && (!nearest || cell.distance < nearest.distance)) nearest = cell;
      }
      if (nearest) {
        if (nearest.ground) build(nearest, mine);
        nearest.status = 'built';
      }
      showAll(true);
    },

    /** For a test or the console: what is wanted, loaded and standing. */
    state() {
      const all = [...cells.values()];
      return {
        enabled,
        dead: performance.now() < outageUntil,
        cells: all.length,
        loading: all.filter((c) => c.status === 'loading').length,
        failed: all.filter((c) => c.status === 'failed').length,
        built: all.filter((c) => c.status === 'built').length,
        lamps: all.reduce((sum, c) => sum + (c.points?.show ? c.points.length : 0), 0),
        litKm: Math.round(all.reduce((sum, c) => sum + (c.litKm ?? 0), 0)),
        visibility: murked,
      };
    },

    toggle(on = !enabled) {
      enabled = on;
      if (!on) {
        for (const cell of [...cells.values()]) drop(cell);
        lastPlan = null;
        shown = false;
      }
      return enabled;
    },

    destroy() {
      gone = true;
      for (const cell of [...cells.values()]) drop(cell);
      source?.stop?.();
    },
  };
}
