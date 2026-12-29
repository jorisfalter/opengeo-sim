// Cars on the roads, driving.
//
// Asked for by Joris on 2026-12-26, on final over the motorway at Charleroi:
// every road in the photograph is a still. Thousands of cars moved one by one
// would cost more than the rest of the frame, so nothing here moves them: a
// road is a set of places (cartiles.js), one instance each, and the vertex
// shader works out from the clock which car is passing over a place and
// where. Between frames the only thing that changes is one number.
//
// The bounds: one tile a cell, the same one the street lamps read, so the
// browser usually has it; at most `maxCells` cells of `cap` places, one draw
// call each; nothing above HIGH_AGL_M, where a car is a fraction of a pixel.
// `?cars=0` leaves them out.
//
// The railways of the same tile carry trains (trains.js), laid on the same
// terrain in the same cells; `?trains=0` leaves those out.
//
// Where a road or a railway is a bridge, its deck stands here too
// (bridges.js), and the cars and trains on it are put on the deck instead of
// on the water under it; `?bridges=0` leaves the decks out.
import {
  BoundingSphere, Buffer, BufferUsage, Cartesian3, Cartographic, ComponentDatatype, DrawCommand, IndexDatatype,
  Matrix4, Pass, PrimitiveType, RenderState, ShaderProgram, Transforms, VertexArray, sampleTerrain, sampleTerrainMostDetailed,
} from 'cesium';
import { DeckCell } from './bridges.js';
import { RAIL, ROAD, deckMesh, layDecks, liftOnto } from './bridgetiles.js';
import { plan } from './buildingtiles.js';
import { CAR_ZOOM, busyAt, carPlaces, createCarLoader, drivesLeft } from './cartiles.js';
import { startLoader } from './tileworker.js';
import { TRAIN_PLACE, TRAIN_VS, trainShape } from './trains.js';
import { trainPlaces, trainsAt } from './traintiles.js';

const TICK_MS = 250;
const RETRY_MS = 30000;
const HIGH_AGL_M = 1800;
// The clock goes round before a float has trouble with it.
const ROUND_S = 3600;

/** A body and a cabin on it: position in half-lengths, and which part it is. */
export function shape() {
  const v = [];
  const index = [];
  const face = (corners, normal, part) => {
    const at = v.length / 7;
    for (const c of corners) v.push(...c, ...normal, part);
    index.push(at, at + 1, at + 2, at, at + 2, at + 3);
  };
  // x to the right, y forward, z up; front and back faces are parts 2 and 3,
  // because at night they are the lamps.
  const box = (w, y0, y1, z0, z1, in_, part) => {
    const [a, b, c, d] = [[-w, y0, z0], [w, y0, z0], [w, y1, z0], [-w, y1, z0]];
    const t = w * (1 - in_ * 0.5);
    const [e, f, g, h] = [[-t, y0 + in_ * 0.3, z1], [t, y0 + in_ * 0.3, z1], [t, y1 - in_ * 0.6, z1], [-t, y1 - in_ * 0.6, z1]];
    face([a, b, f, e], [0, -1, 0.2], part ? part : 3);
    face([c, d, h, g], [0, 1, 0.2], part ? part : 2);
    face([b, c, g, f], [1, 0, 0.1], part);
    face([d, a, e, h], [-1, 0, 0.1], part);
    face([e, f, g, h], [0, 0, 1], part === 1 ? 0 : part);
  };
  box(1, -1, 1, 0.12, 0.62, 0, 0);
  box(0.9, -0.7, 0.45, 0.62, 1, 0.45, 1);
  return { vertices: new Float32Array(v), indices: new Uint16Array(index) };
}

/** The colours cars are sold in, by a number from 0 to 1. */
export const PAINTS = `
vec3 paintOf(float k) {
  return k < 0.24 ? vec3(0.78) : k < 0.44 ? vec3(0.10) : k < 0.64 ? vec3(0.42, 0.43, 0.45) : k < 0.76 ? vec3(0.62, 0.64, 0.66)
    : k < 0.86 ? vec3(0.10, 0.17, 0.34) : k < 0.94 ? vec3(0.45, 0.06, 0.05) : vec3(0.18, 0.26, 0.20);
}`;

const VS = `${PAINTS}
in vec3 corner; in vec3 facing; in float part;
in vec3 from; in vec3 to; in vec4 run; in float seed;
uniform float u_time; uniform float u_busy; uniform float u_side;
out vec3 v_normal; out vec3 v_paint; out float v_part; out float v_far;
float roll(float n, float k) { return fract(sin(n * 12.9898 + (seed + k) * 78.233) * 43758.5453); }
void main() {
  float gap = run.z; float went = u_time * run.w;
  float n = floor((run.x - went) / gap) + run.y;
  float s = (n + roll(n, 0.0) * 0.8) * gap + went - run.x;
  vec3 way = to - from; float len = length(way);
  v_part = part; v_normal = vec3(0.0); v_paint = vec3(0.0); v_far = 0.0;
  if (s < 0.0 || s >= len || roll(n, 1.0) > u_busy) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  vec3 ahead = way / len;
  vec3 right = normalize(cross(ahead, vec3(0.0, 0.0, 1.0)));
  vec3 up = cross(right, ahead);
  bool oneway = seed > 99.0;
  float lorry = step(roll(n, 2.0), run.w > 22.0 ? 0.13 : 0.04);
  vec3 size = mix(vec3(0.9, 2.2, 1.45), vec3(1.25, 6.5, 3.6), lorry);
  float lane = oneway ? (lorry > 0.5 || roll(n, 3.0) < 0.6 ? 2.2 : -1.5) : 1.9;
  vec3 middle = from + ahead * s + right * lane * u_side;
  // A lorry is a box: its cabin top goes up into the body.
  vec3 c = corner;
  if (lorry > 0.5 && part == 1.0) c = vec3(corner.x, corner.y * 1.35, corner.z);
  float eye = -(czm_modelView * vec4(middle, 1.0)).z;
  // Never quite under a pixel, or a motorway three kilometres off is empty.
  float grow = clamp(eye / 1300.0, 1.0, 2.2);
  vec3 p = middle + (right * c.x * size.x + ahead * c.y * size.y + up * c.z * size.z) * grow;
  vec4 e = czm_modelView * vec4(p, 1.0);
  // The drawn ground is a little above or below the sampled one. Nearer to
  // the eye along the same ray is the same place on the screen.
  float d = length(e.xyz);
  e.xyz *= max(0.5, 1.0 - (2.0 + 0.012 * d) / max(d, 6.0));
  gl_Position = czm_projection * e;
  v_normal = right * facing.x + ahead * facing.y + up * facing.z;
  float k = roll(n, 4.0);
  vec3 paint = paintOf(k);
  v_paint = lorry > 0.5 ? mix(vec3(0.75), paint, 0.35) : paint;
  if (part == 1.0 && lorry < 0.5) v_paint = vec3(0.07, 0.09, 0.11);
  v_far = grow;
}`;

const FS = `
in vec3 v_normal; in vec3 v_paint; in float v_part; in float v_far;
uniform vec3 u_sun; uniform float u_night;
void main() {
  float lit = 0.68 + 0.5 * max(0.0, dot(normalize(v_normal), u_sun));
  vec3 colour = v_paint * lit * mix(1.0, 0.05, u_night);
  if (v_part > 1.5 && u_night > 0.0) {
    vec3 lamp = v_part < 2.5 ? vec3(1.0, 0.95, 0.82) : vec3(0.9, 0.05, 0.03);
    colour = mix(colour, lamp, u_night);
  }
  out_FragColor = vec4(colour, 1.0);
}`;

// What an instance carries, in order: the name in the shader and how many numbers.
const PLACE = [['from', 3], ['to', 3], ['run', 4], ['seed', 1]];

/**
 * One cell: its places, drawn in one call. `shared.vs` and `shared.place` are
 * for cars that do not drive (parkedcars.js); they need no other shader for
 * the paint.
 */
export class CarCell {
  constructor(data, count, frame, sphere, shared) {
    Object.assign(this, { data, count, frame, sphere, shared, show: true, command: null, buffers: [] });
  }

  build(context) {
    const { mesh, vs = VS, place = PLACE } = this.shared;
    const stride = place.reduce((sum, [, size]) => sum + size, 0);
    const attributeLocations = { corner: 0, facing: 1, part: 2 };
    let offset = 0;
    const perPlace = place.map(([name, size], i) => {
      attributeLocations[name] = 3 + i;
      offset += size;
      return [3 + i, size, offset - size];
    });
    const vertices = Buffer.createVertexBuffer({ context, typedArray: mesh.vertices, usage: BufferUsage.STATIC_DRAW });
    const places = Buffer.createVertexBuffer({ context, typedArray: this.data, usage: BufferUsage.STATIC_DRAW });
    const indexBuffer = Buffer.createIndexBuffer({
      context, typedArray: mesh.indices, usage: BufferUsage.STATIC_DRAW, indexDatatype: IndexDatatype.UNSIGNED_SHORT,
    });
    const of = (index, vertexBuffer, componentsPerAttribute, offset, stride, instanceDivisor = 0) => ({
      index, vertexBuffer, componentsPerAttribute, componentDatatype: ComponentDatatype.FLOAT,
      offsetInBytes: offset * 4, strideInBytes: stride * 4, instanceDivisor,
    });
    this.array = new VertexArray({
      context,
      indexBuffer,
      attributes: [
        of(0, vertices, 3, 0, 7), of(1, vertices, 3, 3, 7), of(2, vertices, 1, 6, 7),
        ...perPlace.map(([index, size, at]) => of(index, places, size, at, stride, 1)),
      ],
    });
    this.program = ShaderProgram.fromCache({
      context, vertexShaderSource: vs, fragmentShaderSource: FS, attributeLocations,
    });
    const { light } = this.shared;
    const sun = new Cartesian3();
    this.command = new DrawCommand({
      vertexArray: this.array,
      shaderProgram: this.program,
      primitiveType: PrimitiveType.TRIANGLES,
      instanceCount: this.count,
      modelMatrix: this.frame,
      boundingVolume: this.sphere,
      renderState: RenderState.fromCache({ depthTest: { enabled: true }, depthMask: true }),
      pass: Pass.OPAQUE,
      owner: this,
      uniformMap: {
        u_time: () => light.time,
        u_busy: () => light.busy,
        u_side: () => this.side,
        u_reach: () => light.reach,
        u_night: () => light.night,
        u_sun: () => Matrix4.multiplyByPointAsVector(this.inverse, light.sun, sun),
      },
    });
    this.data = null;
  }

  update(frameState) {
    if (!this.show || !frameState.passes.render) return;
    if (!this.command) {
      this.inverse = Matrix4.inverseTransformation(this.frame, new Matrix4());
      this.build(frameState.context);
    }
    // The sun in the world's own axes, from the frame itself.
    Cartesian3.clone(frameState.context.uniformState.sunDirectionWC, this.shared.light.sun);
    frameState.commandList.push(this.command);
  }

  /** Draw the first `count` places only. */
  instances(count) {
    this.count = count;
    if (this.command) this.command.instanceCount = count;
  }

  isDestroyed() { return false; }

  destroy() {
    this.array?.destroy();
    this.program?.destroy();
    this.isDestroyed = () => true;
  }
}

/** `?bridges=0`, read here: nothing else in the page has to know of the decks. */
const bridgesWanted = () => typeof location === 'undefined' || new URLSearchParams(location.search).get('bridges') !== '0';

export function createCars(viewer, { onStatus, loader = null, trains = true, bridges = bridgesWanted() } = {}) {
  const phone = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const budget = phone ? { reach: 1500, maxCells: 3, cap: 2500, rail: 1500 } : { reach: 3500, maxCells: 8, cap: 7000, rail: 4000 };
  const cells = new Map();
  const shared = { mesh: shape(), light: { time: 0, busy: 1, night: 0, sun: new Cartesian3(0, 0, 1) } };
  // The trains have their own share of the hour, and the cars' clock.
  const rail = { mesh: trainShape(), vs: TRAIN_VS, place: TRAIN_PLACE, light: { time: 0, busy: 1, night: 0, sun: new Cartesian3(0, 0, 1) } };
  let source = null;
  let enabled = true;
  let gone = false;
  let lastTick = -Infinity;
  let lastPlan = null;
  let told = false;
  let showing = true;

  const drop = (cell) => {
    cell.control?.abort();
    for (const drawn of [cell.drawn, cell.trains, cell.decks]) if (drawn && !viewer.isDestroyed?.()) viewer.scene.primitives.remove(drawn);
    cells.delete(cell.key);
  };

  const show = () => {
    for (const cell of cells.values()) for (const drawn of [cell.drawn, cell.trains, cell.decks]) if (drawn) drawn.show = showing;
  };

  async function lay(cell, roads) {
    const tracks = trains && roads.rails?.points.length ? roads.rails : null;
    const of = (points) => Array.from({ length: points.length / 2 }, (_, i) => Cartographic.fromDegrees(points[i * 2 + 1], points[i * 2]));
    const spans = bridges && roads.bridges?.points.length ? roads.bridges : null;
    // The roads first, then two ends to each piece of track, then the bridges.
    const spots = [...of(roads.points), ...(tracks ? of(tracks.points) : []), ...(spans ? of(spans.points) : [])];
    const count = spots.length;
    if (!count) return;
    const cars = roads.points.length / 2;
    try {
      await sampleTerrainMostDetailed(viewer.terrainProvider, spots);
    } catch {
      await sampleTerrain(viewer.terrainProvider, 11, spots);
    }
    if (gone || !cells.has(cell.key)) return;
    const known = spots.filter((p) => Number.isFinite(p.height));
    if (known.length < count / 2) throw new Error('no terrain under the roads');
    const mean = known.reduce((sum, p) => sum + p.height, 0) / known.length;
    const middle = spots[cars ? cars >> 1 : count >> 1];
    const centre = Cartesian3.fromRadians(middle.longitude, middle.latitude, mean);
    const frame = Transforms.eastNorthUpToFixedFrame(centre);
    const inverse = Matrix4.inverseTransformation(frame, new Matrix4());
    const local = new Float64Array(count * 3);
    const at = new Cartesian3();
    let radius = 0;
    for (let i = 0; i < count; i += 1) {
      const p = spots[i];
      Cartesian3.fromRadians(p.longitude, p.latitude, Number.isFinite(p.height) ? p.height : mean, undefined, at);
      Matrix4.multiplyByPoint(inverse, at, at);
      local[i * 3] = at.x; local[i * 3 + 1] = at.y; local[i * 3 + 2] = at.z;
      radius = Math.max(radius, Cartesian3.magnitude(at));
    }
    // Room over the samples for what stands on them: a deck is up to four levels high.
    const sphere = new BoundingSphere(centre, radius + 40);
    if (spans) {
      // The decks, and what drives over them put on top.
      const railsAt = cars + (tracks ? tracks.points.length / 2 : 0);
      const decks = layDecks(spans, local.subarray(railsAt * 3));
      if (roads.decks) liftOnto(decks, local.subarray(0, cars * 3), roads.decks, ROAD);
      if (tracks?.decks) liftOnto(decks, local.subarray(cars * 3, railsAt * 3), tracks.decks, RAIL);
      const mesh = deckMesh(decks);
      if (mesh.indices.length) {
        cell.bridges = spans.starts.length - 1;
        cell.piers = mesh.piers;
        cell.decks = new DeckCell(mesh, frame, sphere, shared.light);
        cell.decks.show = showing;
        viewer.scene.primitives.add(cell.decks);
      }
    }
    const { data, count: places } = carPlaces(roads, local, budget.cap);
    if (places) {
      cell.places = places;
      cell.drawn = new CarCell(data, places, frame, sphere, shared);
      cell.drawn.side = drivesLeft((middle.latitude * 180) / Math.PI, (middle.longitude * 180) / Math.PI) ? -1 : 1;
      cell.drawn.show = showing;
      viewer.scene.primitives.add(cell.drawn);
    }
    const carriages = tracks ? trainPlaces(tracks, local.subarray(cars * 3), budget.rail) : null;
    if (carriages?.count) {
      cell.carriages = carriages.count;
      cell.trains = new CarCell(carriages.data, carriages.count, frame, sphere, rail);
      cell.trains.side = 1;
      cell.trains.show = showing;
      viewer.scene.primitives.add(cell.trains);
    }
  }

  function request(cell) {
    cell.status = 'loading';
    cell.control = new AbortController();
    source ??= loader ?? startLoader(
      () => new Worker(new URL('./carworker.js', import.meta.url), { type: 'module' }),
      createCarLoader,
    );
    source.load({ z: CAR_ZOOM, x: cell.x, y: cell.y }, cell.control.signal)
      .then(async (roads) => {
        cell.km = roads.km;
        cell.railKm = trains ? roads.rails?.km ?? 0 : 0;
        cell.bridgeKm = bridges ? roads.bridges?.km ?? 0 : 0;
        await lay(cell, roads);
        cell.status = 'built';
      })
      .catch((error) => {
        if (cell.control.signal.aborted || gone) return;
        cell.status = 'failed';
        cell.retryAt = performance.now() + (error?.fatal ? RETRY_MS * 4 : RETRY_MS);
        if (error?.fatal && !told) {
          told = true;
          onStatus?.(`No cars on the roads: ${error.message}`);
        }
      });
  }

  return {
    /**
     * @param {number} dt     seconds of simulated time
     * @param {number} night  0 by day, 1 after dark
     * @param {number} hour   the local hour, for how busy it is
     */
    update(lat, lon, dt, { night = 0, agl = 0, hour = 12 } = {}) {
      const { light } = shared;
      light.time = (light.time + dt) % ROUND_S;
      light.night = Math.min(1, night * 1.3);
      Object.assign(rail.light, { time: light.time, night: light.night });
      const now = performance.now();
      if (now - lastTick < TICK_MS) return;
      lastTick = now;
      light.busy = busyAt(hour);
      rail.light.busy = trainsAt(hour);
      showing = enabled && !gone && agl < HIGH_AGL_M;
      show();
      if (!showing) return;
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
      // One at a time: the terrain under a town's roads is a few dozen tiles.
      if ([...cells.values()].some((c) => c.status === 'loading')) return;
      const next = [...cells.values()].filter((c) => c.status === 'queued' || (c.status === 'failed' && now > c.retryAt))
        .sort((a, b) => a.distance - b.distance)[0];
      if (next) request(next);
    },
    state() {
      const all = [...cells.values()];
      return {
        cells: all.length, built: all.filter((c) => c.status === 'built').length, failed: all.filter((c) => c.status === 'failed').length,
        places: all.reduce((sum, c) => sum + (c.places ?? 0), 0), km: Math.round(all.reduce((sum, c) => sum + (c.km ?? 0), 0)), ...shared.light,
        carriages: all.reduce((sum, c) => sum + (c.carriages ?? 0), 0), railKm: Math.round(all.reduce((sum, c) => sum + (c.railKm ?? 0), 0)), trains: rail.light.busy,
        bridges: all.reduce((sum, c) => sum + (c.bridges ?? 0), 0), piers: all.reduce((sum, c) => sum + (c.piers ?? 0), 0),
        bridgeKm: Math.round(all.reduce((sum, c) => sum + (c.bridgeKm ?? 0), 0) * 10) / 10,
      };
    },
    toggle(on = !enabled) {
      enabled = on;
      showing = on;
      show();
      return enabled;
    },
    destroy() {
      gone = true;
      for (const cell of [...cells.values()]) drop(cell);
      source?.stop?.();
    },
  };
}
