// Water towers, storage tanks and silos round the aeroplane, anywhere on earth.
//
// Where they stand and their shape come from tanktiles.js; this is the Cesium
// side. A zoom-13 cell is one mesh and one draw call, a few thousand corners
// where there is a depot and none where there is nothing, which is most cells.
//
// The bounds, because this has to run on a tablet: the reach of the pylons
// (4.5 km, 3 km on a touch screen), `cap` of them in a cell with the largest
// first, nothing above HIGH_AGL_M, and one cell at a time. The tile is the one
// the pylons read, so there is no download for them.
// `?tanks=0` leaves them out. `__fly.tanks.state()` says what stands.
//
// `createStanding` is the part of this that is not about tanks: substations.js
// raises its steel with it.
import {
  Appearance, BoundingSphere, Cartesian2, Cartesian3, Cartographic, ComponentDatatype, Geometry, GeometryAttribute,
  GeometryInstance, Matrix4, Primitive, PrimitiveType, Transforms, sampleTerrain,
} from 'cesium';
import { inNetherlands, plan } from './buildingtiles.js';
import { KIND, tankMesh } from './tanktiles.js';

const TICK_MS = 250;
const RETRY_MS = 30000;
const HIGH_AGL_M = 3000; // as pylons.js
const GROUND_LEVEL = 13; // of the terrain, as pylons.js
const COARSE_LEVEL = 11;
const SLICE_MS = 3; // of building a frame, as pylons.js: an oil port has a hundred in a cell
const M = 111320;

const VERTEX = `
in vec3 position3DHigh;
in vec3 position3DLow;
in vec3 face;
in vec3 colour;
in float batchId;
out vec3 v_face;
out vec3 v_colour;
void main() {
  v_face = face;
  v_colour = colour;
  gl_Position = czm_modelViewProjectionRelativeToEye * czm_computePosition();
}`;

const FRAGMENT = `
in vec3 v_face;
in vec3 v_colour;
uniform vec2 u_light;   // what is left of the day, and the night
void main() {
  vec3 up = normalize(czm_encodedCameraPositionMCHigh + czm_encodedCameraPositionMCLow);
  vec3 sun = czm_inverseViewRotation * czm_lightDirectionEC;
  vec3 n = normalize(v_face);
  // The same sun as on the buildings (facade.js) and the control towers.
  float lit = 0.62 + 0.52 * max(dot(n, sun), 0.0) * smoothstep(-0.05, 0.12, dot(sun, up)) + 0.10 * abs(dot(n, up));
  out_FragColor = vec4(v_colour * lit * u_light.x + v_colour * 0.05 * u_light.y, 1.0);
}`;

/**
 * @param {object} viewer
 * @param {object} options
 * @param {{load: Function}} options.loader  pylons.js' `pylonSource`, which the pylons share
 * @param {Promise<unknown>} [options.ready]  the towns go first
 */
export const createTanks = (viewer, options) => createStanding(viewer, {
  ...options,
  ask: { tanks: true },
  // PDOK's 3D tiles have every water tower in the Netherlands already.
  keep: (t) => !inNetherlands(t.lat, t.lon),
  meshOf: tankMesh,
  tally: (standing) => ({
    tanks: standing.filter((t) => t.kind === KIND.tank).length,
    silos: standing.filter((t) => t.kind === KIND.silo).length,
    towers: standing.filter((t) => t.kind === KIND.tower).length,
  }),
});

/**
 * Things of the pylons' tile that stand on the ground, a mesh a cell: the
 * tanks above, and the substations of substations.js.
 *
 * @param {object} viewer
 * @param {object} options
 * @param {{load: Function}} options.loader
 * @param {Promise<unknown>} [options.ready]
 * @param {object} options.ask  what to ask the loader for, beside the cell
 * @param {(thing: object) => boolean} [options.keep]
 * @param {(thing: object) => number[][]} [options.feetOf]  more points of a thing to ask the ground for,
 *   [east, north] in metres from it; their heights above its own ground come back as `thing.lift`
 * @param {(thing: object) => {position: number[], normal: number[], colour: number[], index: number[]}} options.meshOf
 * @param {(standing: object[]) => Record<string, number>} options.tally  what `state()` counts
 * @param {number[]} [options.caps]  the most in a cell, with a mouse and on a touch screen
 * @param {(cell: object, standing: object[]) => void} [options.built]
 * @param {(cell: object) => void} [options.dropped]
 */
export function createStanding(viewer, {
  loader, ready = Promise.resolve(), ask, keep = () => true, feetOf = () => [], meshOf, tally, caps = [400, 150],
  built = () => {}, dropped = () => {},
}) {
  const phone = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const budget = phone ? { reach: 3000, maxCells: 10, cap: caps[1] } : { reach: 4500, maxCells: 20, cap: caps[0] };
  const cells = new Map(); // 'z/x/y' -> cell
  const light = new Cartesian2(1, 0);
  const appearance = new Appearance({
    translucent: false, closed: false, vertexShaderSource: VERTEX, fragmentShaderSource: FRAGMENT,
    renderState: { depthTest: { enabled: true }, depthMask: true, cull: { enabled: false } },
  });
  appearance.uniforms = { u_light: light };
  let enabled = true;
  let started = false;
  let gone = false;
  let lastTick = -Infinity;
  let lastPlan = null;
  Promise.resolve(ready).catch(() => {}).then(() => { started = true; });

  const scene = () => (viewer.isDestroyed?.() ? null : viewer.scene);
  const drop = (cell) => {
    cell.control?.abort();
    if (cell.primitive) scene()?.primitives.remove(cell.primitive);
    cell.primitive = null;
    dropped(cell);
    cells.delete(cell.key);
  };
  const dropAll = () => {
    for (const cell of [...cells.values()]) drop(cell);
    lastPlan = null;
  };

  /** The ground under each of them; one it cannot be had for is left out. */
  async function footings(things) {
    const sample = async (list, level) => {
      const points = list.flatMap((t) => {
        const east = M * Math.cos((t.lat * Math.PI) / 180);
        return [[0, 0], ...feetOf(t)].map(([e, n]) => Cartographic.fromDegrees(t.lon + e / east, t.lat + n / M));
      });
      await sampleTerrain(viewer.terrainProvider, level, points);
      let i = 0;
      for (const t of list) {
        const heights = points.slice(i, i += 1 + feetOf(t).length).map((p) => p.height);
        [t.ground] = heights;
        // A foot the ground is not known under stands as high as the middle.
        t.lift = heights.slice(1).map((h) => (Number.isFinite(h) ? h - t.ground : 0));
      }
    };
    await sample(things, GROUND_LEVEL).catch(() => {});
    const missing = things.filter((t) => !Number.isFinite(t.ground));
    if (missing.length) await sample(missing, COARSE_LEVEL);
    const known = things.filter((t) => Number.isFinite(t.ground));
    if (!known.length) throw new Error('no ground under them');
    return known;
  }

  /**
   * A cell's things as one mesh in earth coordinates, standing in the world.
   * It stops for breath every SLICE_MS; `stopped` says it is no longer wanted.
   */
  async function raise(cell, things, stopped) {
    const [position, face, colour, index] = [[], [], [], []];
    const at = new Cartesian3();
    let began = performance.now();
    for (const thing of things) {
      if (performance.now() - began > SLICE_MS) {
        await new Promise((done) => { setTimeout(done, 16); });
        if (stopped()) return;
        began = performance.now();
      }
      const frame = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(thing.lon, thing.lat, thing.ground));
      const mesh = meshOf(thing);
      const first = position.length / 3;
      for (let k = 0; k < mesh.position.length; k += 3) {
        Matrix4.multiplyByPoint(frame, Cartesian3.fromArray(mesh.position, k, at), at);
        position.push(at.x, at.y, at.z);
        Matrix4.multiplyByPointAsVector(frame, Cartesian3.fromArray(mesh.normal, k, at), at);
        face.push(at.x, at.y, at.z);
      }
      for (const value of mesh.colour) colour.push(value);
      for (const k of mesh.index) index.push(first + k);
    }
    const attribute = (values, componentsPerAttribute, componentDatatype = ComponentDatatype.FLOAT) =>
      new GeometryAttribute({ values, componentsPerAttribute, componentDatatype });
    const positions = new Float64Array(position);
    cell.corners = positions.length / 3;
    cell.primitive = scene().primitives.add(new Primitive({
      geometryInstances: new GeometryInstance({
        geometry: new Geometry({
          attributes: {
            position: attribute(positions, 3, ComponentDatatype.DOUBLE),
            face: attribute(new Float32Array(face), 3),
            colour: attribute(new Float32Array(colour), 3),
          },
          indices: new Uint32Array(index),
          primitiveType: PrimitiveType.TRIANGLES,
          boundingSphere: BoundingSphere.fromVertices(positions),
        }),
      }),
      appearance, asynchronous: false, allowPicking: false, compressVertices: false, releaseGeometryInstances: true,
    }));
  }

  function request(cell) {
    cell.status = 'loading';
    cell.control = new AbortController();
    const { signal } = cell.control;
    loader.load({ x: cell.x, y: cell.y, ...ask }, signal)
      .then(async (found) => {
        const mine = found.filter(keep).slice(0, budget.cap);
        const standing = mine.length ? await footings(mine) : [];
        const stopped = () => signal.aborted || gone || !scene();
        if (stopped()) return;
        if (standing.length) await raise(cell, standing, stopped);
        if (stopped()) return;
        cell.count = tally(standing);
        cell.status = 'built';
        // What goes with it is not worth losing it over, nor building it again.
        try { built(cell, standing); } catch { /* it stands without */ }
      })
      .catch(() => {
        if (signal.aborted || gone) return;
        // Not worth a notice in the cockpit; asked again in half a minute.
        cell.status = 'failed';
        cell.retryAt = performance.now() + RETRY_MS;
      });
  }

  return {
    /**
     * Every frame.
     *
     * @param {{lat: number, lon: number, agl?: number}} me
     * @param {{night?: number, light?: number}} o  0 to 1, and what is left of the photograph's own light
     */
    update(me, { night = 0, light: day = 1 } = {}) {
      if (!enabled || gone || !started || !scene()) return;
      light.x = day;
      light.y = night;
      const now = performance.now();
      if (now - lastTick < TICK_MS) return;
      lastTick = now;
      if ((me.agl ?? 0) > HIGH_AGL_M) {
        if (cells.size) dropAll();
        return;
      }
      const { lat, lon } = me;
      if (!lastPlan || Math.hypot((lat - lastPlan.lat) * M, (lon - lastPlan.lon) * M * Math.cos((lat * Math.PI) / 180)) > 200) {
        lastPlan = { lat, lon };
        const keep = new Set();
        // Kept a little beyond the reach, as the pylons are, so that a
        // circuit along a cell's edge does not build it again every lap.
        for (const c of plan(lat, lon, { near: budget.reach, far: budget.reach * 1.25, maxCells: budget.maxCells })) {
          keep.add(c.key);
          const cell = cells.get(c.key);
          if (cell) cell.distance = c.distance;
          else if (c.distance <= budget.reach) cells.set(c.key, { key: c.key, x: c.x, y: c.y, distance: c.distance, status: 'queued' });
        }
        for (const cell of [...cells.values()]) if (!keep.has(cell.key)) drop(cell);
      }
      if ([...cells.values()].some((c) => c.status === 'loading')) return;
      const next = [...cells.values()].filter((c) => c.status === 'queued' || (c.status === 'failed' && now > c.retryAt))
        .sort((a, b) => a.distance - b.distance)[0];
      if (next) request(next);
    },

    /** What is loaded and standing, for a test or the console. */
    state() {
      const all = [...cells.values()];
      const counts = {};
      for (const c of all) for (const [name, n] of Object.entries(c.count ?? {})) counts[name] = (counts[name] ?? 0) + n;
      return {
        enabled,
        cells: all.length,
        built: all.filter((c) => c.status === 'built').length,
        failed: all.filter((c) => c.status === 'failed').length,
        ...tally([]), ...counts,
        corners: all.reduce((total, c) => total + (c.corners ?? 0), 0),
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
    },
  };
}
