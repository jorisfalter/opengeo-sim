// The roofs of roofs.js, as one thing to draw.
//
// All the roofs of a tile or a town are one Geometry with the colour on each
// corner, so they are one draw call more and not one a house. They are not
// instances of the walls' primitive, because Cesium builds that on a worker
// that only takes its own shapes.
import {
  BoundingSphere,
  Cartesian3,
  Color,
  ComponentDatatype,
  Geometry,
  GeometryAttribute,
  GeometryInstance,
  Matrix4,
  Primitive,
  PrimitiveType,
  Transforms,
} from 'cesium';
import { READ_ALPHA } from './facade.js';

// `?slopes=0` gives every building its flat top back, to compare with.
export const SLOPED = new URLSearchParams(globalThis.location?.search ?? '').get('slopes') !== '0';
// This many houses to a primitive: Cesium takes one in on the main thread,
// and the two thousand of a tile at once would be a stutter.
export const ROOFS_AT_ONCE = 400;

// What lies on a house whose roof nobody could read off a photograph: clay,
// weathered clay, slate, shingle. The walls' palette is renders, and a town
// under those is a town under dust sheets.
const COVERINGS = ['#7d5243', '#6f5a4e', '#5d5b5a', '#865f4c', '#67605a', '#74655a']
  .map((css) => Color.fromCssColorString(css).withAlpha(READ_ALPHA));

/**
 * @param {{cap: object, ground: number, colour: Color}[]} houses  `cap` from
 *   roofOf, the height of the ground above the ellipsoid, and the colour the
 *   walls have
 * @returns {Geometry|null}
 */
export function roofGeometry(houses) {
  let corners = 0;
  for (const { cap } of houses) corners += cap.xyz.length / 3;
  if (!corners) return null;
  const position = new Float64Array(corners * 3);
  const normal = new Float32Array(corners * 3);
  const color = new Uint8Array(corners * 4);
  const at = new Cartesian3();
  const frame = new Matrix4();
  let n = 0;
  for (const { cap, ground, colour } of houses) {
    Cartesian3.fromDegrees(cap.lon, cap.lat, ground + cap.eave, undefined, at);
    const m = Transforms.eastNorthUpToFixedFrame(at, undefined, frame);
    // A roof read off the photograph is the colour it was read as.
    const cover = colour.alpha < 1 ? colour : COVERINGS[Math.floor(Math.abs(cap.lat * 7919 + cap.lon * 104729) * 100) % COVERINGS.length];
    const p = cap.xyz;
    for (let t = 0; t < p.length; t += 9) {
      const ux = p[t + 3] - p[t]; const uy = p[t + 4] - p[t + 1]; const uz = p[t + 5] - p[t + 2];
      const vx = p[t + 6] - p[t]; const vy = p[t + 7] - p[t + 1]; const vz = p[t + 8] - p[t + 2];
      const x = uy * vz - uz * vy; const y = uz * vx - ux * vz; const z = ux * vy - uy * vx;
      const len = Math.hypot(x, y, z) || 1;
      const c = t / 9 < cap.slopes ? cover : colour;
      for (let k = t; k < t + 9; k += 3, n += 1) {
        for (let i = 0; i < 3; i += 1) {
          position[n * 3 + i] = m[i] * p[k] + m[4 + i] * p[k + 1] + m[8 + i] * p[k + 2] + m[12 + i];
          normal[n * 3 + i] = (m[i] * x + m[4 + i] * y + m[8 + i] * z) / len;
        }
        color[n * 4] = Color.floatToByte(c.red);
        color[n * 4 + 1] = Color.floatToByte(c.green);
        color[n * 4 + 2] = Color.floatToByte(c.blue);
        color[n * 4 + 3] = Color.floatToByte(c.alpha);
      }
    }
  }
  const attribute = (componentDatatype, componentsPerAttribute, values, normalize = false) => new GeometryAttribute({
    componentDatatype, componentsPerAttribute, values, normalize,
  });
  return new Geometry({
    attributes: {
      position: attribute(ComponentDatatype.DOUBLE, 3, position),
      normal: attribute(ComponentDatatype.FLOAT, 3, normal),
      color: attribute(ComponentDatatype.UNSIGNED_BYTE, 4, color, true),
    },
    primitiveType: PrimitiveType.TRIANGLES,
    boundingSphere: BoundingSphere.fromVertices(position),
  });
}

/** The roofs as a primitive under the walls' own appearance, or null if there are none. */
export function roofPrimitive(houses, appearance, show = true) {
  const geometry = roofGeometry(houses);
  return geometry && new Primitive({
    geometryInstances: new GeometryInstance({ geometry }),
    appearance,
    asynchronous: false,
    allowPicking: false,
    compressVertices: false,
    show,
  });
}
