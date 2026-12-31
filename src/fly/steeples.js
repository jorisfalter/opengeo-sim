// Church towers, domes and minarets, put in the world.
//
// Which ones and what they look like is in steepletiles.js. skyline.js reads
// them with its tall buildings and keeps them with the tile; this makes the
// mesh: one draw call a tile, a second where the map has a building in three
// dimensions, because the skyline draws that one itself from afar.
//
// `?steeples=0` leaves them out, to compare with.
import {
  BoundingSphere, Cartesian3, Cartographic, ComponentDatatype, Geometry, GeometryAttribute, GeometryInstance,
  Primitive, PrimitiveType, Transforms, sampleTerrain,
} from 'cesium';

export const STEEPLES = new URLSearchParams(globalThis.location?.search ?? '').get('steeples') !== '0';
// The terrain under each, as finely as tanks.js asks it: the skyline's own
// lattice is 500 m apart, and a church stands on the hill between.
const GROUND_LEVEL = 13;
const COARSE_LEVEL = 11;

/** The ground under each of them, as `ground`; one it cannot be had for is left out. */
export async function footSteeples(viewer, list) {
  const ask = async (some, level) => {
    const points = some.map((s) => Cartographic.fromDegrees(s.lon, s.lat));
    await sampleTerrain(viewer.terrainProvider, level, points);
    some.forEach((s, i) => { s.ground = points[i].height; });
  };
  await ask(list, GROUND_LEVEL).catch(() => {});
  const missing = list.filter((s) => !Number.isFinite(s.ground));
  if (missing.length) await ask(missing, COARSE_LEVEL).catch(() => {});
  return list.filter((s) => Number.isFinite(s.ground));
}

/** Those of a tile as one mesh, not yet shown, or null if there are none. */
export function steeplePrimitive(list, appearance) {
  const corners = list.reduce((sum, s) => sum + s.xyz.length / 3, 0);
  if (!corners) return null;
  const position = new Float64Array(corners * 3);
  const face = new Float32Array(corners * 3);
  const colour = new Float32Array(corners * 3);
  let n = 0;
  // Written out in numbers: an old city has six thousand triangles in a tile,
  // and this is between two frames.
  for (const { lat, lon, ground, xyz, rgb } of list) {
    const m = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(lon, lat, ground));
    for (let t = 0; t < xyz.length; t += 9) {
      const ux = xyz[t + 3] - xyz[t]; const uy = xyz[t + 4] - xyz[t + 1]; const uz = xyz[t + 5] - xyz[t + 2];
      const vx = xyz[t + 6] - xyz[t]; const vy = xyz[t + 7] - xyz[t + 1]; const vz = xyz[t + 8] - xyz[t + 2];
      const e = uy * vz - uz * vy; const f = uz * vx - ux * vz; const g = ux * vy - uy * vx;
      const size = Math.sqrt(e * e + f * f + g * g) || 1;
      for (let k = t; k < t + 9; k += 3, n += 3) {
        for (let i = 0; i < 3; i += 1) {
          position[n + i] = m[i] * xyz[k] + m[4 + i] * xyz[k + 1] + m[8 + i] * xyz[k + 2] + m[12 + i];
          face[n + i] = (m[i] * e + m[4 + i] * f + m[8 + i] * g) / size;
          colour[n + i] = rgb[t / 3 + i];
        }
      }
    }
  }
  const attribute = (values, componentDatatype) => new GeometryAttribute({ values, componentsPerAttribute: 3, componentDatatype });
  return new Primitive({
    geometryInstances: new GeometryInstance({
      geometry: new Geometry({
        attributes: {
          position: attribute(position, ComponentDatatype.DOUBLE),
          face: attribute(face, ComponentDatatype.FLOAT),
          colour: attribute(colour, ComponentDatatype.FLOAT),
        },
        primitiveType: PrimitiveType.TRIANGLES,
        boundingSphere: BoundingSphere.fromVertices(position),
      }),
    }),
    appearance, asynchronous: false, allowPicking: false, compressVertices: false, releaseGeometryInstances: true,
    show: false,
  });
}
