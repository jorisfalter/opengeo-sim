// The vehicles of apron.js, drawn: every one of them is a handful of boxes,
// and every box is one instance of the same five faces. Two draw calls for a
// whole airport: the ones at rest, whose buffer is written when one of them
// starts or stops, and the few that drive, written every frame.
import {
  BoundingSphere, Buffer, BufferUsage, Cartesian3, ComponentDatatype, DrawCommand, IndexDatatype,
  Matrix4, Pass, PrimitiveType, RenderState, ShaderProgram, Transforms, VertexArray,
} from 'cesium';
import { SHAPES } from './apron.js';

const FLOATS = 14; // per box: at 3, ahead 2, size 3, paint 3, bend 3
const DEG = Math.PI / 180;

const VS = `
in vec3 corner; in vec3 facing;
in vec3 at; in vec2 ahead; in vec3 size; in vec3 paint; in vec3 bend;
uniform float u_reach;
out vec3 v_normal; out vec3 v_paint; out float v_glow;
void main() {
  v_glow = bend.z; v_paint = paint; v_normal = vec3(0.0);
  if (-(czm_modelView * vec4(at, 1.0)).z > u_reach) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  vec3 p = corner * size;
  // The front leans back towards the top: a windscreen.
  p.y -= step(0.0, corner.y) * corner.z * bend.y;
  float c = cos(bend.x); float s = sin(bend.x);
  p.yz = vec2(p.y * c - p.z * s, p.y * s + p.z * c);
  vec3 f = vec3(facing.x, facing.y * c - facing.z * s, facing.y * s + facing.z * c);
  vec3 right = vec3(ahead.y, -ahead.x, 0.0);
  gl_Position = czm_projection * (czm_modelView * vec4(at + right * p.x + vec3(ahead * p.y, p.z), 1.0));
  v_normal = right * f.x + vec3(ahead * f.y, f.z);
}`;
const FS = `
in vec3 v_normal; in vec3 v_paint; in float v_glow;
uniform vec3 u_sun; uniform float u_night; uniform float u_time;
void main() {
  // As the cars have it (cars.js), a little lighter after dark: an apron is lit.
  float lit = 0.68 + 0.5 * max(0.0, dot(normalize(v_normal), u_sun));
  vec3 colour = v_paint * lit * mix(1.0, 0.11, u_night);
  if (v_glow > 2.5) colour = mix(colour, vec3(1.0, 0.62, 0.08), step(0.65, fract(u_time * 1.1)) * 0.95);
  else if (v_glow > 0.5) colour = mix(colour, v_glow < 1.5 ? vec3(1.0, 0.95, 0.82) : vec3(0.9, 0.05, 0.03), u_night);
  out_FragColor = vec4(colour, 1.0);
}`;

/** Five faces of a box of one by one by one, standing on the ground. */
function mesh() {
  const v = []; const index = [];
  for (const [n, corners] of [
    [[0, 0, 1], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]],
    [[0, 1, 0], [[1, 1, 0], [-1, 1, 0], [-1, 1, 1], [1, 1, 1]]],
    [[0, -1, 0], [[-1, -1, 0], [1, -1, 0], [1, -1, 1], [-1, -1, 1]]],
    [[1, 0, 0], [[1, -1, 0], [1, 1, 0], [1, 1, 1], [1, -1, 1]]],
    [[-1, 0, 0], [[-1, 1, 0], [-1, -1, 0], [-1, -1, 1], [-1, 1, 1]]],
  ]) {
    const first = v.length / 6;
    for (const [x, y, z] of corners) v.push(x / 2, y / 2, z, ...n);
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  return { vertices: new Float32Array(v), indices: new Uint16Array(index) };
}

/** One of the two buffers and its draw call. */
class Boxes {
  constructor(frame, light) {
    Object.assign(this, { frame, sphere: new BoundingSphere(), light, show: true, count: 0, room: 0, data: new Float32Array(0), dirty: false, command: null });
  }

  /** What is to be drawn from now on: the numbers, how many boxes, and what they lie within. */
  set(data, count, sphere) { this.data = data; this.count = count; this.dirty = true; BoundingSphere.clone(sphere, this.sphere); }

  build(context) {
    this.free();
    this.room = Math.max(64, Math.ceil(this.count * 1.3));
    const { vertices, indices } = mesh();
    const shape = Buffer.createVertexBuffer({ context, typedArray: vertices, usage: BufferUsage.STATIC_DRAW });
    this.boxes = Buffer.createVertexBuffer({ context, sizeInBytes: this.room * FLOATS * 4, usage: BufferUsage.DYNAMIC_DRAW });
    const of = (index, vertexBuffer, size, offset, stride, instanceDivisor) => ({
      index, vertexBuffer, componentsPerAttribute: size, componentDatatype: ComponentDatatype.FLOAT,
      offsetInBytes: offset * 4, strideInBytes: stride * 4, instanceDivisor,
    });
    this.array = new VertexArray({
      context,
      indexBuffer: Buffer.createIndexBuffer({ context, typedArray: indices, usage: BufferUsage.STATIC_DRAW, indexDatatype: IndexDatatype.UNSIGNED_SHORT }),
      attributes: [of(0, shape, 3, 0, 6, 0), of(1, shape, 3, 3, 6, 0),
        ...[[3, 0], [2, 3], [3, 5], [3, 8], [3, 11]].map(([size, at], i) => of(2 + i, this.boxes, size, at, FLOATS, 1))],
    });
    this.program = ShaderProgram.fromCache({
      context, vertexShaderSource: VS, fragmentShaderSource: FS,
      attributeLocations: { corner: 0, facing: 1, at: 2, ahead: 3, size: 4, paint: 5, bend: 6 },
    });
    const sun = new Cartesian3();
    const inverse = Matrix4.inverseTransformation(this.frame, new Matrix4());
    this.command = new DrawCommand({
      vertexArray: this.array,
      shaderProgram: this.program,
      primitiveType: PrimitiveType.TRIANGLES,
      modelMatrix: this.frame,
      boundingVolume: this.sphere,
      renderState: RenderState.fromCache({ depthTest: { enabled: true }, depthMask: true }),
      pass: Pass.OPAQUE,
      owner: this,
      uniformMap: {
        u_reach: () => this.light.reach,
        u_night: () => this.light.night,
        u_time: () => this.light.time,
        u_sun: () => Matrix4.multiplyByPointAsVector(inverse, this.light.sun, sun),
      },
    });
  }

  update(frameState) {
    if (!this.show || !this.count || !frameState.passes.render) return;
    if (this.count > this.room) this.build(frameState.context);
    if (this.dirty) {
      this.boxes.copyFromArrayView(this.data.subarray(0, this.count * FLOATS), 0);
      this.dirty = false;
    }
    this.command.instanceCount = this.count;
    Cartesian3.clone(frameState.context.uniformState.sunDirectionWC, this.light.sun);
    frameState.commandList.push(this.command);
  }

  free() {
    this.array?.destroy();
    this.program?.destroy();
    this.array = null; this.program = null;
  }

  isDestroyed() { return false; }

  destroy() {
    this.free();
    this.isDestroyed = () => true;
  }
}

/**
 * @param {object} viewer
 * @param {{lat: number, lon: number}} field  its middle
 * @param {number} reach  metres from the eye beyond which they are not drawn
 */
export function createApronFleet(viewer, field, { h = 0, reach = 2500 } = {}) {
  const centre = Cartesian3.fromDegrees(field.lon, field.lat, h);
  const frame = Transforms.eastNorthUpToFixedFrame(centre);
  const inverse = Matrix4.inverseTransformation(frame, new Matrix4());
  const light = { night: 0, time: 0, reach, sun: new Cartesian3(0, 0, 1) };
  const [rest, moving] = [0, 1].map(() => viewer.scene.primitives.add(new Boxes(frame, light)));
  const at = new Cartesian3();
  const kept = [new Float32Array(0), new Float32Array(0)];

  function pack(which, vehicles) {
    const shapes = vehicles.map((v) => SHAPES[v.kind](v.paint, v));
    const count = shapes.reduce((sum, s) => sum + s.length, 0);
    if (kept[which].length < count * FLOATS) kept[which] = new Float32Array(Math.ceil(count * 1.3) * FLOATS);
    const out = kept[which];
    const places = [];
    let i = 0;
    vehicles.forEach((v, k) => {
      Cartesian3.fromDegrees(v.lon, v.lat, v.h + 0.06, undefined, at);
      places.push(Cartesian3.clone(at));
      Matrix4.multiplyByPoint(inverse, at, at);
      const [s, c] = [Math.sin(v.heading * DEG), Math.cos(v.heading * DEG)];
      for (const b of shapes[k]) {
        out[i] = at.x + c * b.x + s * b.y; out[i + 1] = at.y - s * b.x + c * b.y; out[i + 2] = at.z + b.z;
        out[i + 3] = s; out[i + 4] = c;
        out[i + 5] = b.w; out[i + 6] = b.l; out[i + 7] = b.h;
        out[i + 8] = (b.colour >> 16) / 255; out[i + 9] = ((b.colour >> 8) & 255) / 255; out[i + 10] = (b.colour & 255) / 255;
        out[i + 11] = b.pitch * DEG; out[i + 12] = b.taper; out[i + 13] = b.glow;
        i += FLOATS;
      }
    });
    // Around their middles, and then the longest of them.
    const sphere = BoundingSphere.fromPoints(places);
    sphere.radius += 12;
    return [out, count, sphere];
  }

  return {
    rest: (vehicles) => rest.set(...pack(0, vehicles)),
    moving: (vehicles) => moving.set(...pack(1, vehicles)),
    light(night, seconds) { light.night = night; light.time = seconds % 3600; },
    show(yes) { rest.show = yes; moving.show = yes; },
    get boxes() { return [rest.show ? rest.count : 0, moving.show ? moving.count : 0]; },
    destroy() { if (!viewer.isDestroyed?.()) for (const one of [rest, moving]) viewer.scene.primitives.remove(one); },
  };
}
