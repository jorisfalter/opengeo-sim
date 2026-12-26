// The buildings that are not boxes.
//
// Everything else that stands on the ground is a footprint pulled up to its
// height, which is right for a street and wrong for the few things people
// know by their outline. Those are built one by one: this file puts them on
// the ground, lights them, and keeps the grey block the building data has in
// that place from being drawn as well. `?monuments=0` leaves them out.
import {
  Appearance, BoundingSphere, Cartesian3, Cartesian4, Cartographic, ComponentDatatype, Geometry, GeometryAttribute,
  GeometryInstance, JulianDate, Matrix4, Primitive, PrimitiveType, Transforms, sampleTerrainMostDetailed,
} from 'cesium';
import { buildEiffel, lightsAt } from './eiffel.js';

const M = 111320;
const DEG = Math.PI / 180;
const NEAR_M = 60000;

export const MONUMENTS = [{
  id: 'eiffel',
  lat: 48.85826, lon: 2.29450,
  // The sides face north-west and so on; the four feet are on the compass.
  turnDeg: 45,
  build: buildEiffel,
  // Where the ground is asked for, and how much of the building data it replaces.
  feetM: 53, clearM: 78,
}];

const VERTEX = `
in vec3 position3DHigh;
in vec3 position3DLow;
in vec3 normal;
in vec3 off;
in float kind;
in float batchId;
out vec3 v_normal;
out vec3 v_rel;
out float v_kind;
out float v_thin;
void main() {
  vec4 p = czm_computePosition();
  vec3 eye = (czm_modelViewRelativeToEye * p).xyz;
  // A beam narrower than a pixel flickers. It is kept one pixel wide and
  // drawn paler instead, so that far away the lattice becomes a tone.
  float half_ = length(off);
  float least = 0.62 * czm_metersPerPixel(vec4(eye, 1.0));
  float grown = half_ > 0.0 ? min(max(half_, least), half_ + 2.2) : 0.0;
  v_thin = half_ > 0.0 ? half_ / grown : 1.0;
  if (half_ > 0.0) p.xyz += off / half_ * grown;
  v_normal = normal;
  v_rel = p.xyz;
  v_kind = kind;
  gl_Position = czm_modelViewProjectionRelativeToEye * p;
}`;

const FRAGMENT = `
in vec3 v_normal;
in vec3 v_rel;
in float v_kind;
in float v_thin;
uniform vec3 u_foot;
uniform vec4 u_lit;     // daylight left, gold, glitter, seconds
float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
void main() {
  vec3 camera = czm_encodedCameraPositionMCHigh + czm_encodedCameraPositionMCLow;
  vec3 up = normalize(camera);
  vec3 sun = czm_inverseViewRotation * czm_lightDirectionEC;
  vec3 at = (czm_encodedCameraPositionMCHigh - u_foot) + czm_encodedCameraPositionMCLow + v_rel;
  float high = dot(at, up);
  float day = smoothstep(-0.05, 0.12, dot(sun, up));
  vec3 n = normalize(v_normal);
  // Three shades of the same brown, darkest at the foot, as it is painted.
  vec3 iron = vec3(0.50, 0.415, 0.32) * (0.90 + 0.22 * smoothstep(0.0, 280.0, high));
  vec3 base = v_kind < 0.5 ? iron : (v_kind < 1.5 ? iron * 0.92 : vec3(0.62, 0.58, 0.51));
  float lit = 0.58 + 0.62 * max(dot(n, sun), 0.0) * day + 0.10 * abs(dot(n, up));
  vec3 colour = base * lit * u_lit.x;
  // A thinned beam lets some of the sky behind it through.
  colour = mix(colour * 1.05 + 0.05 * u_lit.x, colour, clamp(v_thin * 1.4, 0.0, 1.0));
  if (v_kind < 1.5) {
    // The lamps stand inside and shine up, so the inside and the underside
    // of everything is brightest.
    vec3 out_ = at - up * high;
    float inward = 0.5 - 0.5 * dot(n, normalize(out_ + up * 0.001));
    float gold = 0.42 + 0.45 * inward + 0.22 * max(-dot(n, up), 0.0);
    colour += u_lit.y * gold * vec3(1.0, 0.60, 0.20);
    vec3 cell = floor(at / 3.0);
    float flash = step(0.965, hash(cell + floor(u_lit.w * 9.0 + hash(cell) * 9.0)));
    colour += u_lit.z * flash * vec3(1.0, 0.97, 0.90);
  }
  // The tip carries a white lamp by night.
  colour += step(326.0, high) * (1.0 - u_lit.x) * vec3(1.0);
  out_FragColor = vec4(colour, 1.0);
}`;

/** The mesh in earth coordinates, standing on `groundM`. */
export function standing(monument, mesh, groundM) {
  const frame = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(monument.lon, monument.lat, groundM));
  const [c, s] = [Math.cos(monument.turnDeg * DEG), Math.sin(monument.turnDeg * DEG)];
  const turn = (from, Into, how) => {
    const out = new Into(from.length);
    const v = new Cartesian3();
    for (let i = 0; i < from.length; i += 3) {
      Cartesian3.fromElements(from[i] * c - from[i + 1] * s, from[i] * s + from[i + 1] * c, from[i + 2], v);
      how(frame, v, v);
      out[i] = v.x; out[i + 1] = v.y; out[i + 2] = v.z;
    }
    return out;
  };
  return {
    foot: Matrix4.getTranslation(frame, new Cartesian3()),
    position: turn(mesh.axis, Float64Array, Matrix4.multiplyByPoint),
    off: turn(mesh.off, Float32Array, Matrix4.multiplyByPointAsVector),
    normal: turn(mesh.normal, Float32Array, Matrix4.multiplyByPointAsVector),
  };
}

export function createMonuments(viewer) {
  const { scene } = viewer;
  const up = new Map(); // id -> { primitive, uniforms } or null while it is being made
  const retry = new Map();
  let enabled = true;

  async function raise(monument) {
    const feet = [0, 90, 180, 270].map((deg) => {
      const reach = monument.feetM * Math.SQRT2;
      return Cartographic.fromDegrees(
        monument.lon + (Math.sin(deg * DEG) * reach) / (M * Math.cos(monument.lat * DEG)),
        monument.lat + (Math.cos(deg * DEG) * reach) / M,
      );
    });
    await sampleTerrainMostDetailed(viewer.terrainProvider, feet);
    const heights = feet.map((p) => p.height).filter(Number.isFinite).sort((a, b) => a - b);
    if (heights.length < 3) throw new Error('no ground under it');
    const mesh = monument.build();
    // The middle of the lower ones: the terrain model has seen the tower too.
    const set = standing(monument, mesh, (heights[0] + heights[1]) / 2);
    const attribute = (values, componentDatatype, componentsPerAttribute) =>
      new GeometryAttribute({ values, componentDatatype, componentsPerAttribute });
    const uniforms = { u_foot: set.foot, u_lit: new Cartesian4(1, 0, 0, 0) };
    const appearance = new Appearance({
      translucent: false, closed: false, vertexShaderSource: VERTEX, fragmentShaderSource: FRAGMENT,
      renderState: { depthTest: { enabled: true }, depthMask: true, cull: { enabled: false } },
    });
    appearance.uniforms = uniforms;
    const primitive = scene.primitives.add(new Primitive({
      geometryInstances: new GeometryInstance({
        id: monument.id,
        geometry: new Geometry({
          attributes: {
            position: attribute(set.position, ComponentDatatype.DOUBLE, 3),
            normal: attribute(set.normal, ComponentDatatype.FLOAT, 3),
            off: attribute(set.off, ComponentDatatype.FLOAT, 3),
            kind: attribute(new Float32Array(mesh.kind), ComponentDatatype.FLOAT, 1),
          },
          indices: new Uint32Array(mesh.index),
          primitiveType: PrimitiveType.TRIANGLES,
          boundingSphere: BoundingSphere.fromVertices(set.position),
        }),
      }),
      appearance, asynchronous: false, allowPicking: false, compressVertices: false,
    }));
    primitive.show = enabled;
    return { primitive, uniforms, groundM: heights[0] };
  }

  return {
    /** The patches the building data leaves to this file, [south, west, north, east]. */
    get boxes() {
      if (!enabled) return [];
      return MONUMENTS.map(({ lat, lon, clearM }) => {
        const [dLat, dLon] = [clearM / M, clearM / (M * Math.cos(lat * DEG))];
        return [lat - dLat, lon - dLon, lat + dLat, lon + dLon];
      });
    },
    get state() {
      return { enabled, up: [...up].filter(([, m]) => m).map(([id, m]) => ({ id, groundM: m.groundM, lit: Cartesian4.pack(m.uniforms.u_lit, []) })) };
    },
    toggle(on) {
      enabled = on ?? !enabled;
      for (const made of up.values()) if (made) made.primitive.show = enabled;
      return enabled;
    },
    /** Every frame; it only does something when one comes into reach. */
    update(lat, lon, night = 0, under = 0) {
      if (!enabled) return;
      for (const monument of MONUMENTS) {
        const away = Math.hypot((lat - monument.lat) * M, (lon - monument.lon) * M * Math.cos(monument.lat * DEG));
        const made = up.get(monument.id);
        if (made) {
          if (away > NEAR_M * 1.3) { scene.primitives.remove(made.primitive); up.delete(monument.id); continue; }
          const { glow, sparkle } = lightsAt(JulianDate.toDate(viewer.clock.currentTime), night);
          const lit = made.uniforms.u_lit;
          lit.x = (1 - 0.94 * night) * (1 - 0.22 * under);
          lit.y = glow; lit.z = sparkle; lit.w = (performance.now() / 1000) % 1000;
        } else if (made === undefined && away < NEAR_M && (retry.get(monument.id) ?? 0) < performance.now()) {
          up.set(monument.id, null);
          raise(monument).then((done) => up.set(monument.id, done)).catch((error) => {
            console.warn('monument', monument.id, error);
            up.delete(monument.id);
            retry.set(monument.id, performance.now() + 20000);
          });
        }
      }
    },
  };
}
