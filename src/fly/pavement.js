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
import {
  aimPavement, dimmed, dropPavementPool, lightPavement, materialCount, pavedAppearance,
} from './concrete.js';

import {
  LAYERS,
  TAXI_LINE_M,
  baysFor,
  frameAt,
  holdBars,
  holdingPositions,
  jointsFor,
  paintRibbons,
  ribbon,
  runwayMarks,
  runwaysOf,
  shadeFor,
  STRIP_FRINGE,
  STRIP_SIDE,
  sortSurfaces,
  stripBands,
  stripMarkers,
  stripWash,
  stripWidthOf,
  unpaved,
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
  // Whether the slabs are drawn at all. Off, only the paint is: the
  // threshold bars, the centreline, the numbers and the yellow taxi lines,
  // draped straight onto whatever photograph is under them. That is for a
  // field where the photograph is sharp enough to be the concrete itself —
  // 25 to 50 cm, a European national flight, GSI in Japan, randomlander's
  // own NAIP — and where a drawn plate over it would hide real rubber and
  // real repairs behind a guess at them.
  let slabs = true;
  // The payload this field was built from, so that changing either of the
  // two above can rebuild it now rather than at the next aerodrome.
  let shown = null;
  // Only while it is still the field being asked for. Once update() has
  // moved on to the next one, rebuilding the old would set `icao` back to
  // it, and `show` would then drop the new field's answer as late; the new
  // field is built in the new setting when it arrives anyway.
  const rebuild = (self) => {
    if (shown && (shown.icao ?? null) === icao) self.set(shown);
  };
  // Which materials are in use and what each one is pointed at. The shader
  // works from the camera — that is how it gets metres right whatever is
  // batched together — so both numbers have to be rewritten every frame, in
  // double precision, before they are handed over small.
  let aimed = [];
  let retryAt = 0;
  // The field that last came back empty: only that one waits before it is
  // asked again, not the next field along.
  let retryFor = null;
  let counts = { surfaces: 0, strips: 0, worn: 0, paint: 0, holds: 0, drawn: 0 };
  // Where the payload came from, when the source says: baked, shelf,
  // network, or index for the drawn runway alone.
  let origin = null;
  // How much light is on the ground, 1 by day: see light(). The layers drawn
  // in per-instance colour keep the colour each instance was made with, so
  // that it can be turned down and back up without drifting.
  let light = 1;
  let tinted = [];
  let serial = 0;

  const drop = () => {
    for (const layer of layers) scene.primitives.remove(layer);
    layers = [];
    aimed = [];
    tinted = [];
    counts = { surfaces: 0, strips: 0, worn: 0, paint: 0, holds: 0, drawn: 0 };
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
    if (!appearance) {
      tinted.push({ primitive, lit: light, colours: instances.map((one) => [one.id, one.flyColour]) });
    }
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
    const made = new GeometryInstance({
      id: `pavement:${serial += 1}`,
      geometry: new PolygonGeometry({
        polygonHierarchy: new PolygonHierarchy(
          positions,
          holes.map((hole) => new PolygonHierarchy(hole)),
        ),
        vertexFormat: PerInstanceColorAppearance.VERTEX_FORMAT,
      }),
      // Made in the light there is now, so that a field which arrives after
      // dark is not drawn white for the frame before light() reaches it.
      attributes: { color: ColorGeometryInstanceAttribute.fromColor(dimmed(colour, light)) },
    });
    made.flyColour = colour;
    return made;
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
        slabs,
        light,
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
     * Nought is the cheap setting, and cheap for real: the concrete is then
     * drawn with the flat per-instance colour the paint already uses, so no
     * pavement material is compiled, linked or run at all — not a material
     * with its noise switched off by a uniform, which still read the depth
     * buffer and still cost a program per kind of surface. randomlander set
     * this to 1 on every tier because nought used to save nothing.
     *
     * Rebuilds the field being shown, so it takes effect now.
     */
    quality(amount) {
      const was = detail;
      detail = Math.max(0, Math.min(1, Number(amount) || 0));
      if (detail !== was) rebuild(this);
      return detail;
    },

    /**
     * Draw the slabs (true, the default) or only the paint on them (false).
     * No argument flips it. Rebuilds the field being shown.
     */
    slabs(on) {
      const was = slabs;
      slabs = on ?? !slabs;
      if (slabs !== was) rebuild(this);
      return slabs;
    },

    /**
     * How much light falls on the ground, 1 by day; call it every frame.
     *
     * The photograph the concrete stands in is turned down after dark and
     * under an overcast, and the concrete has to go with it or it is the
     * brightest thing in the picture: a white runway with white paint on it
     * in a black landscape, which is what every drawn field looked like at
     * night. Pass the same number the imagery gets (sky.js `gloom`). Paint is
     * not lit either: what makes a runway visible at night is its lamps.
     *
     * In hundredths, so that a dusk does not rewrite two thousand instance
     * colours every frame. A layer that is still loading is caught up when it
     * is ready. Returns the light in use.
     */
    light(value = 1) {
      const want = Math.round(Math.max(0, Math.min(1.5, Number(value) || 0)) * 100) / 100;
      if (want !== light) {
        light = want;
        lightPavement(scene, light);
      }
      for (const one of tinted) {
        if (one.lit === light || !one.primitive.ready) continue;
        for (const [id, colour] of one.colours) {
          const attributes = one.primitive.getGeometryInstanceAttributes(id);
          if (attributes) attributes.color = ColorGeometryInstanceAttribute.toValue(dimmed(colour, light));
        }
        one.lit = light;
      }
      return light;
    },

    clear() {
      drop();
      icao = null;
      origin = null;
      shown = null;
    },

    /**
     * Lay one aerodrome's concrete.
     *
     * @param {object} data  randomlander's /api/paving payload, or null.
     *   It may carry `displaced`, metres of displaced threshold per runway
     *   end (`{ '18R': 270 }`, from the index), and then the rubber is laid
     *   from the real thresholds rather than from the ends of the pavement.
     *   This module still does not read the index itself. `sharp: true`
     *   says the photograph under the field shows an unpaved strip as it
     *   is, and then the strip's own band is not drawn.
     */
    set(data) {
      drop();
      icao = data?.icao ?? null;
      origin = data?.from ?? null;
      shown = data ?? null;
      if (!data?.surfaces?.length) return this.state;
      aimed = [];
      const surfaces = sortSurfaces(data.surfaces);
      if (!surfaces.length) return this.state;
      // One frame for the whole aerodrome, taken at its own middle, so that
      // every surface is in the same metres.
      const [lat0, lon0] = surfaces[0].points[0];
      const { to, from } = frameAt(lat0, lon0);

      // Each runway's axis and thresholds, from all its pieces at once, and
      // which pieces without a ref belong to it: see runwaysOf.
      // Not the unpaved ones: they are not laid, and a grass overrun
      // must not move the threshold the rubber is counted from.
      const { runways, runwayOf } = runwaysOf(
        surfaces.filter((s) => !unpaved(s)), to, data.displaced ?? null,
      );

      // White and yellow paint in separate primitives. In one, where the two
      // overlap (a taxiway line run onto the runway) the shadow volumes mixed
      // and half a threshold came out yellow, seen at LIRF 16L.
      const paint = [];
      const taxiPaint = [];
      // A runway is painted once, from end to end, whatever pieces it is in;
      // a piece that is not in one line with the others on its own.
      for (const mark of runwayMarks(runways, surfaces, to)) {
        paint.push(instance(ringToPositions(mark, from), PAINT));
      }
      // The strip itself, under everything else: the worn or mown band of
      // a runway that is not paved, as a wash over the photograph (see
      // paving.js). Not where only the paint is drawn, nor where the
      // payload says the photograph is `sharp`: a national photograph of
      // half a metre shows the strip as it is, and a wash laid from a line
      // that is thirty metres off would be a second strip beside it.
      // One primitive per colour and strength: a ground primitive whose
      // instances differ in colour needs more of the GPU than one that
      // does not, and there are at most three or four of them at a field.
      if (slabs && !data.sharp) {
        const washes = new Map();
        for (const surface of surfaces) {
          if (surface.kind !== 'runway' || surface.area || !unpaved(surface)) continue;
          const wash = stripWash(surface);
          const bands = wash ? stripBands(surface.points.map(to), stripWidthOf(surface)) : [];
          for (const { part, ring } of bands) {
            const alpha = wash.strength * (part === 'middle' ? 1 : part === 'side' ? STRIP_SIDE : STRIP_FRINGE);
            const key = `${wash.key}:${part}`;
            if (!washes.has(key)) washes.set(key, { colour: Color.fromCssColorString(wash.colour).withAlpha(alpha), batch: [] });
            const held = washes.get(key);
            held.batch.push(instance(ringToPositions(ring, from), held.colour));
          }
          if (bands.length) counts.worn += 1;
        }
        for (const { batch } of washes.values()) layer(batch);
      }
      for (const kind of LAYERS) {
        // One primitive per runway and one per material, rather than one per
        // kind. A runway needs its own because the shader has to know which
        // way the strip runs; the rest are grouped by what they are made of,
        // which is the only thing the shader asks of them.
        const buckets = new Map();
        const bucketFor = (surface) => {
          const ref = surface.kind === 'runway' && !surface.area
            ? surface.ref || runwayOf.get(surface) || null
            : null;
          const key = ref && runways.has(ref)
            ? `runway:${ref}`
            : `material:${kind}:${surface.surface ?? 'default'}`;
          if (!buckets.has(key)) {
            buckets.set(key, {
              key,
              ref,
              index: [...buckets.values()].filter((b) => b.runway).length,
              runway: key.startsWith('runway:'),
              colour: shadeOf(surface),
              joints: jointsFor(surface),
              bays: baysFor(surface),
              width: widthOf(surface),
              batch: [],
            });
          }
          return buckets.get(key);
        };
        for (const surface of surfaces) {
          if (surface.kind !== kind) continue;
          const xy = surface.points.map(to);
          // Grass, gravel and earth are not laid and not painted: a runway
          // of it gets the white markers such a strip has in life, over the
          // wash laid above. See paving.js.
          if (unpaved(surface)) {
            if (kind !== 'runway' || surface.area) continue;
            const marks = stripMarkers(xy, stripWidthOf(surface));
            for (const mark of marks) paint.push(instance(ringToPositions(mark, from), PAINT));
            if (marks.length) {
              counts.strips += 1;
              if (surface.drawn) counts.drawn += 1;
            }
            continue;
          }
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
          } else {
            const ring = ribbon(xy, widthOf(surface));
            if (ring.length < 3) continue;
            batch.push(instance(ringToPositions(ring, from), colour));
            if (kind === 'taxiway' || kind === 'taxilane') {
              for (const line of paintRibbons(xy, TAXI_LINE_M)) {
                taxiPaint.push(instance(ringToPositions(line, from), TAXI_PAINT));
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
          if (!bucket.batch.length || !slabs) continue;
          // The cheap setting: the flat colour each instance already
          // carries, and the paint's own appearance. Nothing to aim.
          if (detail <= 0) {
            layer(bucket.batch);
            continue;
          }
          // The slot is what decides which shader this is, so it names the
          // kind of surface and never the aerodrome: a runway is "runway 0"
          // here and at the next field, and the programme is compiled once
          // for the whole session rather than once per landing.
          const slot = bucket.runway ? `runway:${bucket.index}` : bucket.key;
          // A runway knows which way it runs; nothing else here does. See
          // above for where the axis and the thresholds come from.
          const runway = bucket.runway ? runways.get(bucket.ref) : null;
          const axis = runway?.axis ?? null;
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
            thresholdsM: runway ? new Cartesian2(...runway.thresholds) : null,
            halfWidthM: axis ? bucket.width / 2 : 0,
            joints: axis ? bucket.joints : 0,
            bayM: new Cartesian2(bucket.bays[0], bucket.bays[1]),
            detail,
          }));
        }
      }
      // Where each taxiway comes on to a runway, the yellow lines of the
      // holding position across it (paving.js). With the taxi lines: the
      // same yellow, so where the two overlap nothing has to win.
      const holds = holdingPositions(runways, surfaces, to);
      for (const at of holds) {
        for (const mark of holdBars(at, at.width)) taxiPaint.push(instance(ringToPositions(mark, from), TAXI_PAINT));
      }
      counts.holds = holds.length;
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
