// A cloud you fly through, rather than past.
//
// Everything in sky.js is a picture of cloud seen from outside: billboards
// with a flat sheet behind them, which from underneath or from a distance is
// most of what cloud looks like. What it cannot do is the one moment that
// matters — the few seconds either side of entering a layer, when the lumps
// stop being lumps and the world closes in. A billboard has no inside. It
// turns to face you, so you cannot fly into it; you fly through the plane it
// lives on, and nothing happens.
//
// So, for the layer the aeroplane is actually near, there is a box of air
// around it with the cloud ray-marched inside it: a 3D texture of noise,
// sampled along the view ray in forty steps, accumulating density until the
// ray is opaque. That is a real volume. Flying into it goes from "clear" to
// "ragged" to "white" over a second and a half, because that is how long it
// takes to cross the edge at 200 knots, and the edge is a gradient in a
// texture rather than a plane.
//
// **Where this comes from.** CesiumJS 1.130 (June 2025) added `Texture3D` and
// a `VolumeCloud` Sandcastle — `Apps/Sandcastle/gallery/development/
// VolumeCloud.html`, itself transplanted from Three.js's
// `webgl_volume_cloud` example. The custom primitive below (a hand-built
// `DrawCommand` around a box, because Cesium's own `Primitive` cannot carry a
// vertex shader that hands the fragment shader a ray) follows that example
// closely, and the ray-march loop follows Three.js's. Both are drawn on here
// under their own licences:
//
//   CesiumJS — Apache License 2.0, Cesium GS, Inc.
//   three.js — MIT, three.js authors
//
// What is ours: the noise, the shape of the layer, where the box goes and
// when it is drawn at all.
//
// **What it costs.** One draw command, and a fragment shader that walks forty
// samples for every pixel the box covers. That is the whole reason the box is
// six kilometres across and follows the aeroplane rather than covering the
// scenery: a volume the size of the visible world would be a slideshow. Past
// the box the billboards take over, and `lay()` in sky.js leaves out the ones
// that would be inside it, so nothing is drawn twice.
import {
  BoxGeometry,
  Cartesian3,
  Color,
  CullFace,
  DepthFunction,
  DrawCommand,
  GeometryPipeline,
  Matrix4,
  Pass,
  PixelDatatype,
  PixelFormat,
  RenderState,
  Sampler,
  ShaderProgram,
  Texture3D,
  TextureMagnificationFilter,
  TextureMinificationFilter,
  TextureWrap,
  Transforms,
  VertexArray,
  destroyObject,
} from 'cesium';

// The box, in metres. Six kilometres of it is about twenty seconds of flying
// at a light jet's cruise, which is long enough that you are never looking at
// its edge and short enough that the ray-march stays affordable.
export const HALF_M = 3000;
// How far the aeroplane may move before the box is put back around it.
const RECENTRE_M = 900;
// The noise is this many cells across the box. Four means a cloud about a
// kilometre and a half wide, which is a cumulus rather than a continent.
const TILES = 4;
// How thick a layer has to be before it is worth ray-marching: below this it
// is a sheet and the sheet already looks right.
const MIN_THICK_M = 120;
// How far above or below the layer the box is still drawn. Outside this the
// volume is behind you or under you and the billboards say everything.
const NEAR_M = 2500;

const SIZE = 64;

/**
 * A tiling cube of fractal noise, with a cloud's vertical profile baked in.
 *
 * Three octaves of value noise on a wrapped lattice, so the box can tile
 * horizontally without a seam, multiplied by a profile that is zero at the
 * bottom, full a third of the way up and gone again at the top. That profile
 * is what makes it a cloud rather than a fog bank: a flat base, because the
 * base of a cumulus is the height where the air got cold enough and that is
 * the same height everywhere, and a soft billowed top.
 */
function noiseTexture(context) {
  const data = new Uint8Array(SIZE * SIZE * SIZE);
  const smooth = (t) => t * t * (3 - 2 * t);
  const grids = [4, 8, 16].map((g) => {
    const cells = new Float32Array(g * g * g);
    let state = (g * 2654435761) >>> 0;
    for (let i = 0; i < cells.length; i += 1) {
      state = (state * 1664525 + 1013904223) >>> 0;
      cells[i] = state / 4294967296;
    }
    return { g, cells };
  });
  const at = ({ g, cells }, x, y, z) =>
    cells[(((z % g) + g) % g) * g * g + (((y % g) + g) % g) * g + (((x % g) + g) % g)];
  const sample = (grid, u, v, w) => {
    const { g } = grid;
    const x = u * g;
    const y = v * g;
    const z = w * g;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const z0 = Math.floor(z);
    const fx = smooth(x - x0);
    const fy = smooth(y - y0);
    const fz = smooth(z - z0);
    const lerp = (a, b, t) => a + (b - a) * t;
    const face = (dz) =>
      lerp(
        lerp(at(grid, x0, y0, z0 + dz), at(grid, x0 + 1, y0, z0 + dz), fx),
        lerp(at(grid, x0, y0 + 1, z0 + dz), at(grid, x0 + 1, y0 + 1, z0 + dz), fx),
        fy,
      );
    return lerp(face(0), face(1), fz);
  };

  let i = 0;
  for (let z = 0; z < SIZE; z += 1) {
    const w = (z + 0.5) / SIZE;
    // Flat underneath, billowed on top, nothing above it.
    const profile = Math.min(1, w / 0.12) * (1 - smooth(Math.min(1, Math.max(0, (w - 0.45) / 0.55))));
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        const u = (x + 0.5) / SIZE;
        const v = (y + 0.5) / SIZE;
        let n = 0;
        let amp = 1;
        let total = 0;
        for (const grid of grids) {
          n += sample(grid, u, v, w) * amp;
          total += amp;
          amp *= 0.5;
        }
        data[i] = Math.round(Math.max(0, Math.min(1, (n / total) * profile)) * 255);
        i += 1;
      }
    }
  }

  return new Texture3D({
    context,
    width: SIZE,
    height: SIZE,
    depth: SIZE,
    flipY: false,
    pixelFormat: PixelFormat.RED,
    pixelDatatype: PixelDatatype.UNSIGNED_BYTE,
    source: { arrayBufferView: data, width: SIZE, height: SIZE, depth: SIZE },
    sampler: new Sampler({
      // Repeating sideways and clamped vertically: the layer goes on for ever
      // in both directions and has a top and a bottom.
      wrapS: TextureWrap.REPEAT,
      wrapT: TextureWrap.REPEAT,
      wrapR: TextureWrap.CLAMP_TO_EDGE,
      minificationFilter: TextureMinificationFilter.LINEAR,
      magnificationFilter: TextureMagnificationFilter.LINEAR,
    }),
  });
}

// The ray starts at the camera and both ends are in the box's own
// coordinates, which is the only place in this scene where a ray-march can be
// done at all: everything else is metres from the centre of the earth, where
// a 32-bit float has about a metre of precision and a cloud is made of
// centimetres. `czm_encodedCameraPositionMC*` is Cesium handing us the camera
// in model space as a pair of floats that together carry enough digits.
const VERT = `
in vec3 position3DHigh;
in vec3 position3DLow;

out vec3 vOrigin;
out vec3 vDirection;

void main() {
  vec3 highDifference = position3DHigh - czm_encodedCameraPositionMCHigh;
  if (length(highDifference) == 0.0) highDifference = vec3(0.0);
  vec3 lowDifference = position3DLow - czm_encodedCameraPositionMCLow;

  vOrigin = czm_encodedCameraPositionMCHigh + czm_encodedCameraPositionMCLow;
  vec3 modelPosition = position3DHigh + position3DLow;
  vDirection = modelPosition - vOrigin;

  gl_Position = czm_modelViewProjectionRelativeToEye * vec4(highDifference + lowDifference, 1.0);
}
`;

const FRAG = `
precision highp float;
precision highp sampler3D;

in vec3 vOrigin;
in vec3 vDirection;

uniform sampler3D cloudNoise;
uniform float threshold;   // how much of the box is cloud
uniform float opacity;     // how fast a ray fills up
uniform float tiles;       // noise cells across the box
uniform float steps;
uniform vec3 tint;

// Where the ray enters and leaves the unit box.
vec2 hitBox(vec3 origin, vec3 dir) {
  vec3 inverse = 1.0 / dir;
  vec3 a = (vec3(-0.5) - origin) * inverse;
  vec3 b = (vec3(0.5) - origin) * inverse;
  vec3 lo = min(a, b);
  vec3 hi = max(a, b);
  return vec2(max(lo.x, max(lo.y, lo.z)), min(hi.x, min(hi.y, hi.z)));
}

float density(vec3 p) {
  // Sideways the noise repeats, so the layer carries on past the box;
  // vertically it is stretched once over the whole thickness, because that is
  // what a layer is.
  return texture(cloudNoise, vec3(p.xy * tiles, p.z)).r;
}

void main() {
  vec3 ray = normalize(vDirection);
  vec2 bounds = hitBox(vOrigin, ray);
  if (bounds.x > bounds.y) discard;
  bounds.x = max(bounds.x, 0.0);

  float span = bounds.y - bounds.x;
  float delta = span / steps;
  vec3 p = vOrigin + ray * bounds.x;

  // A fixed step count makes the samples line up into shells, which read as
  // onion rings on a cloud. Jittering the start turns that into noise, which
  // the eye reads as texture — but only up to a point: a full step of jitter
  // at fifty-odd steps is salt and pepper over the whole cloud, because
  // neighbouring pixels then sample quite different places. Two thirds of a
  // step trades the rings back in for a grain fine enough to pass.
  float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  p += ray * delta * jitter * 0.66;

  vec4 sum = vec4(0.0);
  for (float t = 0.0; t < steps; t += 1.0) {
    vec3 at = p + 0.5;
    float d = smoothstep(threshold, threshold + 0.26, density(at)) * opacity;
    if (d > 0.0) {
      // Light comes from above, so a sample with more cloud over it is
      // darker. One extra tap, a little way up, which is the cheapest
      // approximation of the walk towards the sun there is — and on a layer,
      // where the sun is high and the cloud is flat, nearly the right one.
      float over = density(at + vec3(0.0, 0.0, 0.12));
      // Cloud is white. A sunlit top is as bright as anything in the scene
      // and the shadowed flank of it is still a long way from grey, because
      // what lights the flank is the rest of the cloud. Starting the range at
      // 0.55 made a field of wet ash.
      float light = mix(0.78, 1.18, clamp(1.0 - over * 1.6, 0.0, 1.0));
      sum.rgb += (1.0 - sum.a) * d * tint * light;
      sum.a += (1.0 - sum.a) * d;
      if (sum.a > 0.97) break;
    }
    p += ray * delta;
  }
  if (sum.a < 0.01) discard;
  out_FragColor = czm_gammaCorrect(sum);
}
`;

/**
 * A box with a cloud in it, drawn by one command of our own.
 *
 * Cesium's `Primitive` builds its own shaders around an `Appearance`, and an
 * appearance cannot hand the fragment shader a view ray in model space. So
 * this is the pattern from the VolumeCloud Sandcastle: a `DrawCommand` built
 * by hand on the first frame and pushed onto the command list on every one
 * after it.
 */
class VolumeBox {
  constructor(options) {
    this.options = options;
    this.show = false;
    this._command = null;
  }

  update(frameState) {
    if (!this.show) return;
    if (this._command) {
      this._command.modelMatrix = this.options.modelMatrix;
      frameState.commandList.push(this._command);
      return;
    }
    const context = frameState.context;
    let geometry = BoxGeometry.createGeometry(
      BoxGeometry.fromDimensions({ dimensions: new Cartesian3(1, 1, 1) }),
    );
    // Positions arrive as doubles, measured from the centre of the earth.
    // Splitting each one into a high and a low float is what makes them
    // usable in a shader at all, and it is what the vertex shader above
    // expects; Cesium's own `Primitive` does this step in its pipeline, and
    // building the command by hand means doing it by hand.
    geometry = GeometryPipeline.encodeAttribute(
      geometry,
      'position',
      'position3DHigh',
      'position3DLow',
    );
    const attributeLocations = GeometryPipeline.createAttributeLocations(geometry);
    const vertexArray = VertexArray.fromGeometry({ context, geometry, attributeLocations });
    const shaderProgram = ShaderProgram.fromCache({
      context,
      attributeLocations,
      vertexShaderSource: VERT,
      fragmentShaderSource: FRAG,
    });
    const boundingSphere = geometry.boundingSphere.clone();
    // The box is a unit cube in model space and the model matrix stretches it
    // to kilometres, so the bounding sphere has to be stretched too or the
    // whole thing is culled the moment you are inside it.
    boundingSphere.center = Matrix4.multiplyByPoint(
      this.options.modelMatrix,
      boundingSphere.center,
      new Cartesian3(),
    );
    boundingSphere.radius = HALF_M * 3;
    this._command = new DrawCommand({
      owner: this,
      boundingVolume: boundingSphere,
      primitiveType: geometry.primitiveType,
      vertexArray,
      shaderProgram,
      uniformMap: this.options.uniformMap,
      renderState: this.options.renderState,
      modelMatrix: this.options.modelMatrix,
      pass: Pass.TRANSLUCENT,
    });
    frameState.commandList.push(this._command);
  }

  isDestroyed() {
    return false;
  }

  destroy() {
    this._command?.shaderProgram?.destroy();
    this._command?.vertexArray?.destroy();
    return destroyObject(this);
  }
}

/**
 * The volume around the aeroplane, for whichever layer it is nearest.
 *
 * `place` is called from sky.js every time the layers are laid out and every
 * time the aeroplane has moved far enough; it returns the centre of the box
 * it is drawing, or null, so that sky.js knows which billboards to leave out.
 */
export function createVolume(viewer) {
  const scene = viewer.scene;
  let texture = null;
  let box = null;
  let centre = null;
  let shown = null;
  let enabled = true;
  const TINT = new Color(0.96, 0.97, 1, 1);
  const uniforms = {
    threshold: 0.42,
    opacity: 0.38,
    tiles: TILES,
    steps: 56,
    tint: Color.clone(TINT),
  };

  const build = () => {
    texture = noiseTexture(scene.context);
    box = new VolumeBox({
      modelMatrix: Matrix4.clone(Matrix4.IDENTITY),
      renderState: RenderState.fromCache({
        depthMask: false,
        blending: {
          enabled: true,
          color: { red: 0, green: 0, blue: 0, alpha: 0 },
        },
        depthTest: { enabled: true, func: DepthFunction.LESS_OR_EQUAL },
        // The far faces, so that the box still draws once you are inside it.
        cull: { enabled: true, face: CullFace.FRONT },
      }),
      uniformMap: {
        cloudNoise: () => texture,
        threshold: () => uniforms.threshold,
        opacity: () => uniforms.opacity,
        tiles: () => uniforms.tiles,
        steps: () => uniforms.steps,
        tint: () => uniforms.tint,
      },
    });
    scene.primitives.add(box);
  };

  return {
    get enabled() {
      return enabled;
    },
    /** Where the box is and what is in it, for the glass and for scripts/. */
    get state() {
      return {
        on: !!box?.show,
        band: shown?.band ?? null,
        baseFt: shown?.baseFt ?? null,
        threshold: uniforms.threshold,
      };
    },

    /**
     * How much light is falling on this cloud, 1 by day and near nothing at
     * night. The whole of the lighting in the shader is `tint` times a
     * self-shadowing term, so one multiply on the way in is the honest place
     * to put it: a cloud at midnight is not a grey cloud, it is a white
     * cloud with nothing shining on it.
     */
    light(factor) {
      const lit = Math.max(0, Math.min(1, factor));
      uniforms.tint = new Color(TINT.red * lit, TINT.green * lit, TINT.blue * lit, 1);
    },

    toggle(on) {
      enabled = on ?? !enabled;
      if (!enabled && box) box.show = false;
      return enabled;
    },

    /**
     * @param {object} aircraft
     * @param {object[]} layers  as sky.js has them: cover, band, height
     * @param {number} thickness  of the layer the box would be drawn around
     * @returns {object|null} the centre it is drawn around
     */
    place(aircraft, layers, thickFor) {
      if (!enabled) return null;
      // Which layer, if any, is near enough to be worth a volume: the one
      // whose middle the aeroplane is closest to, and only if it is close.
      let best = null;
      for (const layer of layers) {
        const thick = thickFor(layer);
        if (thick < MIN_THICK_M) continue;
        // Cirrus is ice and a sheet; there is nothing to fly through.
        if (layer.band === 'high') continue;
        const middle = layer.height + thick / 2;
        const away = Math.abs(aircraft.alt - middle);
        if (away > NEAR_M + thick) continue;
        if (!best || away < best.away) best = { layer, thick, middle, away };
      }
      if (!best) {
        if (box) box.show = false;
        shown = null;
        return null;
      }
      if (!box) build();

      const moved =
        !centre ||
        shown?.height !== best.layer.height ||
        Math.hypot(
          (centre.lat - aircraft.lat) * 111320,
          (centre.lon - aircraft.lon) * 111320 * Math.cos(aircraft.lat * (Math.PI / 180)),
        ) > RECENTRE_M;
      if (moved) {
        centre = { lat: aircraft.lat, lon: aircraft.lon };
        const origin = Cartesian3.fromDegrees(centre.lon, centre.lat, best.middle);
        const frame = Transforms.eastNorthUpToFixedFrame(origin);
        Matrix4.multiply(
          frame,
          Matrix4.fromScale(new Cartesian3(HALF_M * 2, HALF_M * 2, best.thick)),
          box.options.modelMatrix,
        );
      }
      // How much of the box is cloud. Eight oktas is nearly all of it; two is
      // a few lumps with a lot of sky between them. The numbers are the same
      // densities sky.js uses for its billboards, turned inside out: a high
      // threshold keeps only the densest noise.
      const cover = { FEW: 0.62, SCT: 0.52, BKN: 0.42, OVC: 0.34 };
      uniforms.threshold = cover[best.layer.cover] ?? 0.45;
      box.show = true;
      shown = { band: best.layer.band, baseFt: best.layer.baseFt, height: best.layer.height };
      return { ...centre, radiusM: HALF_M, layer: best.layer };
    },

    destroy() {
      if (box) scene.primitives.remove(box);
      texture?.destroy();
      box = null;
      texture = null;
    },
  };
}
