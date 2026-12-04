// The concrete itself, drawn rather than photographed.
//
// What this is for is in paving.js, which holds the arithmetic. This half
// turns it into something Cesium draws, and the one decision that matters is
// how it meets the ground.
//
// Everything here is a **ground primitive**: a shape with no height of its
// own, draped onto whatever terrain is loaded, the way a shadow is. That is
// not a shortcut. The alternative is to give every polygon a height, and
// then this module and the aeroplane would each have their own opinion about
// where the surface is — and the wheels would sink into the apron or the
// aeroplane would taxi a hand's breadth above it. Draped, there is only one
// opinion: the terrain's. It is the same reason randomlander's camera sits
// on the terrain height under the threshold.
//
// The data is randomlander's `/api/paving?field=<icao>`, which is an
// Overpass query per aerodrome cached for a month on their disk. Measured:
// Lisbon 194 surfaces in 64 kB, Paris–Charles de Gaulle 875 in 324 kB.
//
// Colour rather than texture, for now. An orthophoto at a grazing angle is
// a smear; a flat grey is at least a flat grey with crisp edges and paint on
// it, which is most of what the eye wants at eye height. A surface's exact
// shade is jittered from its own id, because an apron built of a hundred
// identical slabs reads as paper and a real one never has one colour.
import { asset } from '../base.js';
import {
  Cartesian3,
  Color,
  ColorGeometryInstanceAttribute,
  GeometryInstance,
  GroundPrimitive,
  PerInstanceColorAppearance,
  PolygonGeometry,
  PolygonHierarchy,
} from 'cesium';

import {
  LAYERS,
  TAXI_LINE_M,
  frameAt,
  ribbon,
  runwayPaint,
  sortSurfaces,
  widthOf,
} from './paving.js';

// Measured off aerial photography rather than chosen: new asphalt is nearly
// black and goes grey with the sun, concrete is paler and bluer, and the
// rubber at a touchdown zone is darker than either.
const SHADES = {
  asphalt: '#3a3b3d',
  concrete: '#56565a',
  paved: '#424346',
  gravel: '#5d574e',
  grass: '#4a5a3a',
};
const DEFAULT_SHADE = {
  runway: '#343537',
  taxiway: '#3e3f42',
  taxilane: '#434449',
  apron: '#4d4e52',
  stopway: '#4a4237',
  blast_pad: '#4a4237',
};
const PAINT = Color.fromCssColorString('#e8e7e2');
const TAXI_PAINT = Color.fromCssColorString('#d8b23a');

// How much a surface may differ from its neighbours, as a fraction.
const JITTER = 0.09;

/** A number between -1 and 1 that is always the same for the same id. */
function wobble(id) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

function shadeOf(surface) {
  const base = SHADES[surface.surface] ?? DEFAULT_SHADE[surface.kind] ?? '#45464a';
  const colour = Color.fromCssColorString(base);
  const k = 1 + wobble(String(surface.id ?? '')) * JITTER;
  return new Color(
    Math.min(1, colour.red * k),
    Math.min(1, colour.green * k),
    Math.min(1, colour.blue * k),
    1,
  );
}

export function createPavement(viewer) {
  const scene = viewer.scene;
  let layers = [];
  let icao = null;
  let enabled = true;
  let loading = null;
  let retryAt = 0;
  let counts = { surfaces: 0, paint: 0 };

  const drop = () => {
    for (const layer of layers) scene.primitives.remove(layer);
    layers = [];
    counts = { surfaces: 0, paint: 0 };
  };

  /**
   * One Primitive per layer, and the layers added in the order they were
   * built in life.
   *
   * Not one primitive for everything: ground primitives are drawn into a
   * stencil and the last one to write a pixel owns it, so an apron and the
   * taxiway crossing it would fight for every pixel they share and the
   * winner would change with the camera. Separate primitives, added in
   * order, settle it the way the concrete settles it.
   */
  function layer(instances) {
    if (!instances.length) return null;
    const primitive = scene.primitives.add(new GroundPrimitive({
      geometryInstances: instances,
      appearance: new PerInstanceColorAppearance({ flat: true }),
      asynchronous: true,
    }));
    layers.push(primitive);
    primitive.show = enabled;
    return primitive;
  }

  function ringToPositions(ring, from) {
    const out = [];
    for (const xy of ring) {
      const [lat, lon] = from(xy);
      out.push(Cartesian3.fromDegrees(lon, lat));
    }
    return out;
  }

  function instance(positions, colour, holes = []) {
    return new GeometryInstance({
      geometry: new PolygonGeometry({
        polygonHierarchy: new PolygonHierarchy(
          positions,
          holes.map((hole) => new PolygonHierarchy(hole)),
        ),
        vertexFormat: PerInstanceColorAppearance.VERTEX_FORMAT,
      }),
      attributes: { color: ColorGeometryInstanceAttribute.fromColor(colour) },
    });
  }

  return {
    get enabled() {
      return enabled;
    },
    /** What is drawn, for the checks in scripts/. */
    get state() {
      return { icao, ...counts, layers: layers.length };
    },

    toggle(on) {
      enabled = on ?? !enabled;
      for (const primitive of layers) primitive.show = enabled;
      return enabled;
    },

    clear() {
      drop();
      icao = null;
    },

    /**
     * Lay one aerodrome's concrete.
     *
     * @param {object} data  randomlander's /api/paving payload, or null
     */
    set(data) {
      drop();
      icao = data?.icao ?? null;
      if (!data?.surfaces?.length) return this.state;
      const surfaces = sortSurfaces(data.surfaces);
      if (!surfaces.length) return this.state;
      // One frame for the whole aerodrome, taken at its own middle, so that
      // every surface is in the same metres.
      const [lat0, lon0] = surfaces[0].points[0];
      const { to, from } = frameAt(lat0, lon0);

      // White and yellow paint in separate primitives. In one, where the two
      // overlap (a taxiway line run onto the runway) the shadow volumes mixed
      // and half a threshold came out yellow, seen at LIRF 16L.
      const paint = [];
      const taxiPaint = [];
      for (const kind of LAYERS) {
        const batch = [];
        for (const surface of surfaces) {
          if (surface.kind !== kind) continue;
          const xy = surface.points.map(to);
          const colour = shadeOf(surface);
          if (surface.area) {
            // An outline is already a surface; it only has to be closed.
            const ring = xy.length > 2 && (xy[0][0] !== xy[xy.length - 1][0]
              || xy[0][1] !== xy[xy.length - 1][1]) ? xy : xy.slice(0, -1);
            if (ring.length < 3) continue;
            batch.push(instance(
              ringToPositions(ring, from),
              colour,
              (surface.holes ?? [])
                .map((hole) => ringToPositions(hole.map(to), from))
                .filter((hole) => hole.length >= 3),
            ));
          } else {
            const ring = ribbon(xy, widthOf(surface));
            if (ring.length < 3) continue;
            batch.push(instance(ringToPositions(ring, from), colour));
            if (kind === 'taxiway' || kind === 'taxilane') {
              const line = ribbon(xy, TAXI_LINE_M);
              if (line.length >= 3) {
                taxiPaint.push(instance(ringToPositions(line, from), TAXI_PAINT));
              }
            }
            if (kind === 'runway') {
              for (const mark of runwayPaint(xy, widthOf(surface), surface.ref)) {
                paint.push(instance(ringToPositions(mark, from), PAINT));
              }
            }
          }
          counts.surfaces += 1;
        }
        layer(batch);
      }
      counts.paint = paint.length + taxiPaint.length;
      // The paint goes on last, over everything, which is also the order a
      // painter uses; the runway's white over the taxiway's yellow.
      layer(taxiPaint);
      layer(paint);
      return this.state;
    },

    /**
     * Fetch and lay the field you are at, or clear when there is none.
     *
     * For consumers with their own source — randomlander serves the same
     * shape from its finder — `set` takes the parsed payload directly and
     * this can be left alone. Called every frame; it does nothing until the
     * field changes.
     *
     * @param {string|null} wanted
     */
    update(wanted) {
      if (!wanted) {
        if (icao) this.clear();
        return;
      }
      if (wanted === icao || loading || performance.now() < retryAt) return;
      const was = wanted;
      icao = wanted;
      loading = (async () => {
        try {
          const response = await fetch(asset(`fly/paving/${was}.json`));
          if (!response.ok) throw new Error(String(response.status));
          const data = await response.json();
          if (icao === was) this.set(data);
        } catch {
          // Most aerodromes have no file, and that is not a failure: it is a
          // field nobody has baked yet. Do not ask again every frame.
          if (icao === was) {
            icao = null;
            retryAt = performance.now() + 30000;
          }
        }
      })().finally(() => {
        loading = null;
      });
    },

    destroy() {
      drop();
    },
  };
}
