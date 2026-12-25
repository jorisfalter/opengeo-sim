// Airport geometry from the builder's JSON.
//
// The streamed terrain is a 30 m DEM, which on a mountain shoulder is off by
// several metres and has no idea a runway is there. So the pavement is built
// from surveyed IGN heights and laid on top, with a skirt wide enough to hide
// the seam, and the globe is cut away underneath so the DEM cannot poke
// through the asphalt.
import {
  ArcType,
  Cartesian2,
  Cartesian3,
  ClippingPolygon,
  ClippingPolygonCollection,
  Color,
  ColorGeometryInstanceAttribute,
  CornerType,
  GeometryInstance,
  PerInstanceColorAppearance,
  BoundingSphere,
  Geometry,
  GeometryAttribute,
  GeometryPipeline,
  ComponentDatatype,
  PolylineVolumeGeometry,
  Primitive,
  PrimitiveCollection,
  Material,
  MaterialAppearance,
} from 'cesium';
import { dimmed } from './concrete.js';

const METERS_PER_DEGREE = 111320;
export const SKIRT_MARGIN = 26; // platform half-width beyond the pavement edge
export const SKIRT_OVERRUN = 45; // platform carries on past both runway ends
const SKIRT_BELOW = 0.9; // platform top below the asphalt, a visible kerb rather
// than a coplanar surface: half a metre was not enough to win the depth test
const CLIP_MARGIN = 16; // hole in the globe, kept inside the platform
// Measured, not chosen. These slabs replace the aerial photograph rather than
// sitting on it — the globe is cut away underneath — so any colour that is not
// the colour of the real pavement reads as a hole in the world, and #3d3c3a
// read as a black one. Sampled from the IGN orthophoto over all nine built
// runways, median of each strip with the markings filtered out: Chambéry
// (208,206,194) light concrete, Courchevel (191,193,180), Geneva (178,178,176),
// Annecy (193,197,190), Méribel (183,181,168), Alpe d'Huez (176,179,182),
// Challes (160,157,154), Annemasse (131,135,145), Megève (124,127,136). The
// median of the nine is what one colour for all nine can honestly be.
//
// Checked against the render rather than assumed: the slab photographs at
// luminance 60 for a colour of 61, so `flat: false` costs nothing on a
// horizontal surface at this sun angle and what is written here is what
// appears. The lighting is kept because it is what makes Courchevel's 18.6%
// visible as a slope rather than a stripe.
const ASPHALT = Color.fromCssColorString('#b2b3b0');
// Taxiways and aprons photograph a little darker than the runway they serve,
// but only a little: the median over eighteen of them at seven fields is 158
// against the runway's 178, about nine tenths. Guessed at three quarters from
// a single narrow taxiway at Chambéry, they came out as grey islands in a
// light apron — visibly a different surface from the one underneath them.
const TAXI = Color.fromCssColorString('#9e9e9d');
// The skirt is not pavement. It is the platform that hides the seam where the
// surveyed runway meets the streamed terrain, so it has to read as the ground
// beside the strip: the grass at Chambéry measures (148,139,122).
const SKIRT = Color.fromCssColorString('#948b7a');
// Markings stay where they were. Against a 178 runway they are 1.3 times its
// brightness, which is about what fresh paint on concrete looks like; against
// the old 61 they were nearly four times it, which is why they glowed.
const PAINT = Color.fromCssColorString('#e8e6df');

// A polyline volume is extruded with the bottom of its cross section sitting on
// the line, not centred on it — measured, because getting it wrong buries the
// asphalt under its own platform. So a slab is described by the height of its
// top surface and the line is dropped by its thickness.
const section = (half, thickness) => [
  new Cartesian2(-half, 0),
  new Cartesian2(half, 0),
  new Cartesian2(half, thickness),
  new Cartesian2(-half, thickness),
];

/** Slab of `thickness` whose top surface lands `drop` below each point. */
const slab = (points, half, thickness, drop, color) =>
  volume(
    points.map((point) => toCartesian(point, drop + thickness)),
    section(half, thickness),
    color,
  );

const toCartesian = (point, drop = 0) =>
  Cartesian3.fromDegrees(point.lon, point.lat, point.h - drop);

function offsetPoint(point, heading, metres) {
  const lonScale = METERS_PER_DEGREE * Math.cos((point.lat * Math.PI) / 180);
  return {
    lat: point.lat + (-Math.sin(heading) * metres) / METERS_PER_DEGREE,
    lon: point.lon + (Math.cos(heading) * metres) / lonScale,
    h: point.h,
  };
}

const volume = (positions, shape, color) =>
  new GeometryInstance({
    id: 'slab',
    geometry: new PolylineVolumeGeometry({
      polylinePositions: positions.slice(),
      shapePositions: shape,
      cornerType: CornerType.MITERED,
      vertexFormat: PerInstanceColorAppearance.VERTEX_FORMAT,
    }),
    attributes: { color: ColorGeometryInstanceAttribute.fromColor(color) },
  });

// One primitive per volume. Batching several polyline volumes into a single
// primitive silently drops everything after the first, which is how the
// asphalt ended up hidden under its own platform.
function collect(instances) {
  const collection = new PrimitiveCollection();
  for (const instance of instances) {
    collection.add(
      new Primitive({
        geometryInstances: instance,
        appearance: new PerInstanceColorAppearance({ translucent: false, flat: false }),
        asynchronous: false,
      }),
    );
  }
  return collection;
}

/**
 * Turns one field's slabs and strips down to `light`, 1 by day.
 *
 * The globe is cut away under these, so they stand in for the photograph,
 * and the photograph is dimmed after dark (sky.js). Left at full colour the
 * strip was the one white thing in a black valley: LFLB and KJAC at night
 * were a floodlit runway with no floodlights. Each slab primitive holds one
 * instance, called 'slab'; each strip has its own material, and its paint
 * is a colour of its own, so the strip takes the light as a uniform.
 */
function lightField(pavement, paint, light) {
  for (let i = 0; i < pavement.length; i += 1) {
    const primitive = pavement.get(i);
    if (primitive.flyLit === light || !primitive.ready) continue;
    const attributes = primitive.getGeometryInstanceAttributes('slab');
    if (!attributes) continue;
    primitive.flyColour ??= Color.fromBytes(...attributes.color);
    attributes.color = ColorGeometryInstanceAttribute.toValue(dimmed(primitive.flyColour, light));
    primitive.flyLit = light;
  }
  for (let i = 0; i < paint.length; i += 1) {
    const primitive = paint.get(i);
    if (primitive.flyLit === light) continue;
    primitive.appearance.material.uniforms.light = light;
    primitive.flyLit = light;
  }
}

/** Extends a centreline by `metres` at both ends, keeping the gradient. */
function extend(centre, metres) {
  const first = centre[0];
  const second = centre[1] ?? centre[0];
  const last = centre.at(-1);
  const penultimate = centre.at(-2) ?? last;
  const step = (a, b) => {
    const span = Math.hypot(
      (b.lat - a.lat) * METERS_PER_DEGREE,
      (b.lon - a.lon) * METERS_PER_DEGREE * Math.cos((a.lat * Math.PI) / 180),
    );
    const scale = span > 0 ? metres / span : 0;
    return {
      lat: a.lat + (a.lat - b.lat) * scale,
      lon: a.lon + (a.lon - b.lon) * scale,
      h: a.h + (a.h - b.h) * scale,
    };
  };
  return [step(first, second), ...centre, step(last, penultimate)];
}

/** Heading along the centreline at index i, in radians from north. */
function headingAt(centre, i) {
  const a = centre[Math.max(0, i - 1)];
  const b = centre[Math.min(centre.length - 1, i + 1)];
  const east = (b.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180);
  return Math.atan2(east, b.lat - a.lat);
}

// The exact boundary of the hole, in survey order on both sides.
export function clipEdges(centre) {
  return [-1, 1].map(side => centre.map((point, i) =>
    offsetPoint(point, headingAt(centre, i), side * CLIP_MARGIN)));
}

// Join a narrow shoulder to the terrain at the clipping boundary. The last
// two metres overlap the globe so coarser mesh and clip rounding cannot
// open a crack. One batch for both sides, with short quads to preserve the
// measured profile rather than triangulating across a whole hillside.
function embankment(runway) {
  const { centre, width, banks } = runway;
  const xyz = [];
  const indices = [];
  for (const [j, side] of [-1, 1].entries()) {
    centre.forEach((point, i) => {
      const heading = headingAt(centre, i);
      const inner = offsetPoint(point, heading, side * (width / 2 + 0.5));
      const outer = offsetPoint(point, heading, side * (CLIP_MARGIN + 2));
      const edge = banks[j][i];
      const row = [toCartesian(inner, SKIRT_BELOW), toCartesian(edge),
        toCartesian({ ...outer, h: edge.h - 0.5 })];
      const base = xyz.length / 3;
      for (const p of row) xyz.push(p.x, p.y, p.z);
      if (!i) return;
      for (let k = base; k < base + 2; k++) {
        // Looking forward, right cross forward points up. Reverse on the left.
        if (side > 0) indices.push(k - 3, k - 2, k, k, k - 2, k + 1);
        else indices.push(k - 3, k, k - 2, k, k + 1, k - 2);
      }
    });
  }
  const position = new GeometryAttribute({
    componentDatatype: ComponentDatatype.DOUBLE,
    componentsPerAttribute: 3,
    values: new Float64Array(xyz),
  });
  const geometry = new Geometry({
    attributes: { position },
    indices: new Uint16Array(indices),
    boundingSphere: BoundingSphere.fromVertices(xyz),
  });
  return new GeometryInstance({
    geometry: GeometryPipeline.computeNormal(geometry),
    attributes: { color: ColorGeometryInstanceAttribute.fromColor(SKIRT) },
  });
}

// What a runway looks like from the seat, drawn in its own metres.
//
// The slab used to be one flat colour with white boxes laid on it, and it
// read as plastic. This is the surface itself: laid in lanes, patched, washed
// darker down the middle where the wheels run and black where they land, with
// the paint worn through where the rubber is. `st` is metres across from the
// centreline and metres along from the first threshold, so every size below
// is the size it is painted at (ICAO Annex 14, precision approach runway).
const SURFACE = `
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y);
}
// One inside the box, nought outside, and as soft as the pixel is large.
float box(vec2 p, vec2 lo, vec2 hi, vec2 px) {
  vec2 a = smoothstep(lo - px * 0.5, lo + px * 0.5, p) * (1.0 - smoothstep(hi - px * 0.5, hi + px * 0.5, p));
  return a.x * a.y;
}
czm_material czm_getMaterial(czm_materialInput mi) {
  czm_material m = czm_getDefaultMaterial(mi);
  vec2 p = mi.st;
  vec2 px = max(fwidth(p), vec2(0.004));
  float mpp = max(px.x, px.y);
  vec3 c = colour.rgb;
  float grain = 1.0 - smoothstep(0.05, 0.5, mpp);
  // Passes of the paver, each a shade off its neighbour, and later repairs.
  float lane = floor(p.x / 3.75);
  c *= 1.0 + (h2(vec2(lane, floor((p.y + h2(vec2(lane, 4.0)) * 300.0) / 310.0))) - 0.5) * 0.09;
  c *= 1.0 + (n2(p * vec2(0.09, 0.022)) - 0.5) * 0.20 + (n2(p * vec2(0.6, 0.11)) - 0.5) * 0.11;
  c *= 1.0 + (n2(p * 9.0) - 0.5) * 0.16 * grain;
  vec2 bay = floor(p / vec2(7.5, 46.0));
  float patch_ = step(0.955, h2(bay + 17.0));
  c *= 1.0 - 0.17 * patch_ * box(fract(p / vec2(7.5, 46.0)), vec2(0.02, 0.1), vec2(0.98, 0.1 + 0.8 * h2(bay)), px / vec2(7.5, 46.0));
  float seam = abs(fract(p.x / 3.75 + 0.5) - 0.5) * 3.75;
  c *= 1.0 - 0.20 * (1.0 - smoothstep(0.02, 0.05 + px.x, seam)) * (1.0 - smoothstep(0.2, 1.4, px.x));
  float crack = abs(n2(p * vec2(0.35, 0.8) + n2(p * 1.3) * 1.5) - 0.5);
  c *= 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.018 + mpp * 0.05, crack)) * (1.0 - smoothstep(0.03, 0.25, mpp));
  float x = abs(p.x);
  float paint = 0.0;
  vec3 ink = vec3(0.86, 0.86, 0.83);
  float rubber = 0.0;
  if (size.x > 0.0) {
    float y = min(p.y, size.x - p.y);
    c *= 1.0 - 0.12 * smoothstep(9.0, 2.0, abs(x - 3.2));
    // Rubber: two broad tracks, thickest four hundred metres in.
    float land = smoothstep(130.0, 330.0, y) * (1.0 - smoothstep(520.0, 1000.0, y));
    float streak = 0.55 + 0.9 * n2(vec2(p.x * 1.4, p.y * 0.02)) * (0.7 + 0.5 * n2(p * vec2(6.0, 0.05)));
    rubber = land * streak * exp(-pow((x - 3.6) / 3.4, 2.0));
    // Edges, centreline, threshold, touchdown zone and aiming point.
    paint = max(paint, box(vec2(x, y), vec2(size.y - 1.8, 0.0), vec2(size.y - 0.9, 1e5), px));
    float dash = mod(p.y - 66.0, 50.0);
    paint = max(paint, box(vec2(x, dash), vec2(-1.0, 0.0), vec2(0.45, 30.0), px) * step(60.0, y));
    float key = mod(x - 1.8 + 0.0, 3.6);
    paint = max(paint, box(vec2(key, y), vec2(0.0, 6.0), vec2(1.8, 36.0), px) * step(1.8, x) * step(x, size.y - 2.6));
    paint = max(paint, box(vec2(x, y), vec2(-1.0, 1.0), vec2(size.y - 1.0, 2.8), px));
    float aim = size.x > 2400.0 ? 400.0 : (size.x > 1200.0 ? 300.0 : 150.0);
    float wide = size.y > 20.0 ? 9.0 : 5.0;
    paint = max(paint, box(vec2(x, y), vec2(wide, aim), vec2(wide + (size.y > 20.0 ? 8.0 : 4.0), aim + 45.0), px));
    if (size.x > 1500.0) {
      for (int i = 0; i < 6; i++) {
        float at = 150.0 * float(i + 1);
        if (abs(at - aim) < 60.0 || at > size.x * 0.42) continue;
        float bars = i < 2 ? 3.0 : (i < 4 ? 2.0 : 1.0);
        float bx = mod(x - wide, 3.0);
        paint = max(paint, box(vec2(bx, y), vec2(0.0, at), vec2(1.8, at + 22.5), px) * step(wide, x) * step(x, wide + bars * 3.0));
      }
    }
    c *= 1.0 - 0.14 * smoothstep(size.y - 2.0, size.y, x);
  } else {
    ink = vec3(0.80, 0.58, 0.12);
    paint = box(vec2(x, 0.5), vec2(-1.0, 0.0), vec2(0.09 + px.x * 0.12, 1.0), px) * lines;
    c *= 1.0 - 0.10 * exp(-pow((x - 2.2) / 1.6, 2.0));
  }
  c *= 1.0 - 0.62 * clamp(rubber, 0.0, 1.0);
  float worn = 0.90 - 0.30 * n2(p * 3.1) * grain - 0.62 * clamp(rubber, 0.0, 1.0);
  c = mix(c, ink, paint * clamp(worn, 0.0, 1.0));
  // After dark, the light the photograph around it is left with; paint
  // included, which is why this is not done to the colour.
  m.diffuse = c * light;
  m.alpha = 1.0;
  return m;
}
`;

/** The top of a strip as a mesh that knows where on the strip it is. */
function surface(points, half, lift, colour, { runway = false, lines = 1 } = {}) {
  const xyz = [];
  const st = [];
  const indices = [];
  let run = 0;
  points.forEach((point, i) => {
    if (i) {
      const was = points[i - 1];
      run += Math.hypot((point.lat - was.lat) * METERS_PER_DEGREE,
        (point.lon - was.lon) * METERS_PER_DEGREE * Math.cos((point.lat * Math.PI) / 180));
    }
    for (const side of [-1, 1]) {
      const p = toCartesian(offsetPoint(point, headingAt(points, i), side * half), -lift);
      xyz.push(p.x, p.y, p.z);
      st.push(side * half, run);
    }
    if (!i) return;
    const k = i * 2;
    indices.push(k - 2, k - 1, k, k, k - 1, k + 1);
  });
  const geometry = new Geometry({
    attributes: {
      position: new GeometryAttribute({ componentDatatype: ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values: new Float64Array(xyz) }),
      st: new GeometryAttribute({ componentDatatype: ComponentDatatype.FLOAT, componentsPerAttribute: 2, values: new Float32Array(st) }),
    },
    indices: new Uint16Array(indices),
    boundingSphere: BoundingSphere.fromVertices(xyz),
  });
  return new Primitive({
    geometryInstances: new GeometryInstance({ geometry: GeometryPipeline.computeNormal(geometry) }),
    appearance: new MaterialAppearance({
      flat: true,
      translucent: false,
      faceForward: true,
      renderState: { cull: { enabled: false } },
      materialSupport: MaterialAppearance.MaterialSupport.TEXTURED,
      material: new Material({
        translucent: false,
        fabric: {
          type: 'OpengeoStrip',
          uniforms: { colour: Color.clone(colour), size: new Cartesian2(runway ? run : 0, half), lines, light: 1 },
          source: SURFACE,
        },
      }),
    }),
    asynchronous: false,
  });
}

export function addAirport(viewer, airport, options = {}) {
  const tops = new PrimitiveCollection();
  const instances = [];

  for (const runway of airport.runways) {
    const centre = runway.centre;
    const half = runway.width / 2;
    // The platform the runway sits on. It has to be wider and longer than the
    // hole cut in the globe below, and its top has to stay clear of the
    // asphalt, or the two surfaces fight over the same pixels.
    const margin = runway.banks ? 0.55 : SKIRT_MARGIN;
    instances.push(slab(extend(centre, SKIRT_OVERRUN), half + margin, 16, SKIRT_BELOW, SKIRT));
    if (runway.banks) instances.push(embankment(runway));
    instances.push(slab(centre, half, 0.7, 0.03, ASPHALT));
    tops.add(surface(centre, half, 0.05, ASPHALT, { runway: true }));
  }

  // A big field has aprons by the dozen and each one is its own primitive, so
  // the largest are kept and the rest left out: Geneva's 163 surfaces are two
  // hundred draw calls that nobody looks at while flying past.
  const surfaces = [...airport.surfaces]
    .filter((strip) => strip.points.length >= 2)
    .sort((a, b) => (b.points.length * b.width) - (a.points.length * a.width))
    .slice(0, options.maxSurfaces ?? 40);
  for (const strip of surfaces) {
    const half = Math.max(8, strip.width) / 2;
    instances.push(slab(strip.points, half, 0.6, 0.06, TAXI));
    // An apron is a taxiway too wide to have a line down the middle.
    tops.add(surface(strip.points, half, 0, TAXI, { lines: half < 20 ? 1 : 0 }));
  }

  const pavement = collect(instances);
  const paint = tops;
  viewer.scene.primitives.add(pavement);
  viewer.scene.primitives.add(paint);

  // The ring that cuts the coarse DEM out from under the platform. It is
  // returned rather than installed: see clipGlobeTo() for why only one of
  // these may be on the globe at a time.
  const runway = airport.runways[0];
  const [left, right] = clipEdges(runway.centre);
  const ring = [...right, ...left.reverse()].map(p => Cartesian3.fromDegrees(p.lon, p.lat));
  return {
    pavement,
    paint,
    clipRing: ring,
    centre: runway.centre[Math.floor(runway.centre.length / 2)],
    /** How much light is on the ground, 1 by day; see lightField. */
    light: (value) => lightField(pavement, paint, Math.round(Math.max(0, Math.min(1.5, value)) * 100) / 100),
  };
}

/**
 * Puts one airport's hole in the globe, and only one.
 *
 * Cesium builds a single signed distance field for the whole
 * ClippingPolygonCollection, sized to the union of its polygons. Two airports
 * sixty kilometres apart therefore stretch that field across sixty kilometres,
 * and a strip of asphalt thirty metres wide falls far below one texel of it.
 * The result is not a missing runway but a missing landscape: with both
 * polygons loaded, every mountain around Courchevel disappeared and the
 * aeroplane sat in a void. With one, it is correct.
 *
 * So the hole follows the aeroplane: whichever airport it is near, or none.
 */
export function clipGlobeTo(viewer, airport) {
  if (viewer.scene.globe.__clippedTo === (airport?.id ?? null)) return;
  viewer.scene.globe.__clippedTo = airport?.id ?? null;
  viewer.scene.globe.clippingPolygons = airport
    ? new ClippingPolygonCollection({ polygons: [new ClippingPolygon({ positions: airport.clipRing })] })
    : undefined;
}

/** Ground height along a runway, for the flight model to land on. */
/**
 * Ground height over a runway, with a skirt.
 *
 * The height is interpolated **along the centreline**, not snapped to the
 * nearest surveyed point. The survey is sampled every ten metres, so snapping
 * turns a 12.65% slope into a staircase with 1.26 m treads — and taking those
 * at fifty metres a second is five kerbs a second under the wheels. That is
 * what made the aeroplane bounce nineteen times on the way down Courchevel.
 *
 * The survey is exact on the pavement and has to give way to the terrain
 * beyond it, and the handover has to be gradual: a hard edge is a step of a
 * hundred metres at Courchevel, where the strip is a shelf cut into a
 * mountain, and a step is what puts the landing gear inside the hillside.
 *
 * Returns `{ h, weight }`, weight 1 on the pavement falling to 0 at the edge
 * of the skirt, or null beyond it.
 */
export function runwayGround(airport, options = {}) {
  const lines = airport.runways.map((runway) => runway.centre);
  // The survey is only authoritative as far as the platform is drawn; beyond
  // its edge there is nothing to stand on, so the handover starts there.
  const widest = Math.max(...airport.runways.map((runway) => runway.width)) / 2;
  const banked = airport.runways[0].banks;
  const full = options.full ?? (banked ? widest + 0.5 : widest + SKIRT_MARGIN - 6);
  const fade = options.fade ?? (banked ? CLIP_MARGIN : full + 110);

  return (lat, lon) => {
    const lonScale = METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
    let best = null;
    for (const centre of lines) {
      for (let i = 0; i + 1 < centre.length; i += 1) {
        const a = centre[i];
        const b = centre[i + 1];
        const bx = (b.lon - a.lon) * lonScale;
        const by = (b.lat - a.lat) * METERS_PER_DEGREE;
        const px = (lon - a.lon) * lonScale;
        const py = (lat - a.lat) * METERS_PER_DEGREE;
        const len2 = bx * bx + by * by;
        const t = len2 > 0 ? Math.max(0, Math.min(1, (px * bx + py * by) / len2)) : 0;
        const distance = Math.hypot(px - bx * t, py - by * t);
        if (!best || distance < best.distance) {
          best = {
            distance,
            h: a.h + (b.h - a.h) * t,
            // Only the very ends of a centreline count as "past the threshold".
            atEnd: (i === 0 && t <= 0) || (i === centre.length - 2 && t >= 1),
          };
        }
      }
    }
    if (!best) return null;
    // Past a threshold the platform only carries on for SKIRT_OVERRUN metres,
    // so the survey must stop there too. It used to keep answering "runway
    // height" for forty metres beyond the end, where at Courchevel the
    // hillside is already climbing — and the view from inside a hill is black.
    const endReach = banked ? widest + SKIRT_MARGIN - 6 : full;
    const reach = best.atEnd ? Math.min(endReach, SKIRT_OVERRUN) : full;
    const outer = best.atEnd ? reach + 60 : fade;
    if (best.distance > outer) return null;
    const weight = best.distance <= reach ? 1 : 1 - (best.distance - reach) / (outer - reach);
    return { h: best.h, weight };
  };
}

export { ArcType };
