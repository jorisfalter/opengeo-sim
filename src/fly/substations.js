// Electrical substations round the aeroplane, anywhere on earth.
//
// Where they lie and what stands in them comes from substationtiles.js; this
// is the Cesium side. The steel is a mesh a cell, raised and lit as the tanks
// are (tanks.js) and with their bounds. Under it lies the yard's gravel,
// draped on the terrain as the car parks' asphalt is (parkedcars.js), but
// only where the ground is the 10 m satellite picture: a national photograph
// has the yard in it.
// `?substations=0` leaves them out. `__fly.substations.state()` says what stands.
import {
  Cartesian3, Color, ColorGeometryInstanceAttribute, GeometryInstance, GroundPrimitive, PerInstanceColorAppearance,
  PolygonGeometry, PolygonHierarchy,
} from 'cesium';
import { dimmed } from './concrete.js';
import { GRAVEL, yardMesh } from './substationtiles.js';
import { createStanding } from './tanks.js';

const GROUND = new Color(...GRAVEL);

/**
 * @param {object} viewer
 * @param {object} options
 * @param {{load: Function}} options.loader  pylons.js' `pylonSource`, which the pylons share
 * @param {Promise<unknown>} [options.ready]  the towns go first
 * @param {(lat: number, lon: number) => boolean} [options.photographed]  where the ground is a sharp photograph
 */
export function createSubstations(viewer, { loader, ready, photographed = () => false }) {
  const paved = new Set(); // the cells that have gravel
  let shade = 1; // the light on the ground, in twentieths
  const scene = () => (viewer.isDestroyed?.() ? null : viewer.scene);

  const standing = createStanding(viewer, {
    loader, ready,
    ask: { substations: true },
    feetOf: (s) => s.yard.feet,
    meshOf: (s) => yardMesh(s.yard, s.lift),
    tally: (list) => ({
      substations: list.length,
      gantries: list.reduce((sum, s) => sum + s.yard.legs.length, 0),
      transformers: list.reduce((sum, s) => sum + s.yard.blocks.filter((b) => b[5] === 1).length, 0),
    }),
    caps: [60, 25],
    built(cell, list) {
      const bare = list.filter((s) => !photographed(s.lat, s.lon));
      if (!bare.length || !scene()) return;
      cell.gravel = scene().primitives.add(new GroundPrimitive({
        geometryInstances: bare.map((s, i) => new GeometryInstance({
          id: i,
          geometry: new PolygonGeometry({
            polygonHierarchy: new PolygonHierarchy(Cartesian3.fromDegreesArray(s.ring)),
            vertexFormat: PerInstanceColorAppearance.VERTEX_FORMAT,
          }),
          attributes: { color: ColorGeometryInstanceAttribute.fromColor(dimmed(GROUND, shade)) },
        })),
        appearance: new PerInstanceColorAppearance({ flat: true }), allowPicking: false,
      }));
      cell.yards = bare.length;
      cell.shade = shade;
      paved.add(cell);
    },
    dropped(cell) {
      if (cell.gravel) scene()?.primitives.remove(cell.gravel);
      cell.gravel = null;
      paved.delete(cell);
    },
  });

  return {
    ...standing,
    /**
     * Every frame.
     *
     * @param {{lat: number, lon: number, agl?: number}} me
     * @param {{night?: number, light?: number}} o  as tanks.js
     */
    update(me, o = {}) {
      standing.update(me, o);
      // The gravel follows the photograph round it into the dark.
      shade = Math.round((o.light ?? 1) * 20) / 20;
      for (const cell of paved) {
        if (cell.shade === shade || !cell.gravel.ready) continue;
        for (let i = 0; i < cell.yards; i += 1) {
          const attributes = cell.gravel.getGeometryInstanceAttributes(i);
          if (attributes) attributes.color = ColorGeometryInstanceAttribute.toValue(dimmed(GROUND, shade));
        }
        cell.shade = shade;
      }
    },
    state: () => ({ ...standing.state(), gravel: [...paved].reduce((sum, cell) => sum + cell.yards, 0) }),
  };
}
