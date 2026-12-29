// High-voltage pylons with their wires, wind turbines and radio masts, round
// the aeroplane, anywhere on earth.
//
// Where they stand comes from pylontiles.js, their shape from pylonmesh.js;
// this is the Cesium side. A zoom-13 cell is a handful of `Primitive`s of up
// to CHUNK corners, one draw call each, with every beam a ribbon the shader turns to
// the eye. A beam narrower than a pixel would flicker, so it is kept a pixel
// wide and drawn paler instead, as the Eiffel Tower's are (monuments.js).
//
// The bounds, because this has to run on a tablet:
// - reach: 4.5 km, 3 km on a touch screen, or what the visibility leaves of
//   it; nothing above HIGH_AGL_M, where a pylon is a few pixels;
// - memory: `cap` pylons in a cell, at most `maxCells` cells;
// - frame: the tiles are read in a worker, and what stands in them is built
//   SLICE_MS a frame, one cell at a time, nearest first;
// - network: one tile a cell, 20 to 70 kB in the country and up to 400 in a
//   large city, two in flight, nearest first.
//
// `?pylons=0` leaves them out. `__fly.pylons.state()` says what stands.
import {
  Appearance, BlendingState, BoundingSphere, Cartesian2, Cartesian3, Cartesian4, Cartographic, ComponentDatatype, Geometry,
  GeometryAttribute, GeometryInstance, Matrix4, Primitive, PrimitiveType, Transforms, sampleTerrain,
} from 'cesium';
import { plan } from './buildingtiles.js';
import { hooks, mast, pairsOf, pylon, sagOf, shapeOf, turbine, KIND } from './pylonmesh.js';
import { createPylonLoader } from './pylontiles.js';
import { startLoader } from './tileworker.js';

const TICK_MS = 100;
const IN_FLIGHT = 2;
const RETRY_MS = 30000;
const OUTAGE_MS = 120000;
const HIGH_AGL_M = 3000;
const GROUND_LEVEL = 13; // of the terrain: a post every 40 m or so
const COARSE_LEVEL = 11; // where the terrain has no 13
const WIRE_M = 2200; // further off a wire is nothing
const WIRE_STEPS = 6;
const SLICE_MS = 3;
const CHUNK = 5000; // corners in one primitive, which is made in one go
const M = 111320;
const DEG = Math.PI / 180;

const VERTEX = `
in vec3 position3DHigh;
in vec3 position3DLow;
in vec3 along;    // the way the ribbon runs; for a blade: out, angle, speed
in vec2 shape;    // half the width with its side as sign, kind
in float batchId;
uniform vec4 u_wind;   // the way the rotors face, and the seconds they have turned
out float v_across;
out float v_thin;
out float v_kind;
out float v_far;
out vec3 v_rel;
out vec3 v_side;
void main() {
  vec4 p = czm_computePosition();
  vec3 line = along;
  float kind = shape.y;
  if (kind > 3.5) {
    // Turned here rather than on the processor: it is every blade, every frame.
    vec3 up = normalize(position3DHigh + position3DLow);
    vec3 shaft = normalize(u_wind.xyz - up * dot(u_wind.xyz, up));
    if (kind < 4.5) {
      float turn = along.y + along.z * u_wind.w;
      line = up * cos(turn) + cross(shaft, up) * sin(turn);
      p.xyz += line * along.x + shaft * 3.0;
    } else {
      line = shaft;
      p.xyz += shaft * along.x;
    }
  }
  float far = length(p.xyz);
  vec3 eye = (czm_modelViewRelativeToEye * p).xyz;
  float pixel = max(0.0, czm_metersPerPixel(vec4(eye, 1.0)));
  float own = abs(shape.x);
  float lamp = kind > 1.5 && kind < 2.5 ? 1.0 : 0.0;
  float grown = max(own, pixel * mix(0.6, 1.3, lamp));
  vec3 side = cross(line, p.xyz);
  side *= 1.0 / max(length(side), 1e-3);
  p.xyz += side * sign(shape.x) * grown;
  v_across = sign(shape.x);
  v_thin = own / grown;
  v_kind = kind;
  v_far = far;
  v_rel = p.xyz;
  v_side = side;
  gl_Position = czm_modelViewProjectionRelativeToEye * p;
}`;

const FRAGMENT = `
in float v_across;
in float v_thin;
in float v_kind;
in float v_far;
in vec3 v_rel;
in vec3 v_side;
uniform vec4 u_sky;    // the sky's own tone low down, and the reach
uniform vec2 u_light;  // daylight left, night
void main() {
  bool wire = v_kind > 0.5 && v_kind < 1.5;
  bool lamp = v_kind > 1.5 && v_kind < 2.5;
  vec3 up = normalize(czm_encodedCameraPositionMCHigh + czm_encodedCameraPositionMCLow);
  vec3 look = normalize(v_rel);
  float seen = 1.0 - smoothstep(0.8, 1.0, v_far / u_sky.w);
  float a;
  vec3 colour;
  if (lamp) {
    a = u_light.y;
    colour = vec3(1.0, 0.10, 0.06);
  } else if (wire) {
    a = clamp(pow(v_thin, 0.75) * 1.5, 0.0, 0.8);
    seen *= 1.0 - smoothstep(0.55, 1.0, v_far / ${WIRE_M.toFixed(1)});
    colour = vec3(0.24, 0.25, 0.26) * u_light.x;
  } else if (v_kind < 0.5) {
    a = clamp(pow(v_thin, 0.45), 0.35, 1.0);
    colour = vec3(0.40, 0.42, 0.43) * u_light.x;
  } else {
    // Round and white: lit on the side of the sun.
    vec3 sun = czm_inverseViewRotation * czm_lightDirectionEC;
    vec3 n = normalize(v_side * v_across - look * sqrt(max(0.0, 1.0 - v_across * v_across)));
    a = clamp(pow(v_thin, 0.6), 0.3, 1.0);
    colour = vec3(0.90, 0.91, 0.92) * (0.66 + 0.34 * max(dot(n, sun), 0.0)) * u_light.x;
  }
  a *= seen;
  if (a < 0.05) discard;
  // Drawn as something solid, because the air (air.js) is laid over the
  // picture by depth and what has none is sky to it. Over the ground a thin
  // beam lets the ground through; over the sky, which air.js has yet to
  // draw, there is only black behind it, so there it takes the sky's tone.
  float sky = smoothstep(-0.012, 0.004, dot(look, up));
  out_FragColor = vec4(mix(colour, mix(u_sky.rgb, colour, a), sky), mix(a, 1.0, sky));
}`;

/** The tiles, read in a worker that is started at the first one asked for. */
export function pylonSource() {
  let source = null;
  return {
    load(request, signal) {
      source ??= startLoader(
        () => new Worker(new URL('./pylonworker.js', import.meta.url), { type: 'module' }),
        createPylonLoader,
      );
      return source.load(request, signal);
    },
    stop: () => source?.stop(),
  };
}

/**
 * @param {object} viewer
 * @param {{ready?: Promise<unknown>, loader?: object}} [options]  `loader` is a
 *   `pylonSource` shared with parkedcars.js, or the test's
 */
export function createPylons(viewer, { ready = Promise.resolve(), loader = null } = {}) {
  const phone = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const budget = phone
    ? { reach: 3000, maxCells: 10, cap: 120, plain: true }
    : { reach: 4500, maxCells: 20, cap: 260, plain: false };
  const cells = new Map(); // 'z/x/y' -> cell
  const uniforms = {
    u_wind: new Cartesian4(1, 0, 0, 0), u_sky: new Cartesian4(0.6, 0.7, 0.8, budget.reach), u_light: new Cartesian2(1, 0),
  };
  const appearance = new Appearance({
    translucent: false, closed: false, vertexShaderSource: VERTEX, fragmentShaderSource: FRAGMENT,
    renderState: {
      depthTest: { enabled: true }, depthMask: true, cull: { enabled: false }, blending: BlendingState.ALPHA_BLEND,
    },
  });
  appearance.uniforms = uniforms;
  let source = null;
  let enabled = true;
  let started = false;
  let gone = false;
  let lastTick = -Infinity;
  let lastPlan = null;
  let outageUntil = 0;
  let clock = null;
  let longest = 0;
  let building = null; // the cell being built, and what is left of the work
  Promise.resolve(ready).catch(() => {}).then(() => { started = true; });

  const scene = () => (viewer.isDestroyed?.() ? null : viewer.scene);
  const drop = (cell) => {
    cell.control?.abort();
    for (const primitive of cell.primitives ?? []) scene()?.primitives.remove(primitive);
    cell.primitives = null;
    if (building?.cell === cell) building = null;
    cells.delete(cell.key);
  };
  const dropAll = () => {
    for (const cell of [...cells.values()]) drop(cell);
    lastPlan = null;
  };

  /** Everything in a cell, with the height of the ground under it. */
  async function footings(found) {
    const things = [...found.towers, ...found.turbines, ...found.masts, ...found.across.map(([, b]) => b)];
    const ask = async (list, level) => {
      const points = list.map((t) => Cartographic.fromDegrees(t.lon, t.lat));
      await sampleTerrain(viewer.terrainProvider, level, points);
      list.forEach((t, i) => { t.ground = points[i].height; });
    };
    await ask(things, GROUND_LEVEL).catch(() => {});
    const missing = things.filter((t) => !Number.isFinite(t.ground));
    if (missing.length) await ask(missing, COARSE_LEVEL);
    if (things.every((t) => !Number.isFinite(t.ground))) throw new Error('no ground under the pylons');
  }

  /**
   * A cell's things as meshes in earth coordinates, handed to `made` a chunk
   * at a time. It stops for breath after every pylon and every span.
   */
  function* raise(found, made) {
    let [position, along, shape, index] = [[], [], [], []];
    const flush = () => {
      if (index.length) made({ position, along, shape, index });
      [position, along, shape, index] = [[], [], [], []];
    };
    const breath = () => { if (shape.length / 2 >= CHUNK) flush(); };
    const [p, d, up] = [new Cartesian3(), new Cartesian3(), new Cartesian3()];
    const corner = (at, way, w, kind) => {
      position.push(at.x, at.y, at.z); along.push(way.x, way.y, way.z); shape.push(w, kind);
    };
    const strip = (first) => index.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
    const stand = (thing, ribbons, hubM = 0) => {
      const frame = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(thing.lon, thing.lat, thing.ground));
      const hub = Matrix4.multiplyByPoint(frame, new Cartesian3(0, 0, hubM), new Cartesian3());
      for (const { a, b, w, w2, kind } of ribbons) {
        const first = shape.length / 2;
        const turns = kind >= KIND.blade;
        const way = Matrix4.multiplyByPointAsVector(frame, Cartesian3.fromElements(b[0] - a[0], b[1] - a[1], b[2] - a[2], d), d);
        if (!turns) Cartesian3.normalize(way, way);
        for (const [end, half] of [[a, w], [b, w2]]) {
          const at = turns ? hub : Matrix4.multiplyByPoint(frame, Cartesian3.fromArray(end, 0, p), p);
          const run = turns ? Cartesian3.fromArray(end, 0, up) : way;
          corner(at, run, -half, kind);
          corner(at, run, half, kind);
        }
        strip(first);
      }
    };

    const known = (t) => Number.isFinite(t.ground);
    const middle = found.centre;
    const near = (t) => Math.hypot((t.lat - middle.lat) * M, (t.lon - middle.lon) * M * Math.cos(middle.lat * DEG));
    // Over the cap the ones nearest the aeroplane now; hardly a cell has so many.
    const towers = found.towers.filter(known).sort((s, t) => near(s) - near(t)).slice(0, budget.cap);
    const kept = new Set(towers);
    for (const t of towers) { stand(t, pylon(t.height, shapeOf(t.cables), t.dir, budget.plain)); breath(); yield; }
    const masts = found.masts.filter(known).slice(0, budget.cap);
    for (const t of masts) { stand(t, mast(t.height)); breath(); yield; }
    const turbines = found.turbines.filter(known).slice(0, budget.cap);
    for (const t of turbines) {
      stand(t, turbine(t.hub, t.rotor, Math.abs(Math.sin(t.lat * 9999 + t.lon * 7777))), t.hub);
      breath();
      yield;
    }

    /** The wires from one pylon to the next. */
    const string = (a, b) => {
      const scale = M * Math.cos(a.lat * DEG);
      const [e, n] = [(b.lon - a.lon) * scale, (b.lat - a.lat) * M];
      const span = Math.hypot(e, n);
      if (span < 5) return false;
      const ends = [a, b].map((t) => {
        // A pylon's left is the line's left or its right, by how it was read.
        const flip = t.dir[0] * e + t.dir[1] * n < 0 ? -1 : 1;
        const frame = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(t.lon, t.lat, t.ground));
        const list = hooks(t.height, shapeOf(t.cables));
        const across = ([x, z]) => Matrix4.multiplyByPoint(frame, new Cartesian3(x * t.dir[1], -x * t.dir[0], z), new Cartesian3());
        // Turned round the hooks swap sides, all but the earth wire.
        const sides = flip < 0 ? [...list.slice(0, -1).map(([x, z]) => [-x, z]), list[list.length - 1]] : list;
        return { at: sides.map(across), low: Math.min(...list.map(([, z]) => z)) };
      });
      const sag = sagOf(span, Math.min(ends[0].low, ends[1].low));
      Cartesian3.normalize(ends[0].at[0], up);
      const upward = Cartesian3.clone(up, new Cartesian3());
      for (const [i, j] of pairsOf(ends[0].at.length, ends[1].at.length)) {
        const [from, to] = [ends[0].at[i], ends[1].at[j]];
        let first = shape.length / 2;
        for (let k = 0; k <= WIRE_STEPS; k += 1) {
          const t = k / WIRE_STEPS;
          Cartesian3.lerp(from, to, t, p);
          Cartesian3.add(p, Cartesian3.multiplyByScalar(upward, -4 * sag * t * (1 - t), up), p);
          Cartesian3.subtract(to, from, d);
          Cartesian3.add(d, Cartesian3.multiplyByScalar(upward, -4 * sag * (1 - 2 * t), up), d);
          Cartesian3.normalize(d, d);
          corner(p, d, -0.022, KIND.wire);
          corner(p, d, 0.022, KIND.wire);
          if (k) { strip(first); first += 2; }
        }
      }
      return true;
    };
    let wires = 0;
    for (const [i, j] of found.spans) {
      const [a, b] = [found.towers[i], found.towers[j]];
      if (!kept.has(a) || !kept.has(b)) continue;
      if (string(a, b)) wires += 1;
      breath();
      yield;
    }
    for (const [a, b] of found.across) {
      if (!kept.has(a) || !known(b)) continue;
      if (string(a, b)) wires += 1;
      breath();
      yield;
    }
    flush();
    return { pylons: towers.length, spans: wires, turbines: turbines.length, masts: masts.length };
  }

  /** One chunk, standing in the world. */
  function show(cell, mesh) {
    const attribute = (values, componentsPerAttribute, componentDatatype = ComponentDatatype.FLOAT) =>
      new GeometryAttribute({ values, componentDatatype, componentsPerAttribute });
    const around = BoundingSphere.fromVertices(mesh.position);
    around.radius += 130; // a blade, which the shader puts there
    const primitive = new Primitive({
      geometryInstances: new GeometryInstance({
        geometry: new Geometry({
          attributes: {
            position: attribute(new Float64Array(mesh.position), 3, ComponentDatatype.DOUBLE),
            along: attribute(new Float32Array(mesh.along), 3),
            shape: attribute(new Float32Array(mesh.shape), 2),
          },
          indices: new Uint32Array(mesh.index),
          primitiveType: PrimitiveType.TRIANGLES,
          boundingSphere: around,
        }),
      }),
      appearance, asynchronous: false, allowPicking: false, compressVertices: false, releaseGeometryInstances: true,
    });
    cell.corners += mesh.shape.length / 2;
    cell.primitives.push(primitive);
    scene().primitives.add(primitive);
  }

  /** A few milliseconds of building, every frame until there is none left. */
  function work(here) {
    if (!building) {
      let next = null;
      for (const cell of cells.values()) if (cell.status === 'read' && (!next || cell.distance < next.distance)) next = cell;
      if (!next) return;
      next.status = 'building';
      next.primitives = [];
      next.corners = 0;
      building = { cell: next, steps: raise({ ...next.found, centre: here }, (mesh) => show(next, mesh)) };
      next.found = null;
    }
    const began = performance.now();
    let step;
    do step = building.steps.next(); while (!step.done && performance.now() - began < SLICE_MS);
    longest = Math.max(longest, performance.now() - began);
    if (step.done) {
      building.cell.count = step.value;
      building.cell.status = 'built';
      building = null;
    }
  }

  function request(cell) {
    cell.status = 'loading';
    cell.control = new AbortController();
    const { signal } = cell.control;
    source ??= loader ?? pylonSource();
    source.load({ x: cell.x, y: cell.y }, signal)
      .then(async (found) => {
        if (signal.aborted || gone) return;
        cell.found = found;
        if (found.towers.length + found.turbines.length + found.masts.length) await footings(found);
        if (signal.aborted || gone) return;
        cell.status = 'read';
      })
      .catch((error) => {
        if (signal.aborted || gone) return;
        cell.status = 'failed';
        cell.found = null;
        cell.retryAt = performance.now() + RETRY_MS;
        // Said in the console only: without them the country is as it was
        // before there were any, which is not worth a notice in the cockpit.
        if (error?.fatal) {
          outageUntil = performance.now() + OUTAGE_MS;
          console.warn(`pylons: ${error.message}`);
        }
      });
  }

  const scratch = new Cartesian3();

  return {
    /**
     * Every frame.
     *
     * @param {{lat: number, lon: number, agl?: number}} me
     * @param {object} [o]
     * @param {number} [o.night]   0 to 1
     * @param {{windDeg?: number, windKt?: number}|null} [o.wind]
     * @param {{x: number, y: number, z: number}|null} [o.sky]  air.js' `light.sky`, linear
     * @param {number} [o.visibility]  metres
     * @param {number} [o.seconds]  the flight's clock, so a paused rotor hangs still
     */
    update(me, { night = 0, wind = null, sky = null, visibility = 60000, seconds = 0 } = {}) {
      if (!enabled || gone || !started || !scene()) return;
      const { lat, lon } = me;

      const light = 1 - 0.9 * night;
      Cartesian2.fromElements(light, night > 0.3 ? 1 : 0, uniforms.u_light);
      // The haze low down is paler than the sky overhead.
      const grey = sky ? 0.3 * sky.x + 0.5 * sky.y + 0.2 * sky.z : 0;
      const tone = (v) => Math.min(0.9, (1.6 * (v * 0.45 + grey * 0.55)) ** (1 / 2.2));
      Cartesian4.fromElements(
        sky ? tone(sky.x) : 0.62 * light, sky ? tone(sky.y) : 0.71 * light, sky ? tone(sky.z) : 0.80 * light,
        Math.min(budget.reach, Math.max(1500, visibility)), uniforms.u_sky,
      );
      // They face the wind, turn from about six knots, and no faster above
      // twenty-two: that is what the pitch of the blades is for.
      const kt = wind?.windKt ?? 8;
      const pace = kt < 5 ? 0 : Math.min(1, 0.35 + (kt - 5) / 26);
      const from = (wind?.windDeg ?? 250) * DEG;
      const passed = clock === null ? 0 : Math.min(0.5, Math.max(0, seconds - clock));
      clock = seconds;
      const [slat, clat, slon, clon] = [Math.sin(lat * DEG), Math.cos(lat * DEG), Math.sin(lon * DEG), Math.cos(lon * DEG)];
      const [e, n] = [Math.sin(from), Math.cos(from)];
      Cartesian3.fromElements(-slon * e - slat * clon * n, clon * e - slat * slon * n, clat * n, scratch);
      Cartesian4.fromElements(scratch.x, scratch.y, scratch.z, (uniforms.u_wind.w + passed * pace) % 100000, uniforms.u_wind);

      work({ lat, lon });
      const now = performance.now();
      if (now - lastTick < TICK_MS) return;
      lastTick = now;
      if ((me.agl ?? 0) > HIGH_AGL_M) {
        if (cells.size) dropAll();
        return;
      }
      if (!lastPlan || Math.hypot((lat - lastPlan.lat) * M, (lon - lastPlan.lon) * M * clat) > 200) {
        lastPlan = { lat, lon };
        const keep = new Set();
        // Kept a little beyond the reach, or a circuit along a cell's edge
        // fetches and builds it again every lap.
        for (const c of plan(lat, lon, { near: budget.reach, far: budget.reach * 1.25, maxCells: budget.maxCells })) {
          keep.add(c.key);
          const cell = cells.get(c.key);
          if (cell) cell.distance = c.distance;
          else if (c.distance <= budget.reach) cells.set(c.key, { key: c.key, x: c.x, y: c.y, distance: c.distance, status: 'queued' });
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
    },

    /** What is loaded and standing, for a test or the console. */
    state() {
      const all = [...cells.values()];
      const sum = (key) => all.reduce((total, c) => total + (c.count?.[key] ?? 0), 0);
      return {
        enabled,
        dead: performance.now() < outageUntil,
        cells: all.length,
        built: all.filter((c) => c.status === 'built').length,
        failed: all.filter((c) => c.status === 'failed').length,
        pylons: sum('pylons'), spans: sum('spans'), turbines: sum('turbines'), masts: sum('masts'),
        corners: all.reduce((total, c) => total + (c.corners ?? 0), 0),
        sliceMs: Math.round(longest * 10) / 10,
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
