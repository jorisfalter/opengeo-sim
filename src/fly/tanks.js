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

/** What they are painted with; `light` is what is left of the day, and the night. */
export function paintedAppearance(light) {
  const appearance = new Appearance({
    translucent: false, closed: false, vertexShaderSource: VERTEX, fragmentShaderSource: FRAGMENT,
    renderState: { depthTest: { enabled: true }, depthMask: true, cull: { enabled: false } },
  });
  appearance.uniforms = { u_light: light };
  return appearance;
}

/** Puts a mesh of tanktiles.js, standing at a place, behind what `into` has already. */
export function stand(into, { lat, lon, ground }, mesh) {
  const at = new Cartesian3();
  const frame = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(lon, lat, ground));
  const first = into.position.length / 3;
  for (let k = 0; k < mesh.position.length; k += 3) {
    Matrix4.multiplyByPoint(frame, Cartesian3.fromArray(mesh.position, k, at), at);
    into.position.push(at.x, at.y, at.z);
    Matrix4.multiplyByPointAsVector(frame, Cartesian3.fromArray(mesh.normal, k, at), at);
    into.face.push(at.x, at.y, at.z);
  }
  for (const value of mesh.colour) into.colour.push(value);
  for (const k of mesh.index) into.index.push(first + k);
}

/** What `stand` has gathered, as one draw call. */
export function meshPrimitive({ position, face, colour, index }, appearance) {
  const attribute = (values, componentsPerAttribute, componentDatatype = ComponentDatatype.FLOAT) =>
    new GeometryAttribute({ values, componentsPerAttribute, componentDatatype });
  const positions = new Float64Array(position);
  return new Primitive({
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
  });
}

/**
 * @param {object} viewer
 * @param {object} options
 * @param {{load: Function}} options.loader  pylons.js' `pylonSource`, which the pylons share
 * @param {Promise<unknown>} [options.ready]  the towns go first
 */
export function createTanks(viewer, { loader, ready = Promise.resolve() }) {
  const phone = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const budget = phone ? { reach: 3000, maxCells: 10, cap: 150 } : { reach: 4500, maxCells: 20, cap: 400 };
  const cells = new Map(); // 'z/x/y' -> cell
  const light = new Cartesian2(1, 0);
  const appearance = paintedAppearance(light);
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
    cells.delete(cell.key);
  };
  const dropAll = () => {
    for (const cell of [...cells.values()]) drop(cell);
    lastPlan = null;
  };

  /** The ground under each of them; one it cannot be had for is left out. */
  async function footings(things) {
    const ask = async (list, level) => {
      const points = list.map((t) => Cartographic.fromDegrees(t.lon, t.lat));
      await sampleTerrain(viewer.terrainProvider, level, points);
      list.forEach((t, i) => { t.ground = points[i].height; });
    };
    await ask(things, GROUND_LEVEL).catch(() => {});
    const missing = things.filter((t) => !Number.isFinite(t.ground));
    if (missing.length) await ask(missing, COARSE_LEVEL);
    const known = things.filter((t) => Number.isFinite(t.ground));
    if (!known.length) throw new Error('no ground under the tanks');
    return known;
  }

  /**
   * A cell's things as one mesh in earth coordinates, standing in the world.
   * It stops for breath every SLICE_MS; `stopped` says it is no longer wanted.
   */
  async function raise(cell, things, stopped) {
    const gathered = { position: [], face: [], colour: [], index: [] };
    let began = performance.now();
    for (const thing of things) {
      if (performance.now() - began > SLICE_MS) {
        await new Promise((done) => { setTimeout(done, 16); });
        if (stopped()) return;
        began = performance.now();
      }
      stand(gathered, thing, tankMesh(thing));
    }
    cell.corners = gathered.position.length / 3;
    cell.primitive = scene().primitives.add(meshPrimitive(gathered, appearance));
  }

  function request(cell) {
    cell.status = 'loading';
    cell.control = new AbortController();
    const { signal } = cell.control;
    loader.load({ x: cell.x, y: cell.y, tanks: true }, signal)
      .then(async (found) => {
        // PDOK's 3D tiles have every water tower in the Netherlands already.
        const mine = found.filter((t) => !inNetherlands(t.lat, t.lon)).slice(0, budget.cap);
        const standing = mine.length ? await footings(mine) : [];
        const stopped = () => signal.aborted || gone || !scene();
        if (stopped()) return;
        if (standing.length) await raise(cell, standing, stopped);
        if (stopped()) return;
        cell.count = [KIND.tank, KIND.silo, KIND.tower].map((kind) => standing.filter((t) => t.kind === kind).length);
        cell.status = 'built';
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
      const sum = (i) => all.reduce((total, c) => total + (c.count?.[i] ?? 0), 0);
      return {
        enabled,
        cells: all.length,
        built: all.filter((c) => c.status === 'built').length,
        failed: all.filter((c) => c.status === 'failed').length,
        tanks: sum(KIND.tank), silos: sum(KIND.silo), towers: sum(KIND.tower),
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
