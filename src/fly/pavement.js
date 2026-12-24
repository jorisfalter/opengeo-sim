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
  Matrix4,
  Transforms,
  Color,
  ColorGeometryInstanceAttribute,
  GeometryInstance,
  GroundPrimitive,
  PerInstanceColorAppearance,
  PolygonGeometry,
  PolygonHierarchy,
} from 'cesium';
import { aimPavement, dropPavementPool, materialCount, pavedAppearance } from './concrete.js';

import {
  LAYERS,
  TAXI_LINE_M,
  baysFor,
  frameAt,
  jointsFor,
  ribbon,
  runwayPaint,
  shadeFor,
  sortSurfaces,
  widthOf,
} from './paving.js';

// The colours, the joint strengths and the bay spacings live in paving.js,
// with the rest of the arithmetic that needs no Cesium — so that the lookup
// which turns an OSM surface value into them can be tested without a
// browser. It has to be: `concrete:plates` missed all three tables at once
// and painted Delhi's runways as dark asphalt with no slab grid, and no
// screenshot test saw it.
const PAINT = Color.fromCssColorString('#e8e7e2');
const TAXI_PAINT = Color.fromCssColorString('#d8b23a');

const shadeOf = (surface) => Color.fromCssColorString(shadeFor(surface));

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
  return {
    headingDeg: (Math.atan2(dx, dy) * 180) / Math.PI,
    lengthM: Math.hypot(dx, dy),
    centre: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2],
  };
}

/** The baked file for a field, which is all this module fetched by itself. */
async function bakedOnly(icao, show) {
  const response = await fetch(asset(`fly/paving/${icao}.json`));
  if (!response.ok) throw new Error(String(response.status));
  show(await response.json());
}

/**
 * @param {object} viewer
 * @param {object} [options]
 * @param {Function} [options.source]  where a field's payload comes from; see update()
 */
export function createPavement(viewer, { source = null } = {}) {
  const scene = viewer.scene;
  let layers = [];
  let icao = null;
  let enabled = true;
  // How much of the procedural surface is drawn: 1 is everything, 0 the flat
  // colour this module used to have. A dial rather than a switch, because
  // randomlander's tablets want it down and not off.
  let detail = 1;
  // Which materials are in use and what each one is pointed at. The shader
  // works from the camera — that is how it gets metres right whatever is
  // batched together — so both numbers have to be rewritten every frame, in
  // double precision, before they are handed over small.
  let aimed = [];
  let retryAt = 0;
  // The field that last came back empty: only that one waits before it is
  // asked again, not the next field along.
  let retryFor = null;
  let counts = { surfaces: 0, paint: 0, drawn: 0 };
  // Where the payload came from, when the source says: baked, shelf,
  // network, or index for the drawn runway alone.
  let origin = null;

  const drop = () => {
    for (const layer of layers) scene.primitives.remove(layer);
    layers = [];
    aimed = [];
    counts = { surfaces: 0, paint: 0, drawn: 0 };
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
      return {
        icao,
        from: origin,
        ...counts,
        layers: layers.length,
        detail,
        shaders: materialCount(scene),
        // In the order they were handed to the scene, which is the order
        // they are stencilled in: a check that a runway's own shading is not
        // covered by the plain polygon over the same asphalt has to be able
        // to see this.
        slots: aimed.map((one) => one.slot),
      };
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
      origin = null;
    },

    /**
     * Lay one aerodrome's concrete.
     *
     * @param {object} data  randomlander's /api/paving payload, or null
     */
    set(data) {
      drop();
      icao = data?.icao ?? null;
      origin = data?.from ?? null;
      if (!data?.surfaces?.length) return this.state;
      aimed = [];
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
            // After the instance, never before: a ring that degenerates is
            // never drawn, and a surface that is not drawn must not be
            // allowed to decide where the runway's middle is. Found by
            // review.
            bucket.points.push(...xy);
          } else {
            const ring = ribbon(xy, widthOf(surface));
            if (ring.length < 3) continue;
            batch.push(instance(ringToPositions(ring, from), colour));
            bucket.points.push(...xy);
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
          if (surface.drawn) counts.drawn += 1;
        }
        // Runways last within their own kind, and that is not a detail.
        //
        // A runway that OpenStreetMap carries twice — a ref'd centreline and
        // an `area:aeroway=runway` polygon over the same asphalt — lands in
        // two buckets: the ribbon, which knows which way the strip runs and
        // draws the joints, the rubber and the dirt at the edge, and the
        // polygon, which is grouped by material and knows none of that. Both
        // are drawn, and a ground primitive is stencilled: the last one to
        // write a pixel owns it. In first-appearance order the plain polygon
        // won at EHAM on five of six runways and at LIRF on all three —
        // which is the field randomlander photographed. The patches still
        // showed, so the picture looked like it was working. Found by
        // review.
        const ordered = [...buckets.values()].sort(
          (a, b) => Number(a.runway) - Number(b.runway),
        );
        for (const bucket of ordered) {
          if (!bucket.batch.length) continue;
          // The slot is what decides which shader this is, so it names the
          // kind of surface and never the aerodrome: a runway is "runway 0"
          // here and at the next field, and the programme is compiled once
          // for the whole session rather than once per landing.
          const slot = bucket.runway ? `runway:${bucket.index}` : bucket.key;
          // A runway knows which way it runs; nothing else here does. The
          // axis is taken from the pavement's own points — all the pieces of
          // one runway together, because OpenStreetMap splits a runway
          // wherever a taxiway meets it.
          const axis = bucket.runway ? axisOf(bucket.points) : null;
          let centre = null;
          let along = null;
          let across = null;
          if (axis) {
            const [lat, lon] = from([axis.centre[0], axis.centre[1]]);
            centre = Cartesian3.fromDegrees(lon, lat);
            const enu = Transforms.eastNorthUpToFixedFrame(centre);
            const east = Cartesian3.normalize(
              Matrix4.getColumn(enu, 0, new Cartesian3()), new Cartesian3(),
            );
            const north = Cartesian3.normalize(
              Matrix4.getColumn(enu, 1, new Cartesian3()), new Cartesian3(),
            );
            const rad = (axis.headingDeg * Math.PI) / 180;
            along = Cartesian3.normalize(
              Cartesian3.add(
                Cartesian3.multiplyByScalar(east, Math.sin(rad), new Cartesian3()),
                Cartesian3.multiplyByScalar(north, Math.cos(rad), new Cartesian3()),
                new Cartesian3(),
              ),
              new Cartesian3(),
            );
            across = Cartesian3.normalize(
              Cartesian3.subtract(
                Cartesian3.multiplyByScalar(east, Math.cos(rad), new Cartesian3()),
                Cartesian3.multiplyByScalar(north, Math.sin(rad), new Cartesian3()),
                new Cartesian3(),
              ),
              new Cartesian3(),
            );
          }
          aimed.push({ slot, centre });
          layer(bucket.batch, pavedAppearance({
            scene,
            slot,
            colour: bucket.colour,
            alongWC: along,
            acrossWC: across,
            lengthM: axis ? axis.lengthM : 0,
            halfWidthM: axis ? bucket.width / 2 : 0,
            joints: axis ? bucket.joints : 0,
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
     * Point every material at the camera. Called once a frame, before the
     * scene is drawn, because the shader's metres are measured from there.
     */
    aim() {
      if (!aimed.length) return;
      const camera = scene.camera?.positionWC;
      if (!camera) return;
      for (const one of aimed) aimPavement(scene, one.slot, camera, one.centre);
    },

    /**
     * Fetch and lay the field you are at, or clear when there is none.
     *
     * For consumers with their own source — randomlander serves the same
     * shape from its finder — `set` takes the parsed payload directly and
     * this can be left alone. Called every frame; it does nothing until the
     * field changes.
     *
     * Where the payload comes from is `source`, given to createPavement:
     * `(icao, show, context) => Promise`, which may call `show(payload)` more
     * than once — a drawn runway at once, then OpenStreetMap's when it
     * arrives. Without one it is the baked file and nothing else, which is
     * what this module always did. `context` is passed through untouched.
     *
     * @param {string|null} wanted
     * @param {*} [context]
     */
    update(wanted, context) {
      if (!wanted) {
        if (icao) this.clear();
        return;
      }
      // Not held up by a field still loading: a source can take most of a
      // minute when Overpass is busy, and the field you have flown on to
      // must not wait for it. A late answer for the old field is dropped by
      // `show`, which knows which field it was asked for.
      if (wanted === icao || (wanted === retryFor && performance.now() < retryAt)) return;
      const was = wanted;
      icao = wanted;
      let shown = false;
      const show = (data) => {
        if (icao !== was || !data) return;
        shown = true;
        this.set({ ...data, icao: was });
      };
      (async () => {
        try {
          await (source ?? bakedOnly)(was, show, context);
          if (!shown) throw new Error('nothing to draw');
        } catch {
          // Most aerodromes have no file, and that is not a failure: it is a
          // field nobody has baked yet. Do not ask again every frame. A
          // source that already drew something keeps it.
          if (icao === was && !shown) {
            icao = null;
            retryFor = was;
            retryAt = performance.now() + 30000;
          }
        }
      })();
    },

    destroy() {
      drop();
      // The materials in the pool belong to this scene's context and nothing
      // else can use them once it is gone.
      dropPavementPool(scene);
    },
  };
}
