// Ships at sea, with their wakes, and ferries between the shores.
//
// The sea has waves, glitter and foam (water.js) and had nobody on it: over
// the Channel, off Rotterdam or across the Bosporus there was not one ship.
// Which ones there are and what line they sail comes from shiptracks.js;
// this moves them along it and draws them.
//
// A zoom-10 tile of ships is one instanced draw for the hulls and one for
// the wakes, fifteen numbers a ship written each frame. The bounds:
// - reach: 22 km, 12 km on a touch screen, or what the visibility leaves;
// - at most `maxCells` tiles of at most 48 ships;
// - network: one tile a cell where ships were ever heard, 0.1 to 280 kB,
//   and one file of the grid, about 6 kB; nothing inland.
//
// `?ships=0` leaves them out. `__fly.ships.state()` says what sails.
import {
  BlendingState, BoundingSphere, Buffer, BufferUsage, Cartesian3, Cartographic, ComponentDatatype, DrawCommand,
  IndexDatatype, Matrix4, Pass, PrimitiveType, RenderState, ShaderProgram, Transforms, VertexArray, sampleTerrain,
} from 'cesium';
import { asset } from '../base.js';
import { shipMesh } from './shipmesh.js';
import { bend, createShipLoader, planShips, sail } from './shiptracks.js';
import { startLoader } from './tileworker.js';

const TICK_MS = 500;
const RETRY_MS = 30000;
const GROUND_LEVEL = 11;
const DEG = Math.PI / 180;
const SHIP_FLOATS = 15;

const COMMON_VS = `
in vec3 place; in vec4 course; in vec4 size; in vec4 tone;
// course: which way (east, north), speed, how much of it is there
// size: length, beam, freeboard, kind
// tone: its paint, metres sailed since it set out, room for the wake here and at its end
vec3 stand(vec2 across, float up, out vec3 right, out vec3 ahead, out vec3 zenith) {
  // The frame is that of the tile's middle, and the sea curves away from it.
  zenith = normalize(vec3(place.xy / 6371000.0, 1.0));
  ahead = normalize(vec3(course.xy, -dot(course.xy, zenith.xy)));
  right = cross(ahead, zenith);
  return place + right * across.x + ahead * across.y + zenith * up;
}
vec4 nearer(vec4 e) {
  // The drawn sea is a little above or below the sampled one. Nearer to the
  // eye along the same ray is the same place on the screen.
  float d = length(e.xyz);
  e.xyz *= max(0.5, 1.0 - (2.0 + 0.012 * d) / max(d, 6.0));
  return e;
}`;

const SHIP_VS = `
in vec3 corner; in vec3 facing; in vec2 part;
uniform float u_night;
out vec3 v_normal; out vec3 v_paint; out vec3 v_at; out float v_part; out float v_seen;
${COMMON_VS}
void main() {
  v_part = part.x; v_seen = course.w; v_normal = vec3(0.0); v_paint = vec3(0.0); v_at = vec3(0.0);
  bool lamp = part.x > 4.5;
  if (abs(part.y - size.w) > 0.5 || (lamp && u_night < 0.05)) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  vec3 c = corner;
  // Half the freighters carry containers; on the rest these are the hatches.
  bool boxes = tone.x > 0.5;
  if (part.x > 2.5 && part.x < 3.5 && !boxes) c = vec3(c.x * 0.75, c.y, 1.0 + (c.z - 1.0) * 0.12);
  vec3 right; vec3 ahead; vec3 zenith;
  vec3 p = stand(vec2(c.x * size.y, c.y * size.x) * 0.5, c.z * size.z, right, ahead, zenith);
  vec4 e = czm_modelView * vec4(p, 1.0);
  if (lamp) {
    // Never under a pixel or so: a lamp is seen long after its ship is not.
    float pixel = max(0.0, czm_metersPerPixel(e));
    e.xy += facing.xy * max(0.3, pixel * 1.1);
  } else {
    v_normal = right * facing.x + ahead * facing.y + zenith * facing.z;
  }
  v_at = vec3(c.x * size.y * 0.5, c.y * size.x * 0.5, c.z * size.z);
  float k = tone.x;
  float n = fract(k * 7.31);
  vec3 hull = n < 0.3 ? vec3(0.07, 0.09, 0.14) : n < 0.5 ? vec3(0.36, 0.09, 0.07) : n < 0.7 ? vec3(0.08, 0.20, 0.32)
    : n < 0.85 ? vec3(0.10, 0.10, 0.10) : vec3(0.10, 0.27, 0.20);
  if (size.w > 0.5 && size.w < 1.5) hull = n < 0.7 ? vec3(0.84, 0.85, 0.86) : vec3(0.12, 0.20, 0.38);
  if (part.x < 0.5) v_paint = hull;
  else if (part.x < 1.5) v_paint = size.w > 0.5 ? vec3(0.42, 0.45, 0.44) : vec3(0.36, 0.17, 0.13);
  else if (part.x < 2.5) v_paint = vec3(0.86, 0.87, 0.87);
  else if (part.x < 3.5) v_paint = boxes ? vec3(0.4) : vec3(0.40, 0.36, 0.30);
  else if (part.x < 4.5) v_paint = fract(k * 3.7) < 0.5 ? vec3(0.55, 0.12, 0.08) : vec3(0.12, 0.22, 0.42);
  else v_paint = part.x < 5.5 ? vec3(1.0, 0.95, 0.84) : part.x < 6.5 ? vec3(1.0, 0.10, 0.06) : vec3(0.10, 0.95, 0.40);
  gl_Position = czm_projection * nearer(e);
  if (part.x > 2.5 && part.x < 3.5 && boxes) v_part = 8.0;
}`;

const SHIP_FS = `
in vec3 v_normal; in vec3 v_paint; in vec3 v_at; in float v_part; in float v_seen;
uniform vec3 u_sun; uniform float u_night;
float roll(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  // It comes and goes grain by grain at the end of its line.
  if (v_seen < 0.999 && roll(floor(gl_FragCoord.xy)) >= v_seen) discard;
  vec3 paint = v_paint;
  if (v_part > 4.5 && v_part < 7.5) { out_FragColor = vec4(paint * u_night, 1.0); return; }
  vec2 grain = fwidth(v_at.yz);
  float window = 0.0;
  if (v_part > 7.5) {
    // Containers, each in its own colour until they are too small to tell.
    vec3 cell = floor(v_at / vec3(2.5, 12.5, 2.7) + 0.01);
    float n = roll(cell.xy + cell.z * 17.0);
    vec3 one = n < 0.26 ? vec3(0.45, 0.12, 0.08) : n < 0.5 ? vec3(0.10, 0.23, 0.42) : n < 0.66 ? vec3(0.62, 0.62, 0.60)
      : n < 0.8 ? vec3(0.62, 0.33, 0.08) : n < 0.9 ? vec3(0.12, 0.33, 0.22) : vec3(0.28);
    paint = mix(one, vec3(0.36, 0.28, 0.26), smoothstep(2.0, 10.0, max(grain.x, grain.y * 3.0)));
  } else if (v_part > 1.5 && v_part < 2.5 && abs(normalize(v_normal).z) < 0.5) {
    // A row of windows on every deck; a grey average from far off.
    float row = step(0.35, fract(v_at.z / 2.8)) * step(fract(v_at.z / 2.8), 0.72);
    window = mix(row, 0.37, smoothstep(0.4, 1.6, grain.y));
    paint = mix(paint, vec3(0.10, 0.13, 0.16), window * 0.75);
  }
  float lit = 0.62 + 0.5 * max(0.0, dot(normalize(v_normal), u_sun));
  vec3 colour = paint * lit * mix(1.0, 0.05, u_night) + vec3(1.0, 0.80, 0.50) * window * 0.7 * u_night;
  out_FragColor = vec4(colour, 1.0);
}`;

const WAKE_VS = `
in vec2 spot;
out vec2 v_behind; out vec4 v_ship; out float v_room;
${COMMON_VS}
void main() {
  // From the bow back, for about a minute and a half of sailing, and not to
  // before it set out: that is where the shore is.
  float trail = size.x + min(min(1500.0, course.z * 95.0), tone.y);
  v_room = max(mix(tone.z, tone.w, spot.y), size.y * 0.5 + 8.0);
  float d = spot.y * trail;
  float wide = size.y * 0.5 + 4.0 + d * 0.34;
  v_behind = vec2(spot.x * wide, d);
  v_ship = vec4(size.x, size.y, trail, course.w * smoothstep(0.5, 4.0, course.z));
  if (v_ship.w <= 0.0) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  vec3 right; vec3 ahead; vec3 zenith;
  vec3 p = stand(vec2(v_behind.x, size.x * 0.5 - d), 0.1, right, ahead, zenith);
  gl_Position = czm_projection * nearer(czm_modelView * vec4(p, 1.0));
}`;

const WAKE_FS = `
in vec2 v_behind; in vec4 v_ship; in float v_room;
uniform float u_night;
float roll(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(roll(i), roll(i + vec2(1.0, 0.0)), f.x), mix(roll(i + vec2(0.0, 1.0)), roll(i + vec2(1.0)), f.x), f.y);
}
void main() {
  float x = abs(v_behind.x); float d = v_behind.y;
  float pixel = max(fwidth(v_behind.x), 0.01);
  float astern = d - v_ship.x * 0.97;
  float fade = 1.0 - smoothstep(0.55, 1.0, d / v_ship.z);
  // The water the screws have turned over: a white road that goes dull.
  float half_ = v_ship.y * (0.42 + 0.0009 * max(astern, 0.0));
  float road = (1.0 - smoothstep(half_ * 0.6, half_ + pixel, x)) * step(0.0, astern)
    * (0.25 + 0.6 * exp(-astern / 160.0));
  // The two arms of the bow wave, and broken water along the side.
  float own = 1.2 + 0.012 * d;
  float drawn = max(own, pixel * 0.8);
  float arm = exp(-pow((x - v_ship.y * 0.5 - d * 0.27) / drawn, 2.0)) * (own / drawn) * 0.65 * exp(-d / (v_ship.z * 0.45));
  float foam = mix(0.45 + 0.9 * noise(v_behind * vec2(0.35, 0.12)), 0.9, smoothstep(1.0, 6.0, pixel));
  float a = clamp(max(road, arm) * foam, 0.0, 0.85) * fade * v_ship.w * mix(1.0, 0.25, u_night);
  a *= 1.0 - smoothstep(v_room * 0.7, v_room, x); // it stops at the bank
  if (a < 0.01) discard;
  out_FragColor = vec4(vec3(0.86, 0.90, 0.92) * mix(1.0, 0.12, u_night), a);
}`;

/** The strip a wake is drawn on: across from -1 to 1, along from 0 to 1. */
function wakeMesh(steps = 8) {
  const v = [];
  const index = [];
  for (let i = 0; i <= steps; i += 1) {
    v.push(-1, i / steps, 1, i / steps);
    if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2 + 1, i * 2 - 2, i * 2 + 1, i * 2);
  }
  return { vertices: new Float32Array(v), indices: new Uint16Array(index) };
}

/** One tile of ships. */
class Fleet {
  constructor(ships, frame, sphere, light) {
    Object.assign(this, { ships, frame, sphere, light, show: true, commands: null, made: [] });
    this.data = new Float32Array(ships.length * SHIP_FLOATS);
    this.inverse = Matrix4.inverseTransformation(frame, new Matrix4());
  }

  /** Every ship to where it is now. */
  move(seconds) {
    this.ships.forEach((ship, i) => {
      const { s, way, speed, seen, run } = sail(ship, ship.total, seconds);
      const { points, along } = ship;
      const at = (m) => {
        const to = Math.min(ship.total, Math.max(0, m));
        let k = 1;
        while (k < along.length - 1 && along[k] < to) k += 1;
        const t = (to - along[k - 1]) / Math.max(1e-3, along[k] - along[k - 1]);
        return [0, 1, 2].map((j) => points[k * 3 - 3 + j] + (points[k * 3 + j] - points[k * 3 - 3 + j]) * t);
      };
      const room = (m) => {
        const k = Math.min(1, Math.max(0, m / ship.total)) * (ship.room.length - 1);
        const [lo, hi] = [ship.room[Math.floor(k)], ship.room[Math.ceil(k)]];
        return lo + (hi - lo) * (k % 1);
      };
      const here = at(s);
      // Heading over its own length and a bit, so that it swings round a
      // corner in the line instead of snapping.
      const [a, b] = [at(s - ship.length * 0.8), at(s + ship.length * 0.8)];
      const [e, n] = [(b[0] - a[0]) * way, (b[1] - a[1]) * way];
      const long = Math.hypot(e, n) || 1;
      const freeboard = ship.kind === 2 ? ship.length * 0.09 : 2 + ship.length * 0.04;
      this.data.set([...here, e / long, n / long, speed, seen, ship.length, ship.beam, freeboard, ship.kind, ship.seed, run, room(s), room(s - way * (ship.length / 2 + Math.min(1500, speed * 95, run)))], i * SHIP_FLOATS);
    });
  }

  build(context) {
    const { light } = this;
    this.moving = Buffer.createVertexBuffer({ context, typedArray: this.data, usage: BufferUsage.DYNAMIC_DRAW });
    const sun = new Cartesian3();
    const make = (mesh, own, vertexShaderSource, fragmentShaderSource, renderState) => {
      const vertices = Buffer.createVertexBuffer({ context, typedArray: mesh.vertices, usage: BufferUsage.STATIC_DRAW });
      const indexBuffer = Buffer.createIndexBuffer({
        context, typedArray: mesh.indices, usage: BufferUsage.STATIC_DRAW, indexDatatype: IndexDatatype.UNSIGNED_SHORT,
      });
      const stride = own.reduce((sum, [, n]) => sum + n, 0);
      const attributes = [];
      const attributeLocations = {};
      const add = (list, vertexBuffer, step, instanceDivisor) => {
        let offset = 0;
        for (const [name, componentsPerAttribute] of list) {
          attributeLocations[name] = attributes.length;
          attributes.push({
            index: attributes.length, vertexBuffer, componentsPerAttribute, componentDatatype: ComponentDatatype.FLOAT,
            offsetInBytes: offset * 4, strideInBytes: step * 4, instanceDivisor,
          });
          offset += componentsPerAttribute;
        }
      };
      add(own, vertices, stride, 0);
      add([['place', 3], ['course', 4], ['size', 4], ['tone', 4]], this.moving, SHIP_FLOATS, 1);
      const vertexArray = new VertexArray({ context, indexBuffer, attributes });
      const shaderProgram = ShaderProgram.fromCache({ context, vertexShaderSource, fragmentShaderSource, attributeLocations });
      this.made.push(vertexArray, shaderProgram);
      return new DrawCommand({
        vertexArray, shaderProgram, primitiveType: PrimitiveType.TRIANGLES, instanceCount: this.ships.length,
        modelMatrix: this.frame, boundingVolume: this.sphere, renderState: RenderState.fromCache(renderState),
        pass: Pass.OPAQUE, owner: this,
        uniformMap: {
          u_night: () => light.night,
          u_sun: () => Matrix4.multiplyByPointAsVector(this.inverse, light.sun, sun),
        },
      });
    };
    // The wake first and without depth, so that the hull lies over it.
    this.commands = [
      make(wakeMesh(), [['spot', 2]], WAKE_VS, WAKE_FS, {
        depthTest: { enabled: true }, depthMask: false, cull: { enabled: false }, blending: BlendingState.ALPHA_BLEND,
      }),
      make(shipMesh(), [['corner', 3], ['facing', 3], ['part', 2]], SHIP_VS, SHIP_FS, { depthTest: { enabled: true }, depthMask: true }),
    ];
  }

  update(frameState) {
    if (!this.show || !frameState.passes.render) return;
    this.move(this.light.time);
    if (!this.commands) this.build(frameState.context);
    else this.moving.copyFromArrayView(this.data);
    Cartesian3.clone(frameState.context.uniformState.sunDirectionWC, this.light.sun);
    frameState.commandList.push(...this.commands);
  }

  isDestroyed() { return false; }

  destroy() {
    for (const thing of this.made) if (!thing.isDestroyed()) thing.destroy();
    this.isDestroyed = () => true;
  }
}

export function createShips(viewer, { loader = null } = {}) {
  const phone = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const budget = phone ? { reach: 12000, maxCells: 4 } : { reach: 22000, maxCells: 9 };
  const cells = new Map();
  const light = { time: 0, night: 0, sun: new Cartesian3(0, 0, 1) };
  let source = null;
  let enabled = true;
  let gone = false;
  let lastTick = -Infinity;

  const drop = (cell) => {
    cell.control?.abort();
    if (cell.fleet && !viewer.isDestroyed?.()) viewer.scene.primitives.remove(cell.fleet);
    cells.delete(cell.key);
  };

  /** The height of the water under each line, then the lines in metres. */
  async function launch(cell, ships) {
    if (!ships.length) return;
    const spots = ships.flatMap(({ line }) => [0.25, 0.5, 0.75].map((t) => {
      const k = Math.min(line.length / 2 - 2, Math.floor(t * (line.length / 2 - 1)));
      const f = t * (line.length / 2 - 1) - k;
      return Cartographic.fromDegrees(line[k * 2 + 1] + (line[k * 2 + 3] - line[k * 2 + 1]) * f, line[k * 2] + (line[k * 2 + 2] - line[k * 2]) * f);
    }));
    await sampleTerrain(viewer.terrainProvider, GROUND_LEVEL, spots);
    if (gone || cells.get(cell.key) !== cell) return;
    const afloat = [];
    let frame = null;
    let inverse = null;
    let centre = null;
    let radius = 0;
    const p = new Cartesian3();
    ships.forEach((ship, i) => {
      // The lowest of three: near a shore the others may be on the hill.
      const known = [0, 1, 2].map((k) => spots[i * 3 + k].height).filter(Number.isFinite);
      if (!known.length) return;
      const height = Math.min(...known);
      if (!frame) {
        centre = Cartesian3.fromRadians(spots[i * 3].longitude, spots[i * 3].latitude, height);
        frame = Transforms.eastNorthUpToFixedFrame(centre);
        inverse = Matrix4.inverseTransformation(frame, new Matrix4());
      }
      const points = [];
      const along = [0];
      const line = bend(ship.line);
      for (let k = 0; k < line.length; k += 2) {
        Matrix4.multiplyByPoint(inverse, Cartesian3.fromDegrees(line[k + 1], line[k], height, undefined, p), p);
        if (k) along.push(along.at(-1) + Math.hypot(p.x - points.at(-3), p.y - points.at(-2)));
        points.push(p.x, p.y, p.z);
        radius = Math.max(radius, Cartesian3.magnitude(p));
      }
      if (along.at(-1) > 1) afloat.push({ ...ship, points, along, total: along.at(-1) });
    });
    if (!afloat.length) throw new Error('no water level under the ships');
    cell.fleet = new Fleet(afloat, frame, new BoundingSphere(centre, radius + 1700), light);
    cell.fleet.show = enabled;
    viewer.scene.primitives.add(cell.fleet);
  }

  function request(cell) {
    cell.status = 'loading';
    cell.control = new AbortController();
    source ??= loader ?? startLoader(
      () => new Worker(new URL('./shipworker.js', import.meta.url), { type: 'module' }),
      createShipLoader,
    );
    // From the page's own address: a worker's relative one starts elsewhere.
    source.load({ x: cell.x, y: cell.y, base: new URL(asset('fly/ships/'), window.location.href).href }, cell.control.signal)
      .then((ships) => launch(cell, ships))
      .then(() => { cell.status = 'built'; })
      .catch((error) => {
        if (cell.control.signal.aborted || gone) return;
        cell.status = 'failed';
        cell.retryAt = performance.now() + RETRY_MS;
        console.warn('schepen', error);
      });
  }

  return {
    /**
     * @param {number} dt     seconds of simulated time
     * @param {number} night  0 by day, 1 after dark
     * @param {number} visibility  metres
     */
    update(lat, lon, dt, { night = 0, visibility = 60000 } = {}) {
      light.time += dt;
      light.night = Math.min(1, night * 1.3);
      const now = performance.now();
      if (!enabled || gone || now - lastTick < TICK_MS) return;
      lastTick = now;
      const reach = Math.min(budget.reach, Math.max(3000, visibility * 1.2));
      const wanted = planShips(lat, lon, reach, budget.maxCells);
      const keep = new Set(wanted.map((c) => c.key));
      for (const c of wanted) {
        const cell = cells.get(c.key);
        if (cell) cell.distance = c.distance;
        else cells.set(c.key, { ...c, status: 'queued' });
      }
      for (const cell of [...cells.values()]) if (!keep.has(cell.key)) drop(cell);
      if ([...cells.values()].some((c) => c.status === 'loading')) return;
      const next = [...cells.values()].filter((c) => c.status === 'queued' || (c.status === 'failed' && now > c.retryAt))
        .sort((a, b) => a.distance - b.distance)[0];
      if (next) request(next);
    },
    state() {
      const all = [...cells.values()];
      const ships = all.flatMap((c) => c.fleet?.ships ?? []);
      return {
        cells: all.length, built: all.filter((c) => c.status === 'built').length, failed: all.filter((c) => c.status === 'failed').length,
        ships: ships.length, cargo: ships.filter((s) => s.kind === 0).length, ferries: ships.filter((s) => s.kind === 1).length,
        time: light.time, night: light.night,
      };
    },
    /** Where they are now, nearest first: for looking for one. */
    list(lat, lon) {
      const out = [];
      for (const { fleet } of cells.values()) {
        fleet?.ships.forEach((ship, i) => {
          const at = Matrix4.multiplyByPoint(fleet.frame, Cartesian3.fromArray(fleet.data, i * SHIP_FLOATS), new Cartesian3());
          const c = Cartographic.fromCartesian(at);
          const [la, lo] = [c.latitude / DEG, c.longitude / DEG];
          out.push({ lat: la, lon: lo, height: c.height, kind: ship.kind, length: ship.length, km: 111.32 * Math.hypot(la - lat, (lo - lon) * Math.cos(lat * DEG)) });
        });
      }
      return out.sort((a, b) => a.km - b.km);
    },
    toggle(on = !enabled) {
      enabled = on;
      for (const cell of cells.values()) if (cell.fleet) cell.fleet.show = on;
      return enabled;
    },
    destroy() {
      gone = true;
      for (const cell of [...cells.values()]) drop(cell);
      source?.stop?.();
    },
  };
}
