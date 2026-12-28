// The windsocks of the fields near you, drawn.
//
// windsock.js and windsockground.js decide where they stand, windsock.js how
// the cloth hangs; this file
// stands them on the ground and moves them. One mesh per field: the masts are
// still, and the cloth is a tube of eleven rings whose places are handed to
// the shader every frame, the same for every windsock of the field because
// they hang in the same wind.
import {
  Appearance, BoundingSphere, Cartesian2, Cartesian3, Cartographic, ComponentDatatype, Geometry, GeometryAttribute,
  GeometryInstance, Matrix4, Primitive, PrimitiveType, Transforms, sampleTerrainMostDetailed,
} from 'cesium';
import { asset, fetchData } from '../base.js';
import { airportsReady, nearestAirports } from './airports.js';
import { createSockGround } from './windsockground.js';
import { BANDS, JOINTS, MAST_M, MOUTH_M, TAIL_M, clothWind, hang, socksFor } from './windsock.js';

const DEG = Math.PI / 180;
// The cloth is a pixel at some three kilometres.
const NEAR_KM = 6;
const HIGH_M = 1500;
const FIELDS = 4;
const SIDES = 10;
const MAST_R = 0.07;
const E5 = 1e5;

const VERTEX = `
in vec3 position3DHigh;
in vec3 position3DLow;
in vec3 off;
in vec3 cloth;   // joint, and the place on its ring; joint -1 is the mast
in float band;
in float batchId;
uniform vec3 u_spine[${JOINTS}];
uniform vec3 u_lift[${JOINTS}];
uniform vec3 u_side;
out vec3 v_normal;
out float v_band;
void main() {
  vec4 p = czm_computePosition();
  if (cloth.x < 0.0) {
    // Seven centimetres of steel: kept most of a pixel wide, or it flickers.
    vec3 eye = (czm_modelViewRelativeToEye * p).xyz;
    float thick = length(off);
    v_normal = off / thick;
    p.xyz += v_normal * max(thick, min(0.45 * czm_metersPerPixel(vec4(eye, 1.0)), 0.5));
  } else {
    int joint = int(cloth.x + 0.5);
    vec3 round_ = u_side * cloth.y + u_lift[joint] * cloth.z;
    v_normal = normalize(round_);
    p.xyz += u_spine[joint] + round_;
  }
  v_band = band;
  gl_Position = czm_modelViewProjectionRelativeToEye * p;
}`;

const FRAGMENT = `
in vec3 v_normal;
in float v_band;
uniform vec2 u_light;   // what is left of the day, and the lamp on the mast
void main() {
  vec3 up = normalize(czm_encodedCameraPositionMCHigh + czm_encodedCameraPositionMCLow);
  vec3 sun = czm_inverseViewRotation * czm_lightDirectionEC;
  vec3 n = normalize(v_normal);
  vec3 paint = v_band < 0.0 ? vec3(0.80) : (mod(floor(v_band + 0.001), 2.0) < 0.5 ? vec3(1.0, 0.36, 0.05) : vec3(0.96));
  // Thin cloth: the sun on the far side of it shows through.
  float day = 0.62 + 0.30 * abs(dot(n, sun)) + 0.10 * dot(n, up);
  float lamp = v_band < 0.0 ? 0.25 : 0.55 + 0.25 * dot(n, up);
  out_FragColor = vec4(paint * (day * u_light.x + lamp * u_light.y), 1.0);
}`;

/** One field's windsocks as a mesh, `feet` being where they stand, earth-fixed. */
function meshOf(feet) {
  const [position, off, cloth, band, index] = [[], [], [], [], []];
  const vertex = (p, o, c, b) => {
    position.push(p.x, p.y, p.z); off.push(...o); cloth.push(...c); band.push(b);
  };
  const ring = (first, sides, joined) => {
    for (let k = 0; k < sides; k += 1) {
      const [a, b] = [first + k, first + ((k + 1) % sides)];
      index.push(a, b, joined + (b - first), a, joined + (b - first), joined + (a - first));
    }
  };
  for (const foot of feet) {
    const frame = Transforms.eastNorthUpToFixedFrame(foot);
    const at = (x, y, z, how) => how(frame, new Cartesian3(x, y, z), new Cartesian3());
    // A metre into the ground, because the ground drawn far off is coarser
    // than the ground that was measured.
    const [low, top] = [-1, MAST_M].map((z) => at(0, 0, z, Matrix4.multiplyByPoint));
    const first = position.length / 3;
    for (const end of [low, top]) {
      for (let k = 0; k < 6; k += 1) {
        const a = k * 60 * DEG;
        const o = at(Math.cos(a) * MAST_R, Math.sin(a) * MAST_R, 0, Matrix4.multiplyByPointAsVector);
        vertex(end, [o.x, o.y, o.z], [-1, 0, 0], -1);
      }
    }
    ring(first, 6, first + 6);
    // A ring of its own at both ends of every piece, so that a band's edge is
    // an edge and not a blend of two colours.
    for (let j = 0; j + 1 < JOINTS; j += 1) {
      const start = position.length / 3;
      for (const joint of [j, j + 1]) {
        const r = (MOUTH_M + ((TAIL_M - MOUTH_M) * joint) / (JOINTS - 1)) / 2;
        for (let k = 0; k < SIDES; k += 1) {
          const a = (k * 2 * Math.PI) / SIDES;
          vertex(top, [0, 0, 0], [joint, Math.cos(a) * r, Math.sin(a) * r], Math.floor((j * BANDS) / (JOINTS - 1)));
        }
      }
      ring(start, SIDES, start + SIDES);
    }
  }
  return { position: new Float64Array(position), off, cloth, band, index };
}

export function createWindsocks(viewer, terrain) {
  const { scene } = viewer;
  const up = new Map(); // ident -> { key, made, busy, retryAt }
  const groundOf = createSockGround();
  let enabled = true;
  let mapped = null; // the baked positions; {} when the file is not there
  let asked = false;
  let lookAt = 0;
  let near = [];

  const drop = (made) => { if (made) scene.primitives.remove(made.primitive); };
  const clear = () => {
    for (const entry of up.values()) drop(entry.made);
    up.clear();
    near = [];
    lookAt = 0;
  };

  async function raise(spots) {
    const probes = spots.map(([lat, lon]) => Cartographic.fromDegrees(lon, lat));
    await sampleTerrainMostDetailed(terrain, probes);
    const feet = probes.filter((p) => Number.isFinite(p.height)).map((p) => Cartographic.toCartesian(p));
    if (feet.length < probes.length) throw new Error('no ground under a windsock');
    const mesh = meshOf(feet);
    const joints = () => Array.from({ length: JOINTS }, () => new Cartesian3());
    const uniforms = {
      u_spine: joints(), u_lift: joints(), u_side: new Cartesian3(), u_light: new Cartesian2(1, 0),
    };
    const appearance = new Appearance({
      translucent: false, closed: false, vertexShaderSource: VERTEX, fragmentShaderSource: FRAGMENT,
      renderState: { depthTest: { enabled: true }, depthMask: true, cull: { enabled: false } },
    });
    appearance.uniforms = uniforms;
    const attribute = (values, componentsPerAttribute, componentDatatype = ComponentDatatype.FLOAT) =>
      new GeometryAttribute({
        values: componentDatatype === ComponentDatatype.FLOAT ? new Float32Array(values) : values,
        componentDatatype, componentsPerAttribute,
      });
    const around = BoundingSphere.fromVertices(mesh.position);
    around.radius += 5; // the cloth, which the shader puts there
    const primitive = new Primitive({
      geometryInstances: new GeometryInstance({
        geometry: new Geometry({
          attributes: {
            position: attribute(mesh.position, 3, ComponentDatatype.DOUBLE),
            off: attribute(mesh.off, 3), cloth: attribute(mesh.cloth, 3), band: attribute(mesh.band, 1),
          },
          indices: new Uint16Array(mesh.index),
          primitiveType: PrimitiveType.TRIANGLES,
          boundingSphere: around,
        }),
      }),
      appearance, asynchronous: false, allowPicking: false, compressVertices: false,
    });
    return { primitive, uniforms, frame: Transforms.eastNorthUpToFixedFrame(feet[0]), feet, wind: null };
  }

  const scratch = new Cartesian3();
  const turned = (frame, x, y, z, into) =>
    Matrix4.multiplyByPointAsVector(frame, Cartesian3.fromElements(x, y, z, scratch), into);

  /** Hang one field's cloth in the wind of this moment. */
  function blow(made, report, seconds) {
    const wind = clothWind(report, seconds);
    // Downwind, and to the right of that, as east and north.
    const to = (wind.from + 180) * DEG;
    const [e, n] = [Math.sin(to), Math.cos(to)];
    const { u_spine: spine, u_lift: lift, u_side: side } = made.uniforms;
    turned(made.frame, n, -e, 0, side);
    hang(wind.kt, seconds).forEach((joint, j) => {
      turned(made.frame, e * joint.out + n * joint.side, n * joint.out - e * joint.side, -joint.down, spine[j]);
      // Square to the cloth there; less of it where the air has gone out.
      const [s, c] = [Math.sin(joint.tilt) * joint.full, Math.cos(joint.tilt) * joint.full];
      turned(made.frame, e * s, n * s, c, lift[j]);
    });
    made.wind = wind;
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
        mapped: mapped ? Object.keys(mapped).length : null,
        fields: [...up].filter(([, entry]) => entry.made).map(([ident, { made }]) => ({
          ident, feet: made.feet, wind: made.wind, spine: made.uniforms.u_spine,
          light: [made.uniforms.u_light.x, made.uniforms.u_light.y],
        })),
      };
    },

    /**
     * Every frame.
     *
     * @param {{lat: number, lon: number, agl?: number}} me
     * @param {object} o
     * @param {(field: object) => object|null} o.report  the weather at a field
     * @param {number} o.seconds   the flight's clock, so a paused sock hangs still
     * @param {number} o.night     0 to 1
     * @param {number} o.light     what is left of the photograph's own light
     */
    update(me, { report, seconds, night = 0, light = 1 }) {
      if (!enabled || !airportsReady()) return;
      const now = performance.now();
      if (now >= lookAt) {
        lookAt = now + 1000;
        near = (me.agl ?? 0) < HIGH_M ? nearestAirports(me.lat, me.lon, FIELDS, NEAR_KM) : [];
        if (near.length && !asked) {
          asked = true;
          fetchData(asset('airports/windsocks.json')).then((data) => { mapped = data?.fields ?? {}; })
            // Without the file every field has them by the rule.
            .catch(() => { mapped = {}; });
        }
        for (const [ident, entry] of up) {
          if (near.some((field) => field.ident === ident)) continue;
          drop(entry.made);
          up.delete(ident);
        }
        if (mapped) for (const field of near) stand(field, now);
      }
      for (const field of near) {
        const made = up.get(field.ident)?.made;
        if (!made) continue;
        blow(made, report(field), seconds);
        made.uniforms.u_light.x = light;
        made.uniforms.u_light.y = field.runways.some((runway) => runway.lighted) ? night : 0;
      }
    },
  };

  /** See that a field has its windsocks, where they belong as of now. */
  function stand(field, now) {
    const known = mapped[field.ident];
    // The runways, because one can be moved onto its asphalt (field.js) while
    // you stand beside it, and the windsocks of the rule go with it.
    const key = known ? 'mapped' : field.runways.map((r) => [r.leLat, r.leLon, r.heLat, r.heLon, r.lengthFt].join()).join(';');
    let entry = up.get(field.ident);
    if (!entry) { entry = { key: null, made: null, busy: false, retryAt: 0, tries: 0, failed: 0 }; up.set(field.ident, entry); }
    if (entry.key === key || entry.busy || now < entry.retryAt) return;
    entry.busy = true;
    const raising = async () => {
      let spots;
      if (known) spots = Array.from({ length: known.length / 2 }, (_, i) => [known[i * 2] / E5, known[i * 2 + 1] / E5]);
      else {
        // The third time without an answer they stand by the rule alone.
        const taken = await groundOf(field).catch((error) => {
          entry.tries += 1;
          if (entry.tries < 3) throw error;
        });
        spots = socksFor(field, taken);
      }
      const made = spots.length ? await raise(spots) : null;
      // Flown out of reach, or switched off, while that was asked for.
      if (up.get(field.ident) !== entry) return;
      drop(entry.made);
      if (made) scene.primitives.add(made.primitive);
      entry.made = made;
      entry.key = key;
    };
    // Five seconds after the first failure, then twice as long each time: where
    // the terrain has a hole it has one the next time too.
    raising().then(() => { entry.failed = 0; }, () => {
      entry.retryAt = performance.now() + Math.min(300000, 5000 * 2 ** entry.failed);
      entry.failed += 1;
    }).finally(() => { entry.busy = false; });
  }
}
