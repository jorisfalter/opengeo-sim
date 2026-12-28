// The control towers of the airports round you, drawn.
//
// controltower.js has where they stand and what they look like; this file
// stands them on the ground. One mesh and one draw call a field, some 300
// corners a tower. `?towers=0` leaves them out, and `__fly.controlTowers.state`
// says what stands.
import {
  Appearance, BoundingSphere, Cartesian2, Cartesian3, Cartographic, ComponentDatatype, Geometry, GeometryAttribute,
  GeometryInstance, Matrix4, Primitive, PrimitiveType, Transforms, sampleTerrainMostDetailed,
} from 'cesium';
import { asset, fetchData } from '../base.js';
import { airportsReady, nearestAirports } from './airports.js';
import { createTowerGround, floorFor, longestOf, seedOf, towerMesh } from './controltower.js';

// A tower of 40 m is some four pixels at ten kilometres.
const NEAR_KM = 12;
const HIGH_M = 3000;
const LOOK = 24; // the fields looked at; round a city most have no tower
const FIELDS = 5;
const E5 = 1e5;

const VERTEX = `
in vec3 position3DHigh;
in vec3 position3DLow;
in vec3 face;    // the way it faces; for a lamp, the way it swells
in vec3 look;    // part, shade, and how far across its face
in float batchId;
out vec3 v_face;
out vec3 v_look;
void main() {
  vec4 p = czm_computePosition();
  if (look.x > 1.5) {
    // Never less than a pixel or so, or it is not a light far off.
    vec3 eye = (czm_modelViewRelativeToEye * p).xyz;
    p.xyz += face * clamp(1.2 * czm_metersPerPixel(vec4(eye, 1.0)), 0.3, 12.0);
  }
  v_face = face;
  v_look = look;
  gl_Position = czm_modelViewProjectionRelativeToEye * p;
}`;

const FRAGMENT = `
in vec3 v_face;
in vec3 v_look;
uniform vec2 u_light;   // what is left of the day, and the night
void main() {
  if (v_look.x > 1.5) {
    if (u_light.y < 0.05) discard;
    out_FragColor = vec4(vec3(1.0, 0.10, 0.06) * u_light.y, 1.0);
    return;
  }
  vec3 up = normalize(czm_encodedCameraPositionMCHigh + czm_encodedCameraPositionMCLow);
  vec3 sun = czm_inverseViewRotation * czm_lightDirectionEC;
  vec3 n = normalize(v_face);
  // The same sun as on the buildings (facade.js).
  float lit = 0.62 + 0.52 * max(dot(n, sun), 0.0) * smoothstep(-0.05, 0.12, dot(sun, up)) + 0.10 * abs(dot(n, up));
  vec3 wall = vec3(1.0, 0.98, 0.94) * v_look.y;
  vec3 paint = wall * lit * u_light.x + wall * 0.05 * u_light.y;
  if (v_look.x > 0.5) {
    // A post at every corner, one pane between two; far off only the glass.
    float wide = max(fwidth(v_look.z), 1e-4);
    float post = 1.0 - smoothstep(0.03, 0.03 + wide, min(v_look.z, 1.0 - v_look.z));
    vec3 glass = mix(vec3(0.05, 0.09, 0.10), vec3(0.30, 0.40, 0.46), 0.5 + 0.5 * dot(n, sun));
    // They work in the dark up there: dimmed, not lit like an office.
    glass = glass * u_light.x + vec3(0.16, 0.15, 0.10) * u_light.y;
    paint = mix(glass, vec3(0.5) * lit * u_light.x, post * (1.0 - smoothstep(0.1, 0.5, wide)));
  }
  out_FragColor = vec4(paint, 1.0);
}`;

/** The towers of one field, `feet` being where they stand, earth-fixed. */
function meshOf(feet, floors, ident) {
  const [position, face, look, index] = [[], [], [], []];
  feet.forEach((foot, i) => {
    const frame = Transforms.eastNorthUpToFixedFrame(foot);
    const mesh = towerMesh(floors[i], seedOf(ident, i));
    const first = position.length / 3;
    const at = new Cartesian3();
    for (let k = 0; k < mesh.position.length; k += 3) {
      Matrix4.multiplyByPoint(frame, Cartesian3.fromArray(mesh.position, k, at), at);
      position.push(at.x, at.y, at.z);
      Matrix4.multiplyByPointAsVector(frame, Cartesian3.fromArray(mesh.normal, k, at), at);
      face.push(at.x, at.y, at.z);
    }
    for (const value of mesh.look) look.push(value);
    for (const k of mesh.index) index.push(first + k);
  });
  return { position: new Float64Array(position), face: new Float32Array(face), look: new Float32Array(look), index: new Uint16Array(index) };
}

export function createControlTowers(viewer, terrain) {
  const { scene } = viewer;
  const up = new Map(); // ident -> { primitive, feet, floors, busy, done, retryAt, failed }
  const placeOf = createTowerGround();
  const light = new Cartesian2(1, 0);
  let enabled = true;
  let known = null; // the baked file; a field in it with nothing listed is placed by the rule
  let asked = false;
  let lookAt = 0;

  const drop = (entry) => { if (entry.primitive) scene.primitives.remove(entry.primitive); };
  const clear = () => {
    for (const entry of up.values()) drop(entry);
    up.clear();
    lookAt = 0;
  };

  async function raise(field, entry) {
    const listed = known[field.ident];
    const spots = [];
    for (let i = 0; i < listed.length; i += 3) spots.push([listed[i] / E5, listed[i + 1] / E5, listed[i + 2]]);
    if (!spots.length) {
      const place = await placeOf(field);
      if (place) spots.push([...place, 0]);
    }
    if (!spots.length) return;
    const probes = spots.map(([lat, lon]) => Cartographic.fromDegrees(lon, lat));
    await sampleTerrainMostDetailed(terrain, probes);
    if (probes.some((p) => !Number.isFinite(p.height))) throw new Error('no ground under a tower');
    // Flown out of reach, or switched off, while that was asked for.
    if (up.get(field.ident) !== entry) return;
    entry.feet = probes.map((p) => Cartographic.toCartesian(p));
    entry.floors = spots.map(([, , floor]) => floor || floorFor(longestOf(field)));
    const mesh = meshOf(entry.feet, entry.floors, field.ident);
    const appearance = new Appearance({
      translucent: false, closed: false, vertexShaderSource: VERTEX, fragmentShaderSource: FRAGMENT,
      renderState: { depthTest: { enabled: true }, depthMask: true, cull: { enabled: false } },
    });
    appearance.uniforms = { u_light: light };
    const attribute = (values, componentsPerAttribute, componentDatatype = ComponentDatatype.FLOAT) =>
      new GeometryAttribute({ values, componentsPerAttribute, componentDatatype });
    entry.primitive = scene.primitives.add(new Primitive({
      geometryInstances: new GeometryInstance({
        geometry: new Geometry({
          attributes: {
            position: attribute(mesh.position, 3, ComponentDatatype.DOUBLE),
            face: attribute(mesh.face, 3), look: attribute(mesh.look, 3),
          },
          indices: mesh.index,
          primitiveType: PrimitiveType.TRIANGLES,
          boundingSphere: BoundingSphere.fromVertices(mesh.position),
        }),
      }),
      appearance, asynchronous: false, allowPicking: false, compressVertices: false,
    }));
  }

  /** See that a field has its towers. */
  function stand(field, now) {
    let entry = up.get(field.ident);
    if (!entry) { entry = { primitive: null, feet: [], floors: [], busy: false, done: false, retryAt: 0, failed: 0 }; up.set(field.ident, entry); }
    if (entry.done || entry.busy || now < entry.retryAt) return;
    entry.busy = true;
    raise(field, entry).then(() => { entry.done = true; }, () => {
      entry.retryAt = performance.now() + Math.min(300000, 5000 * 2 ** entry.failed);
      entry.failed += 1;
    }).finally(() => { entry.busy = false; });
  }

  return {
    toggle(on) {
      enabled = on ?? !enabled;
      if (!enabled) clear();
      return enabled;
    },
    get enabled() { return enabled; },

    /** What stands where, for the checks in scripts/. */
    get state() {
      return {
        known: known ? Object.keys(known).length : null,
        fields: [...up].filter(([, entry]) => entry.primitive).map(([ident, { feet, floors, primitive }]) => ({
          ident, feet, floors, ready: primitive.ready, mapped: known[ident].length > 0,
        })),
      };
    },

    /**
     * Every frame.
     *
     * @param {{lat: number, lon: number, agl?: number}} me
     * @param {{night?: number, light?: number}} o  0 to 1, and what is left of the photograph's own light
     */
    update(me, { night = 0, light: day = 1 } = {}) {
      if (!enabled || !airportsReady()) return;
      light.x = day;
      light.y = night;
      const now = performance.now();
      if (now < lookAt) return;
      lookAt = now + 1000;
      const near = (me.agl ?? 0) < HIGH_M ? nearestAirports(me.lat, me.lon, LOOK, NEAR_KM) : [];
      if (near.length && !asked) {
        asked = true;
        // fetchData has tried four times by then; the next minute it may do.
        fetchData(asset('airports/controltowers.json')).then((data) => { known = data?.fields ?? {}; })
          .catch(() => { setTimeout(() => { asked = false; }, 60000); });
      }
      if (!known) return;
      const wanted = near.filter((field) => known[field.ident]).slice(0, FIELDS);
      for (const [ident, entry] of up) {
        if (wanted.some((field) => field.ident === ident)) continue;
        drop(entry);
        up.delete(ident);
      }
      for (const field of wanted) stand(field, now);
    },
  };
}
