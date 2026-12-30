// Bridges standing up: a deck on its piers where the map has a road or a
// railway on a bridge, anywhere on earth.
//
// Until now a bridge was paint on the ground like any other road
// (groundpaint.js), and over water it was not even that: the sea is worked
// out instead of photographed (water.js) and covers what was painted there.
// A road ended at one bank and began again at the other, and the cars drove
// over the waves between.
//
// Which ways are bridges and how high they stand is bridgetiles.js; this is
// the Cesium side, and it is small. cars.js lays the decks in the cells it
// already has, on the terrain samples it already takes, and puts its cars
// and trains on them. One more draw call a cell. `?bridges=0` leaves them
// out, and so does `?cars=0`.
import {
  Buffer, BufferUsage, Cartesian3, ComponentDatatype, DrawCommand, IndexDatatype, Matrix4, Pass, PrimitiveType, RenderState,
  ShaderProgram, VertexArray,
} from 'cesium';
import { DECK_FLOATS } from './bridgetiles.js';

const VS = `
in vec3 corner; in vec3 facing; in float part;
out vec3 v_normal; out float v_part;
void main() {
  vec4 e = czm_modelView * vec4(corner, 1.0);
  // The drawn ground is a little above or below the sampled one, and a deck
  // lies on it at both ends. Nearer to the eye along the same ray is the
  // same place on the screen; less near than the cars are (cars.js), so
  // that they stay on top of it.
  float d = length(e.xyz);
  e.xyz *= max(0.5, 1.0 - (0.5 + 0.004 * d) / max(d, 6.0));
  gl_Position = czm_projection * e;
  v_normal = facing;
  v_part = part;
}`;

const FS = `
in vec3 v_normal; in float v_part;
uniform vec3 u_sun; uniform float u_night;
void main() {
  vec3 paint = v_part < 0.5 ? vec3(0.36, 0.36, 0.37) : v_part < 1.5 ? vec3(0.66, 0.65, 0.62)
    : v_part < 2.5 ? vec3(0.56, 0.55, 0.53) : vec3(0.36, 0.33, 0.30);
  float lit = 0.68 + 0.5 * max(0.0, dot(normalize(v_normal), u_sun));
  out_FragColor = vec4(paint * lit * mix(1.0, 0.05, u_night), 1.0);
}`;

/** The decks of one cell, drawn in one call. `light` is the cars' own: its sun and its night. */
export class DeckCell {
  constructor(mesh, frame, sphere, light) {
    Object.assign(this, { mesh, frame, sphere, light, show: true, command: null, kind: 'decks' });
  }

  build(context) {
    const { vertices, indices } = this.mesh;
    const buffer = Buffer.createVertexBuffer({ context, typedArray: vertices, usage: BufferUsage.STATIC_DRAW });
    const indexBuffer = Buffer.createIndexBuffer({
      context, typedArray: indices, usage: BufferUsage.STATIC_DRAW, indexDatatype: IndexDatatype.UNSIGNED_INT,
    });
    const of = (index, componentsPerAttribute, offset) => ({
      index, vertexBuffer: buffer, componentsPerAttribute, componentDatatype: ComponentDatatype.FLOAT,
      offsetInBytes: offset * 4, strideInBytes: DECK_FLOATS * 4,
    });
    this.array = new VertexArray({ context, indexBuffer, attributes: [of(0, 3, 0), of(1, 3, 3), of(2, 1, 6)] });
    this.program = ShaderProgram.fromCache({
      context, vertexShaderSource: VS, fragmentShaderSource: FS, attributeLocations: { corner: 0, facing: 1, part: 2 },
    });
    const sun = new Cartesian3();
    this.command = new DrawCommand({
      vertexArray: this.array,
      shaderProgram: this.program,
      primitiveType: PrimitiveType.TRIANGLES,
      modelMatrix: this.frame,
      boundingVolume: this.sphere,
      // No face is turned away: a deck is seen from under it as well.
      renderState: RenderState.fromCache({ depthTest: { enabled: true }, depthMask: true }),
      pass: Pass.OPAQUE,
      owner: this,
      uniformMap: {
        u_night: () => this.light.night,
        u_sun: () => Matrix4.multiplyByPointAsVector(this.inverse, this.light.sun, sun),
      },
    });
    this.mesh = null;
  }

  update(frameState) {
    if (!this.show || !frameState.passes.render) return;
    if (!this.command) {
      this.inverse = Matrix4.inverseTransformation(this.frame, new Matrix4());
      this.build(frameState.context);
    }
    // The sun in the world's own axes, as cars.js has it: a cell may have a
    // bridge and no car.
    Cartesian3.clone(frameState.context.uniformState.sunDirectionWC, this.light.sun);
    frameState.commandList.push(this.command);
  }

  isDestroyed() { return false; }

  destroy() {
    this.array?.destroy();
    this.program?.destroy();
    this.isDestroyed = () => true;
  }
}
