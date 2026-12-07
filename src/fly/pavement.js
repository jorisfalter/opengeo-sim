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
// Drawn rather than photographed: an orthophoto at a grazing angle is a
// smear, and a drawn surface has crisp edges and paint on it. What it did
// not have until now was any variation at all — see concrete.js, which
// gives it patches, slab joints, rubber and a dirty edge, procedurally.
//
// That is also why a surface's shade is no longer jittered from its own id.
// The jitter was there because an apron of a hundred identical slabs reads
// as paper; the shader now varies the surface *within* itself, at the scale
// a real apron varies, which is both nearer the truth and lets every surface
// of one material share one primitive.
import { asset } from '../base.js';
import {
  Cartesian2,
  Cartesian3,
  Color,
  ColorGeometryInstanceAttribute,
  GeometryInstance,
  GroundPrimitive,
  PerInstanceColorAppearance,
  PolygonGeometry,
  PolygonHierarchy,
} from 'cesium';
import { materialCount, pavedAppearance } from './concrete.js';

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

function shadeOf(surface) {
  const base = SHADES[surface.surface] ?? DEFAULT_SHADE[surface.kind] ?? '#45464a';
  return Color.fromCssColorString(base);
}

// How much of a joint pattern a material has. Concrete is cast in bays and
// has them; asphalt is laid in passes and has the seams between those, which
// are fainter; grass and gravel have none.
const JOINTS = { concrete: 1, asphalt: 0.5, paved: 0.6, gravel: 0, grass: 0 };
const jointsFor = (surface) => JOINTS[surface.surface] ?? (surface.kind === 'runway' ? 0.5 : 0.3);

// The spacing of the joints, along the strip and across it, in metres.
// Concrete is cast in bays and has both. Asphalt is laid in passes and has
// only the seam between passes, which runs along the strip. A taxiway gets
// neither: nothing here knows which way its pavement was laid, and a grid
// guessed north-up on a taxiway that curves is worse than a plain surface.
const BAYS = {
  concrete: [5.0, 4.5],
  asphalt: [0, 3.9],
  paved: [0, 4.2],
};
const baysFor = (surface) => {
  if (surface.kind === 'taxiway' || surface.kind === 'taxilane') return [0, 0];
  const bay = BAYS[surface.surface];
  if (bay) return bay;
  return surface.kind === 'runway' ? [0, 3.9] : [6.0, 6.0];
};

/** The bounding box of a set of local-metre points, as Cesium spreads st over it. */
function extentOf(points) {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return new Cartesian2(maxX - minX, maxY - minY);
}

/**
 * The axis of a runway, from the pavement itself.
 *
 * The two points furthest apart in the whole of one runway's centreline — all
 * its pieces together, because OpenStreetMap splits a runway wherever a
 * taxiway meets it and each piece on its own would lay its rubber at its own
 * ends. n is a few dozen, so the pair is found by looking at all of them.
 *
 * What this cannot see is a displaced threshold: it finds the ends of the
 * asphalt, and at a field with four hundred metres of displacement the paint
 * is somewhere else. The index knows those numbers and this module does not
 * take the index, by design — it draws randomlander's payload as well as
 * ours. Worth revisiting; wrong by less than the length of the touchdown
 * zone it is placing.
 */
function axisOf(points) {
  let best = 0;
  let from = points[0];
  let to = points[0];
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      const dx = points[j][0] - points[i][0];
      const dy = points[j][1] - points[i][1];
      const d = dx * dx + dy * dy;
      if (d > best) { best = d; from = points[i]; to = points[j]; }
    }
  }
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  return { headingDeg: (Math.atan2(dx, dy) * 180) / Math.PI, lengthM: Math.hypot(dx, dy) };
}

export function createPavement(viewer) {
  const scene = viewer.scene;
  let layers = [];
  let icao = null;
  let enabled = true;
  // How much of the procedural surface is drawn: 1 is everything, 0 the flat
  // colour this module used to have. A dial rather than a switch, because
  // randomlander's tablets want it down and not off.
  let detail = 1;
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
  function layer(instances, appearance) {
    if (!instances.length) return null;
    const primitive = scene.primitives.add(new GroundPrimitive({
      geometryInstances: instances,
      // A material rather than the per-instance colour, because the colour
      // is now the *start* of the surface rather than all of it. Paint keeps
      // the per-instance colour: a stripe is a stripe, and white concrete
      // with rubber smeared over it is not white.
      appearance: appearance ?? new PerInstanceColorAppearance({ flat: true }),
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
      return { icao, ...counts, layers: layers.length, detail, shaders: materialCount() };
    },

    toggle(on) {
      enabled = on ?? !enabled;
      for (const primitive of layers) primitive.show = enabled;
      return enabled;
    },

    /**
     * How much of the surface detail to draw, 0 to 1.
     *
     * Takes effect at the next aerodrome rather than this one: the amount is
     * a uniform on a shared material, and the materials this field is using
     * are the ones it was built with. That is enough for the thing it is for
     * — a light device deciding once what it can afford.
     */
    quality(amount) {
      detail = Math.max(0, Math.min(1, Number(amount)));
      return detail;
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
        // One primitive per runway and one per material, rather than one per
        // kind. A runway needs its own because the shader has to know which
        // way the strip runs; the rest are grouped by what they are made of,
        // which is the only thing the shader asks of them.
        const buckets = new Map();
        const bucketFor = (surface) => {
          const key = surface.kind === 'runway' && !surface.area && surface.ref
            ? `runway:${surface.ref}`
            : `material:${kind}:${surface.surface ?? 'default'}`;
          if (!buckets.has(key)) {
            buckets.set(key, {
              key,
              index: [...buckets.values()].filter((b) => b.runway).length,
              runway: key.startsWith('runway:'),
              colour: shadeOf(surface),
              joints: jointsFor(surface),
              bays: baysFor(surface),
              width: widthOf(surface),
              batch: [],
              points: [],
            });
          }
          return buckets.get(key);
        };
        for (const surface of surfaces) {
          if (surface.kind !== kind) continue;
          const xy = surface.points.map(to);
          const bucket = bucketFor(surface);
          const batch = bucket.batch;
          bucket.points.push(...xy);
          const colour = bucket.colour;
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
        for (const bucket of buckets.values()) {
          if (!bucket.batch.length) continue;
          // The ribbon is `width` wide, so its points stand half a width out
          // from the centreline on both sides; the extent has to cover that
          // or the shader's metres are short by a width.
          const pad = bucket.width / 2;
          const extent = extentOf(bucket.points);
          extent.x += pad * 2;
          extent.y += pad * 2;
          const axis = bucket.runway ? axisOf(bucket.points) : null;
          layer(bucket.batch, pavedAppearance({
            // The slot is what decides which shader this is, so it names the
            // kind of surface and never the aerodrome: a runway is "runway 0"
            // here and at the next field, and the programme is compiled once
            // for the whole session rather than once per landing.
            slot: bucket.runway ? `runway:${bucket.index}` : bucket.key,
            colour: bucket.colour,
            extentM: extent,
            headingDeg: axis ? axis.headingDeg : null,
            lengthM: axis ? axis.lengthM : 0,
            halfWidthM: bucket.runway ? pad : 0,
            joints: bucket.joints,
            bayM: new Cartesian2(bucket.bays[0], bucket.bays[1]),
            detail,
          }));
        }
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
