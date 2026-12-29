// Car parks round the aeroplane, with cars in them, anywhere on earth.
//
// Where the bays are comes from parktiles.js, the car and its paint from
// cars.js; this is the Cesium side. A zoom-13 cell is two things: the asphalt,
// draped on the terrain as the runways are (pavement.js), and the cars, one
// instanced draw call.
//
// Only where the ground is the 10 m satellite picture. A national photograph
// has the car park in it, painted bays, cars and all, and a second set of cars
// across those at another angle is worse than none.
//
// The bounds, because this has to run on a tablet: `reach` metres round the
// aeroplane, `maxCells` cells of `cap` cars, nothing above HIGH_AGL_M, and one
// cell at a time. The tile is the one the pylons read.
// `?parked=0` leaves them out. `__fly.parked.state()` says what stands.
import {
  BoundingSphere, Cartesian3, Cartographic, Color, ColorGeometryInstanceAttribute, GeometryInstance, GroundPrimitive,
  Matrix4, PerInstanceColorAppearance, PolygonGeometry, PolygonHierarchy, Transforms, sampleTerrain, sampleTerrainMostDetailed,
} from 'cesium';
import { plan } from './buildingtiles.js';
import { CarCell, PAINTS, shape } from './cars.js';
import { busyAt } from './cartiles.js';
import { dimmed } from './concrete.js';
import { parkedCars } from './parktiles.js';
import { SURFACE_SHADES } from './paving.js';

const TICK_MS = 250;
const RETRY_MS = 30000;
const HIGH_AGL_M = 1800; // as cars.js
// Asphalt as the aprons have it (paving.js), and the gravel of the streets (groundpaint.js).
const GROUND = { paved: Color.fromCssColorString(SURFACE_SHADES.asphalt), loose: new Color(0.57, 0.51, 0.42) };

const VS = `${PAINTS}
in vec3 corner; in vec3 facing; in float part;
in vec3 stand; in vec3 nose;
uniform float u_reach;
out vec3 v_normal; out vec3 v_paint; out float v_part; out float v_far;
void main() {
  float seed = nose.z;
  float eye = -(czm_modelView * vec4(stand, 1.0)).z;
  v_part = part == 1.0 ? 1.0 : 0.0; // no lamps on a parked car
  v_normal = vec3(0.0); v_paint = vec3(0.0); v_far = 1.0;
  if (eye < -10.0 || eye > u_reach) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  vec3 ahead = vec3(nose.xy, 0.0);
  vec3 right = vec3(nose.y, -nose.x, 0.0);
  float big = fract(seed * 31.0);
  vec3 size = vec3(0.9, 2.15, 1.45) * vec3(1.0, 0.9 + 0.18 * big, 0.95 + 0.3 * step(0.7, big));
  vec4 e = czm_modelView * vec4(stand + right * corner.x * size.x + ahead * corner.y * size.y + vec3(0.0, 0.0, corner.z * size.z), 1.0);
  // The drawn ground is a little above or below the sampled one: see cars.js.
  float d = length(e.xyz);
  e.xyz *= max(0.5, 1.0 - (0.6 + 0.012 * d) / max(d, 6.0));
  gl_Position = czm_projection * e;
  v_normal = right * facing.x + ahead * facing.y + vec3(0.0, 0.0, facing.z);
  v_paint = part == 1.0 ? vec3(0.07, 0.09, 0.11) : paintOf(fract(seed * 57.0));
}`;

/**
 * @param {object} viewer
 * @param {object} options
 * @param {{load: Function}} options.loader  pylons.js' `pylonSource`, which the pylons share
 * @param {Promise<unknown>} [options.ready]  the towns go first
 * @param {(lat: number, lon: number) => boolean} [options.photographed]
 */
export function createParkedCars(viewer, { loader, ready = Promise.resolve(), photographed = () => false }) {
  const phone = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const budget = phone ? { reach: 1500, maxCells: 3, cap: 3000 } : { reach: 2500, maxCells: 6, cap: 8000 };
  const cells = new Map();
  const shared = {
    mesh: shape(), vs: VS, place: [['stand', 3], ['nose', 3]],
    light: { night: 0, reach: budget.reach * 1.25, sun: new Cartesian3(0, 0, 1) },
  };
  let enabled = true;
  let started = false;
  let gone = false;
  let lastTick = -Infinity;
  let lastPlan = null;
  let shade = 1; // the light on the ground, in tenths
  let there = 1; // the share of the cars that is there at this hour
  Promise.resolve(ready).catch(() => {}).then(() => { started = true; });

  const drop = (cell) => {
    cell.control?.abort();
    if (!viewer.isDestroyed?.()) {
      for (const drawn of [cell.cars, cell.ground]) if (drawn) viewer.scene.primitives.remove(drawn);
    }
    cells.delete(cell.key);
  };

  const people = (cell) => { if (cell.cars) cell.cars.instances(Math.ceil(cell.count * there)); };

  /** The asphalt of a cell. Grass gets none: it is grass. */
  function pave(cell, parks) {
    cell.tints = [];
    const ring = (flat) => Cartesian3.fromDegreesArray(flat);
    const instances = parks.filter((p) => p.ground).map((p, i) => {
      cell.tints.push([i, GROUND[p.ground]]);
      return new GeometryInstance({
        id: i,
        geometry: new PolygonGeometry({
          polygonHierarchy: new PolygonHierarchy(ring(p.rings[0]), p.rings.slice(1).map((hole) => new PolygonHierarchy(ring(hole)))),
          vertexFormat: PerInstanceColorAppearance.VERTEX_FORMAT,
        }),
        attributes: { color: ColorGeometryInstanceAttribute.fromColor(dimmed(GROUND[p.ground], shade)) },
      });
    });
    cell.shade = shade;
    if (!instances.length) return;
    cell.ground = viewer.scene.primitives.add(new GroundPrimitive({
      geometryInstances: instances, appearance: new PerInstanceColorAppearance({ flat: true }), allowPicking: false,
    }));
  }

  async function lay(cell, parks) {
    const spots = [];
    for (const { runs } of parks) for (let i = 0; i < runs.length; i += 2) spots.push(Cartographic.fromDegrees(runs[i + 1], runs[i]));
    if (spots.length) {
      try {
        await sampleTerrainMostDetailed(viewer.terrainProvider, spots);
      } catch {
        await sampleTerrain(viewer.terrainProvider, 11, spots);
      }
    }
    if (gone || cells.get(cell.key) !== cell) return;
    pave(cell, parks);
    const known = spots.filter((p) => Number.isFinite(p.height));
    if (!known.length) return;
    const middle = known[known.length >> 1];
    const centre = Cartesian3.fromRadians(middle.longitude, middle.latitude, middle.height);
    const frame = Transforms.eastNorthUpToFixedFrame(centre);
    const inverse = Matrix4.inverseTransformation(frame, new Matrix4());
    const local = new Float64Array(spots.length * 3).fill(NaN);
    const at = new Cartesian3();
    let radius = 0;
    spots.forEach((p, i) => {
      if (!Number.isFinite(p.height)) return;
      Cartesian3.fromRadians(p.longitude, p.latitude, p.height, undefined, at);
      Matrix4.multiplyByPoint(inverse, at, at);
      local.set([at.x, at.y, at.z], i * 3);
      radius = Math.max(radius, Cartesian3.magnitude(at));
    });
    const { data, count } = parkedCars(parks, local, budget.cap);
    if (!count) return;
    cell.count = count;
    cell.cars = viewer.scene.primitives.add(new CarCell(data, count, frame, new BoundingSphere(centre, radius + 20), shared));
    people(cell);
  }

  function request(cell) {
    cell.status = 'loading';
    cell.control = new AbortController();
    const { signal } = cell.control;
    loader.load({ x: cell.x, y: cell.y, parks: true }, signal)
      .then(async (parks) => {
        const mine = parks.filter((p) => !photographed(p.lat, p.lon));
        cell.parks = mine.length;
        await lay(cell, mine);
        cell.status = 'built';
      })
      .catch(() => {
        if (signal.aborted || gone) return;
        // Not worth a notice in the cockpit; asked again in half a minute.
        cell.status = 'failed';
        cell.retryAt = performance.now() + RETRY_MS;
      });
  }

  /** The asphalt follows the photograph round it into the dark. */
  function tint() {
    for (const cell of cells.values()) {
      if (!cell.ground || cell.shade === shade || !cell.ground.ready) continue;
      for (const [id, colour] of cell.tints) {
        const attributes = cell.ground.getGeometryInstanceAttributes(id);
        if (attributes) attributes.color = ColorGeometryInstanceAttribute.toValue(dimmed(colour, shade));
      }
      cell.shade = shade;
    }
  }

  return {
    /**
     * @param {object} o
     * @param {number} o.night  0 by day, 1 after dark
     * @param {number} o.light  sky.js' `gloom`, what the photograph is turned down to
     * @param {number} o.hour   the local hour
     */
    update(lat, lon, { night = 0, light = 1, agl = 0, hour = 12 } = {}) {
      if (gone || !started) return;
      shared.light.night = Math.min(1, night * 1.3);
      const now = performance.now();
      if (now - lastTick < TICK_MS) return;
      lastTick = now;
      const on = enabled && agl < HIGH_AGL_M;
      for (const cell of cells.values()) for (const drawn of [cell.cars, cell.ground]) if (drawn) drawn.show = on;
      if (!on) return;
      shade = Math.round(light * 20) / 20;
      tint();
      // At night the shops are shut and the long-stay is not.
      const share = Math.round(Math.min(1, 0.45 + 0.75 * busyAt(hour)) * 20) / 20;
      if (share !== there) { there = share; for (const cell of cells.values()) people(cell); }
      if (!lastPlan || Math.hypot((lat - lastPlan.lat) * 111320, (lon - lastPlan.lon) * 111320 * Math.cos((lat * Math.PI) / 180)) > 250) {
        lastPlan = { lat, lon };
        const keep = new Set();
        for (const c of plan(lat, lon, { near: budget.reach, far: budget.reach * 1.25, maxCells: budget.maxCells })) {
          keep.add(c.key);
          const cell = cells.get(c.key);
          if (cell) cell.distance = c.distance;
          else if (c.distance <= budget.reach) cells.set(c.key, { key: c.key, x: c.x, y: c.y, status: 'queued', distance: c.distance });
        }
        for (const cell of [...cells.values()]) if (!keep.has(cell.key)) drop(cell);
      }
      if ([...cells.values()].some((c) => c.status === 'loading')) return;
      const next = [...cells.values()].filter((c) => c.status === 'queued' || (c.status === 'failed' && now > c.retryAt))
        .sort((a, b) => a.distance - b.distance)[0];
      if (next) request(next);
    },
    state() {
      const all = [...cells.values()];
      return {
        cells: all.length, built: all.filter((c) => c.status === 'built').length, failed: all.filter((c) => c.status === 'failed').length,
        parks: all.reduce((sum, c) => sum + (c.parks ?? 0), 0), cars: all.reduce((sum, c) => sum + (c.count ?? 0), 0),
        paved: all.filter((c) => c.ground?.ready).length, there, shade,
      };
    },
    toggle(on = !enabled) {
      enabled = on;
      for (const cell of cells.values()) for (const drawn of [cell.cars, cell.ground]) if (drawn) drawn.show = on;
      return enabled;
    },
    destroy() {
      gone = true;
      for (const cell of [...cells.values()]) drop(cell);
    },
  };
}
