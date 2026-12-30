// The aeroplanes, built here rather than downloaded.
//
// The outside view is the only thing that sees them, but boxes were not doing
// the shape justice — a light jet is a tapered tube with swept wings and a
// T-tail, and none of those is a box. So the meshes are authored: a lofted
// fuselage through a dozen stations, wings with sweep, taper, dihedral and
// thickness, nacelles, fin and stabiliser.
//
// Writing them beats finding them. Free aircraft models exist, but the good
// ones come out of FlightGear and X-Plane and carry GPL or worse; these are a
// few dozen numbers each and the licence question never arises. Dimensions
// follow the published aircraft: the PC-24 is 16.85 m long, 17.0 m span and
// 5.4 m tall; the A320 is 37.57 m, 35.8 m and 11.76 m; the A380 is 72.72 m,
// 79.75 m and 24.1 m.
//
// Everything below the helpers is data. Adding the second aeroplane added one
// entry to SHAPES and three helpers — a box, a shift and a nacelle that takes
// its dimensions instead of knowing them — and changed no geometry code at
// all, which is the test of whether the first aeroplane was written as a shape
// or as a special case. The third added one entry and no helpers whatever.
import {
  Axis,
  BoundingSphere,
  Cartesian2,
  Cartesian3,
  Color,
  ColorGeometryInstanceAttribute,
  ComponentDatatype,
  Geometry,
  GeometryAttribute,
  GeometryAttributes,
  GeometryInstance,
  Material,
  MaterialAppearance,
  Math as CesiumMath,
  Matrix3,
  Matrix4,
  Model,
  PerInstanceColorAppearance,
  Primitive,
  PrimitiveType,
  Transforms,
  PlaneGeometry,
  Simon1994PlanetaryPositions,
  VertexFormat,
  JulianDate,
} from 'cesium';

const WHITE = Color.fromCssColorString('#ececed');
const TRIM = Color.fromCssColorString('#1d3557');
const GLASS = Color.fromCssColorString('#20262e');
const METAL = Color.fromCssColorString('#9aa0a6');

/**
 * The shape below is authored nose-forward: x along the fuselage, y out the
 * left wing, z up. Cesium's heading/pitch/roll body frame is not that — it is
 * x to the right, y forward, z up — so every vertex is turned a quarter turn
 * on the way in.
 *
 * This was wrong from the start and invisible while the aeroplane was seven
 * boxes: a box 12 m by 2 m reads the same whichever way you look at it. The
 * moment it had a nose and swept wings it was obviously flying sideways.
 */
const toCesiumFrame = ([x, y, z]) => [-y, x, z];

const frameScratch = new Matrix4();
const F = new Cartesian3();
const R0 = new Cartesian3();
const U0 = new Cartesian3();
const R = new Cartesian3();
const U = new Cartesian3();
const SCRATCH = new Cartesian3();
const EAST = new Cartesian3();
const NORTH = new Cartesian3();
const UP = new Cartesian3();

/**
 * The aeroplane's own frame: x out the right wing, y out the nose, z up,
 * placed and turned to the attitude the flight model reports.
 *
 * `Transforms.headingPitchRollToFixedFrame` looks like it would do this and
 * does not, for the same reason the vertices above need turning: its frame is
 * x forward, y left, z up. Passing it a compass heading does give this frame
 * — the quarter turn is exactly the difference between "nose east at heading
 * zero" and "nose north" — but the other two angles then land on the wrong
 * axes. Its pitch tilts its own x, which here is the right wing, so the
 * aeroplane's pitch came out as bank; its roll turns about that same x, so
 * bank came out as pitch. Flown in the cockpit that is an aeroplane which
 * leans when it climbs and climbs when you bank it, which is precisely how it
 * felt. Swapping the two arguments is not a fix either: Cesium applies them
 * in its own order, so the roll would be put on before the pitch, and an
 * aeroplane pitched up and banked over would end up somewhere between the two
 * attitudes.
 *
 * So the three axes are built here instead, in the order an attitude is
 * defined in: heading first, then the nose up by the pitch, then the right
 * wing down by the bank, about the nose where it now points.
 */
export function bodyFrame(position, heading, pitch, bank, result) {
  const enu = Transforms.eastNorthUpToFixedFrame(position, undefined, frameScratch);
  const ch = Math.cos(heading), sh = Math.sin(heading);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cb = Math.cos(bank), sb = Math.sin(bank);
  // East, north, up — the frame `enu` is written in.
  Cartesian3.fromElements(sh * cp, ch * cp, sp, F);
  Cartesian3.fromElements(ch, -sh, 0, R0);
  Cartesian3.cross(R0, F, U0);
  // The bank turns the right wing down about the nose.
  Cartesian3.subtract(
    Cartesian3.multiplyByScalar(R0, cb, R),
    Cartesian3.multiplyByScalar(U0, sb, SCRATCH),
    R,
  );
  Cartesian3.cross(R, F, U);
  // Out of the local frame and into the one Cesium draws in, as three
  // columns: right, forward, up, and the seat itself in the fourth.
  const right = Matrix4.multiplyByPointAsVector(enu, R, EAST);
  const fwd = Matrix4.multiplyByPointAsVector(enu, F, NORTH);
  const up = Matrix4.multiplyByPointAsVector(enu, U, UP);
  return Matrix4.fromColumnMajorArray(
    [
      right.x, right.y, right.z, 0,
      fwd.x, fwd.y, fwd.z, 0,
      up.x, up.y, up.z, 0,
      position.x, position.y, position.z, 1,
    ],
    result ?? new Matrix4(),
  );
}

/**
 * Turns a list of faces — each three or four points in model space, wound
 * anticlockwise seen from outside — into a Cesium geometry with flat normals.
 * Flat shading is right here: an airframe this size reads by its facets.
 */
function mesh(rawFaces) {
  const faces = rawFaces.map((face) => face.map(toCesiumFrame));
  const positions = [];
  const normals = [];
  const indices = [];
  for (const face of faces) {
    const [a, b, c] = face;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...n) || 1;
    const base = positions.length / 3;
    for (const point of face) {
      positions.push(point[0], point[1], point[2]);
      normals.push(n[0] / len, n[1] / len, n[2] / len);
    }
    for (let i = 1; i + 1 < face.length; i += 1) indices.push(base, base + i, base + i + 1);
  }
  const attributes = new GeometryAttributes();
  attributes.position = new GeometryAttribute({
    componentDatatype: ComponentDatatype.DOUBLE,
    componentsPerAttribute: 3,
    values: new Float64Array(positions),
  });
  attributes.normal = new GeometryAttribute({
    componentDatatype: ComponentDatatype.FLOAT,
    componentsPerAttribute: 3,
    values: new Float32Array(normals),
  });
  return new Geometry({
    attributes,
    indices: new Uint16Array(indices),
    primitiveType: PrimitiveType.TRIANGLES,
    boundingSphere: BoundingSphere.fromVertices(positions),
  });
}

/** A ring of points around the x axis at station `x`, radius `r`, centre `z`. */
const ring = (x, r, z, sides, squash = 1) =>
  Array.from({ length: sides }, (_, i) => {
    const a = (i / sides) * Math.PI * 2;
    return [x, Math.cos(a) * r, z + Math.sin(a) * r * squash];
  });

/** Skins a sequence of rings into quads. */
function loft(rings) {
  const faces = [];
  for (let s = 0; s + 1 < rings.length; s += 1) {
    const a = rings[s];
    const b = rings[s + 1];
    for (let i = 0; i < a.length; i += 1) {
      const j = (i + 1) % a.length;
      faces.push([a[i], a[j], b[j], b[i]]);
    }
  }
  return faces;
}

/** A wing panel: a flat plate with thickness, swept and tapered to the tip. */
function panel({ rootX, rootChord, rootZ, tipY, sweep, tipChord, dihedral, thick, mirror = true }) {
  const build = (side) => {
    const y = tipY * side;
    const rootLE = [rootX, 0, rootZ];
    const rootTE = [rootX - rootChord, 0, rootZ];
    const tipLE = [rootX - sweep, y, rootZ + dihedral];
    const tipTE = [rootX - sweep - tipChord, y, rootZ + dihedral];
    const up = (p) => [p[0], p[1], p[2] + thick / 2];
    const down = (p) => [p[0], p[1], p[2] - thick / 2];
    const order = side > 0 ? [rootLE, tipLE, tipTE, rootTE] : [rootLE, rootTE, tipTE, tipLE];
    const top = order.map(up);
    const bottom = order.map(down).reverse();
    const faces = [top, bottom];
    for (let i = 0; i < order.length; i += 1) {
      const a = order[i];
      const b = order[(i + 1) % order.length];
      faces.push([up(a), up(b), down(b), down(a)]);
    }
    return faces;
  };
  return mirror ? [...build(1), ...build(-1)] : build(1);
}

/** A rectangular box, for struts and pylons: six quads, wound outwards. */
function box([x0, x1], [y0, y1], [z0, z1]) {
  const p = (x, y, z) => [x, y, z];
  return [
    [p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1), p(x1, y0, z1)],
    [p(x0, y1, z0), p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1)],
    [p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1)],
    [p(x1, y1, z0), p(x0, y1, z0), p(x0, y1, z1), p(x1, y1, z1)],
    [p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1)],
    [p(x0, y1, z0), p(x1, y1, z0), p(x1, y0, z0), p(x0, y0, z0)],
  ];
}

/** Moves a set of faces bodily. Winglets are fins that live out at the tip. */
const shift = (faces, [dx, dy, dz]) =>
  faces.map((face) => face.map(([x, y, z]) => [x + dx, y + dy, z + dz]));

/**
 * Stands a panel on end, so a wing becomes a fin: the span direction becomes
 * height and the thickness direction becomes span. `base` is the z the root
 * was drawn at, and the height it then stands on.
 */
const upright = (faces, base) =>
  faces.map((face) => face.map(([x, y, z]) => [x, z - base, y + base]));

/**
 * A podded engine: five rings from the intake lip to the exhaust.
 *
 * The proportions are one engine's, measured off the PC-24 nacelle this
 * started as — lip at 47% of the maximum radius, full width 9% of the length
 * aft of it, the fan case from there to two thirds back, then a taper to 53%
 * at the jet pipe. Scaling those by length and radius is what makes a 2.95 m
 * Trent and a 1.28 m FJ44 both look like what they are.
 */
function nacelle({ front, length, radius, y, z }) {
  const stations = [
    [0, 0.47], [0.09, 0.97], [0.66, 1.0], [0.88, 0.81], [1.0, 0.53],
  ];
  const rings = stations.map(([along, scale]) =>
    ring(front - along * length, radius * scale, z, SIDES).map(([x, ry, rz]) => [x, ry + y, rz]),
  );
  return loft(rings);
}

const SIDES = 12;

// Fuselage stations: x, radius, centreline height. The tail lifts, the way a
// jet's does to clear the ground on rotation.
const PC24_FUSELAGE = [
  [8.35, 0.06, 0.05], [8.0, 0.38, 0.03], [7.4, 0.66, 0.0], [6.5, 0.86, 0.0],
  [5.2, 0.96, 0.0], [2.0, 1.0, 0.0], [-1.5, 1.0, 0.0], [-3.4, 0.93, 0.08],
  [-5.2, 0.74, 0.3], [-6.8, 0.5, 0.6], [-8.0, 0.22, 0.85], [-8.5, 0.06, 0.95],
];

/** The PC-24's engines: a nacelle on the fuselage side, on a short pylon. */
function pc24Engine(y) {
  const pylon = panel({
    rootX: -3.0, rootChord: 1.6, rootZ: 0.55, tipY: y, sweep: 0.3,
    tipChord: 1.3, dihedral: 0, thick: 0.16, mirror: false,
  });
  return [...nacelle({ front: -2.3, length: 3.2, radius: 0.64, y, z: 0.55 }), ...pylon];
}

// The A380's fuselage: 7.14 m wide and 8.41 m tall, which is the one dimension
// that gives the aeroplane away from any angle. A ring is drawn round in y and
// scaled in z, so the squash factor is 4.205 / 3.57.
const A380_FUSELAGE = [
  [36.1, 0.25, 1.05], [35.0, 1.15, 0.85], [33.0, 2.15, 0.5], [30.5, 2.95, 0.2],
  [27.0, 3.35, 0.0], [22.0, 3.57, 0.0], [10.0, 3.57, 0.0], [-5.0, 3.57, 0.0],
  [-14.0, 3.5, 0.1], [-20.0, 3.2, 0.4], [-25.0, 2.6, 0.9], [-29.5, 1.8, 1.5],
  [-33.5, 0.9, 2.1], [-36.6, 0.15, 2.5],
];

// Where the wing is, in one place, because the engines hang off it and have to
// follow it: leading edge at the root, chord, how far aft and how far up the
// tip goes, and the semi-span.
const A380_WING = {
  rootX: 12.1, rootChord: 17.7, rootZ: -2.4, tipY: 39.9, sweep: 27.9, dihedral: 3.6,
};

/**
 * One of the A380's four engines, hung under the wing on a pylon.
 *
 * The engine's station and height are worked out from the wing rather than
 * written down, because the wing sweeps back 28 m and rises 3.6 m over its
 * semi-span: an outboard engine on an inboard engine's coordinates would hang
 * in the air eight metres ahead of the leading edge. `fraction` is how far out
 * along the span it sits.
 */
function a380Engine(side, fraction, { radius, length, drop }) {
  const w = A380_WING;
  const y = side * w.tipY * fraction;
  const leadingEdge = w.rootX - w.sweep * fraction;
  const wingZ = w.rootZ + w.dihedral * fraction;
  const z = wingZ - drop;
  const front = leadingEdge + radius * 2.0;
  return [
    ...nacelle({ front, length, radius, y, z }),
    // Pylon: a slab from the top of the nacelle up into the wing.
    ...box(
      [front - length * 0.75, front - length * 0.1],
      [y - 0.45, y + 0.45],
      [z + radius * 0.6, wingZ + 0.4],
    ),
  ];
}

// The A320's fuselage: a plain circle 3.95 m across, drawn about the
// centreline, which rests 3.5 m over the runway. No squash factor — this is
// the one of the three that really is a tube.
const A320_FUSELAGE = [
  [17.05, 0.15, 0.50], [16.6, 0.65, 0.42], [15.8, 1.20, 0.28], [14.5, 1.70, 0.12],
  [12.5, 1.97, 0.02], [10.0, 2.07, 0.0], [2.0, 2.07, 0.0], [-7.0, 2.07, 0.0],
  [-10.5, 2.03, 0.06], [-13.0, 1.88, 0.28], [-15.5, 1.50, 0.70], [-18.0, 0.95, 1.20],
  [-20.0, 0.35, 1.60], [-20.5, 0.12, 1.70],
];

// The wing, in one place because the engines hang off it: leading edge at the
// root, chord, how far aft and how far up the tip goes, and the semi-span.
// 27 degrees of leading-edge sweep over 17.9 m and five degrees of dihedral.
//
// The root sits 0.72 m under the centreline and not lower, and that is the
// number the whole arrangement hangs on. An A320's wing box passes just below
// the cabin floor, the cabin floor is a few centimetres below the centreline,
// and the engine is slung so that the top of the nacelle very nearly touches
// the wing's lower surface. Draw the wing where a low-wing aeroplane looks
// like it ought to be — a metre and a half down — and the nacelle goes
// straight through it.
const A320_WING = {
  rootX: 4.07, rootChord: 6.6, rootZ: -0.72, tipY: 17.9, sweep: 9.12, dihedral: 1.57,
};

/** One of the A320's two engines, slung under and well ahead of the wing. */
function a320Engine(side, fraction, { radius, length, drop }) {
  const w = A320_WING;
  const y = side * w.tipY * fraction;
  const leadingEdge = w.rootX - w.sweep * fraction;
  const wingZ = w.rootZ + w.dihedral * fraction;
  const z = wingZ - drop;
  const front = leadingEdge + radius * 2.0;
  return [
    ...nacelle({ front, length, radius, y, z }),
    // Pylon: a slab from the top of the nacelle up into the wing.
    ...box(
      [front - length * 0.8, front - length * 0.05],
      [y - 0.35, y + 0.35],
      [z + radius * 0.6, wingZ + 0.3],
    ),
  ];
}

export const SHAPES = {
  pc24: () => [
    { colour: WHITE, faces: loft(PC24_FUSELAGE.map(([x, r, z]) => ring(x, r, z, SIDES, 0.92))) },
    {
      colour: WHITE,
      faces: panel({
        rootX: 1.5, rootChord: 3.1, rootZ: -0.62, tipY: 8.5,
        sweep: 2.1, tipChord: 1.35, dihedral: 0.62, thick: 0.26,
      }),
    },
    {
      colour: TRIM,
      faces: upright(
        panel({
          // The fin, drawn as a wing standing on its root.
          rootX: -4.6, rootChord: 3.0, rootZ: 0.8, tipY: 3.5,
          sweep: 1.9, tipChord: 1.5, dihedral: 0, thick: 0.22, mirror: false,
        }),
        0.8,
      ),
    },
    {
      colour: WHITE,
      faces: panel({
        rootX: -6.3, rootChord: 1.7, rootZ: 4.3, tipY: 3.5,
        sweep: 0.8, tipChord: 0.95, dihedral: 0.1, thick: 0.18,
      }),
    },
    { colour: METAL, faces: [...pc24Engine(1.6), ...pc24Engine(-1.6)] },
    {
      colour: GLASS,
      // Windscreen: a short wedge over the nose.
      faces: loft([ring(6.6, 0.72, 0.35, SIDES, 0.5), ring(5.0, 0.8, 0.45, SIDES, 0.45)]),
    },
    {
      colour: TRIM,
      // Cheatline along the waist, a thin ring segment either side.
      faces: loft([ring(5.0, 1.0, -0.22, SIDES, 0.14), ring(-2.0, 1.02, -0.22, SIDES, 0.14)]),
    },
  ],

  a320: () => {
    const w = A320_WING;
    // 1.45 m below the wing at the engine station puts the nacelle's centre
    // 1.67 m under the fuselage centreline, where a320.xml hangs its engines,
    // and leaves 65 cm of daylight under it when parked.
    const engine = { radius: 1.18, length: 4.4, drop: 1.45 };
    return [
      { colour: WHITE, faces: loft(A320_FUSELAGE.map(([x, r, z]) => ring(x, r, z, SIDES))) },
      {
        colour: WHITE,
        faces: panel({
          rootX: w.rootX, rootChord: w.rootChord, rootZ: w.rootZ, tipY: w.tipY,
          sweep: w.sweep, tipChord: 1.6, dihedral: w.dihedral, thick: 0.55,
        }),
      },
      {
        // Sharklets: 2.4 m fins standing on the wing tip, which is 9.1 m aft
        // of the root and 1.6 m above it. They are the one feature that dates
        // the aeroplane — an A320 without them is a 1988 one.
        colour: WHITE,
        faces: [1, -1].flatMap((side) =>
          shift(
            upright(
              panel({
                rootX: 0, rootChord: 1.8, rootZ: 0, tipY: 2.4,
                sweep: 0.8, tipChord: 0.9, dihedral: 0, thick: 0.22, mirror: false,
              }),
              0,
            ),
            [w.rootX - w.sweep, side * w.tipY, w.rootZ + w.dihedral],
          ),
        ),
      },
      {
        colour: TRIM,
        faces: upright(
          panel({
            // The fin: 6.5 m of it, standing on the top of the fuselage.
            rootX: -11.0, rootChord: 5.5, rootZ: 1.8, tipY: 6.46,
            sweep: 3.6, tipChord: 2.6, dihedral: 0, thick: 0.7, mirror: false,
          }),
          1.8,
        ),
      },
      {
        colour: WHITE,
        faces: panel({
          // Horizontal stabiliser, 12.45 m across.
          rootX: -14.5, rootChord: 3.6, rootZ: 0.25, tipY: 6.2,
          sweep: 2.6, tipChord: 1.3, dihedral: 0.3, thick: 0.35,
        }),
      },
      {
        colour: METAL,
        faces: [1, -1].flatMap((side) => a320Engine(side, 0.321, engine)),
      },
      {
        colour: GLASS,
        // The flight deck, four metres back from the nose. On a narrowbody it
        // is on top of the fuselage rather than tucked inside it, which is
        // why the A320 has a brow and the A380 does not.
        faces: loft([
          ring(14.5, 1.45, 0.80, SIDES, 0.42),
          ring(12.5, 1.80, 0.70, SIDES, 0.36),
        ]),
      },
      {
        colour: TRIM,
        // One cheatline along the window line, inside the parallel middle of
        // the fuselage where the radius is known — the rule the A380's two
        // bands taught us.
        faces: loft([
          ring(11.0, 2.10, -0.45, SIDES, 0.06),
          ring(-8.0, 2.10, -0.45, SIDES, 0.06),
        ]),
      },
    ];
  },

  a380: () => {
    const w = A380_WING;
    // 2.33 m below the wing at that station puts the inboard nacelle's
    // centre 3.56 m under the fuselage centreline, where a380.xml hangs its
    // engines, and leaves 0.76 m of daylight under it when parked.
    const engine = { radius: 1.48, length: 7.3, drop: 2.33 };
    return [
      { colour: WHITE, faces: loft(A380_FUSELAGE.map(([x, r, z]) => ring(x, r, z, SIDES, 1.178))) },
      {
        colour: WHITE,
        faces: panel({
          rootX: w.rootX, rootChord: w.rootChord, rootZ: w.rootZ, tipY: w.tipY,
          sweep: w.sweep, tipChord: 4.0, dihedral: w.dihedral, thick: 1.3,
        }),
      },
      {
        // Winglets: short fins standing on the wing tip, which is 28 m aft of
        // the root and 3.6 m above it.
        colour: WHITE,
        faces: [1, -1].flatMap((side) =>
          shift(
            upright(
              panel({
                rootX: 0, rootChord: 3.6, rootZ: 0, tipY: 3.4,
                sweep: 1.4, tipChord: 2.0, dihedral: 0, thick: 0.35, mirror: false,
              }),
              0,
            ),
            [w.rootX - w.sweep, side * w.tipY, w.rootZ + w.dihedral],
          ),
        ),
      },
      {
        colour: TRIM,
        faces: upright(
          panel({
            // The fin: 14 m of it, standing on the top of the fuselage.
            rootX: -24.0, rootChord: 12.0, rootZ: 3.2, tipY: 14.2,
            sweep: 9.0, tipChord: 4.5, dihedral: 0, thick: 0.9, mirror: false,
          }),
          3.2,
        ),
      },
      {
        colour: WHITE,
        faces: panel({
          // Horizontal stabiliser, bigger than a 737's whole wing.
          rootX: -27.0, rootChord: 8.5, rootZ: 0.6, tipY: 15.2,
          sweep: 7.0, tipChord: 3.0, dihedral: 0.4, thick: 0.6,
        }),
      },
      {
        colour: METAL,
        faces: [1, -1].flatMap((side) => [
          ...a380Engine(side, 0.326, engine),
          ...a380Engine(side, 0.639, engine),
        ]),
      },
      {
        colour: GLASS,
        // The flight deck, eight metres back from the nose and tucked between
        // the two passenger decks.
        faces: loft([
          ring(34.0, 1.85, 1.5, SIDES, 0.40),
          ring(31.4, 2.75, 1.4, SIDES, 0.32),
        ]),
      },
      {
        colour: TRIM,
        // Two cheatlines, one along each deck. On this aeroplane that is not
        // decoration: a single band reads as a narrowbody with a very large
        // tail, and two is the only thing that says double-decker.
        //
        // Both stay inside the parallel middle of the fuselage, 24 m forward
        // of the centre of gravity to 16 m aft. The first version ran them up
        // to the flight deck, where the fuselage has narrowed to 2.3 m and a
        // 3.0 m band stands 70 cm proud of it: from above the aeroplane had a
        // navy blue blister on the nose. A band has to be drawn a few
        // centimetres outside the skin it sits on, which means it can only go
        // where the skin's radius is known — here, the part that does not
        // change.
        faces: [
          ...loft([
            ring(24.0, 3.60, -1.1, SIDES, 0.05),
            ring(-16.0, 3.55, -1.1, SIDES, 0.05),
          ]),
          ...loft([
            ring(24.0, 3.25, 2.0, SIDES, 0.05),
            ring(-14.0, 3.20, 2.0, SIDES, 0.05),
          ]),
        ],
      },
    ];
  },
  concorde: () => [
    { colour: WHITE, faces: loft(CONCORDE_FUSELAGE.map(([x, r, z]) => ring(x, r, z, SIDES, 1.15))) },
    {
      colour: WHITE,
      faces: CONCORDE_PANELS.flatMap((p) =>
        [1, -1].flatMap((side) =>
          shift(
            panel({
              rootX: p.rootX, rootChord: p.chord, rootZ: 0, tipY: side * p.tipY,
              sweep: p.sweep, tipChord: p.tipChord, dihedral: 0, thick: 0.55, mirror: false,
            }),
            [0, side * p.y0, -0.25],
          ),
        ),
      ),
    },
    {
      colour: TRIM,
      faces: upright(
        panel({
          // The fin: 7.5 m of it, standing on the top of the rear fuselage.
          rootX: -20.5, rootChord: 10.0, rootZ: 1.0, tipY: 7.5,
          sweep: 6.0, tipChord: 4.2, dihedral: 0, thick: 0.55, mirror: false,
        }),
        1.0,
      ),
    },
    { colour: METAL, faces: [1, -1].flatMap((side) => concordeEngines(side)) },
    {
      colour: GLASS,
      // The flight deck, 4.6 m back from the nose tip and small: four
      // windows, and the visor in front of them on the real aeroplane.
      faces: loft([
        ring(25.4, 0.62, 0.30, SIDES, 0.45),
        ring(23.4, 0.95, 0.30, SIDES, 0.38),
      ]),
    },
    {
      colour: TRIM,
      // One cheatline along the window line, inside the parallel middle of
      // the fuselage where the radius is known — the rule the A380's two
      // bands taught us.
      faces: loft([
        ring(13.0, 1.48, 0.25, SIDES, 0.06),
        ring(-14.0, 1.46, 0.25, SIDES, 0.06),
      ]),
    },
  ],
};


// Concorde. The fuselage is 61.66 m of it and 2.88 m across, which is the
// proportion that makes the aeroplane look like what it is: as long as an
// A380 and a third of the width. Stations run from the drooped nose tip at
// +29.2 m — the centre of gravity sits 29.2 m aft of the nose — to the tail
// at -32.5. The nose is drawn down because at rest it IS down: 5 degrees for
// taxi, 12.5 for the approach, and only up at speed.
const CONCORDE_FUSELAGE = [
  [29.2, 0.05, -0.62], [27.6, 0.22, -0.45], [25.6, 0.48, -0.22], [23.0, 0.82, -0.05],
  [19.5, 1.14, 0.0], [14.0, 1.36, 0.0], [6.0, 1.44, 0.0], [-4.0, 1.44, 0.0],
  [-12.0, 1.42, 0.05], [-19.0, 1.28, 0.2], [-24.5, 1.00, 0.45], [-29.0, 0.58, 0.75],
  [-32.5, 0.12, 0.98],
];

// The ogee delta, as three panels sharing one trailing edge.
//
// A delta is one triangle and this wing is not: the leading edge starts at 78
// degrees of sweep against the fuselage, relaxes to 61 at mid-span and holds
// it to the tip, and the curve between the two is the whole point of the
// shape — it is what fixes the vortices in place so that they lift the wing
// instead of coming and going. Three straight panels is the least that reads
// as that curve.
//
// Every panel's trailing edge is at the same station, -25.8 m, which is what
// makes the three one wing: the root chord is 42 m, and 42 m of root chord on
// a 25.6 m span is why this aeroplane has an aspect ratio of 1.83.
const CONCORDE_PANELS = [
  { y0: 0.0, rootX: 16.2, chord: 42.0, tipY: 4.0, sweep: 18.2, tipChord: 23.8 },
  { y0: 4.0, rootX: -2.0, chord: 23.8, tipY: 5.0, sweep: 9.0, tipChord: 14.8 },
  { y0: 9.0, rootX: -11.0, chord: 14.8, tipY: 3.8, sweep: 6.5, tipChord: 8.0 },
];

/**
 * One of the two engine boxes, each holding two Olympus side by side.
 *
 * Not nacelles: on this aeroplane the engines are buried in a rectangular
 * box under the wing with a two-dimensional variable intake at the front,
 * and a round pod would be the wrong aeroplane. The box is 1.4 m deep with
 * its centre 1.8 m below the fuselage centreline, where concorde.xml hangs
 * the engines, which leaves 70 cm of daylight under it when parked.
 */
const concordeEngines = (side) => [
  ...box([-24.0, -8.0], [side * 1.1, side * 4.4], [-2.5, -1.1]),
  // The intake lips, a little deeper than the box and a little shorter, so
  // the front of it reads as an intake rather than as a cut-off beam.
  ...box([-8.6, -7.6], [side * 1.2, side * 4.3], [-2.4, -1.2]),
];

/** A wheel, or an axle's worth of them: a short cylinder lying across. */
function wheel(x, [y0, y1], z, radius) {
  const n = 14;
  const at = (i, y) => {
    const a = (i / n) * 2 * Math.PI;
    return [x + radius * Math.sin(a), y, z + radius * Math.cos(a)];
  };
  const faces = [];
  for (let i = 0; i < n; i += 1) faces.push([at(i + 1, y0), at(i + 1, y1), at(i, y1), at(i, y0)]);
  faces.push(Array.from({ length: n }, (_, i) => at(i, y1)));
  faces.push(Array.from({ length: n }, (_, i) => at(n - i, y0)));
  return faces;
}

// The undercarriage, where the flight model has its wheels (the BOGEY
// contacts in public/fdm/aircraft, metres from the centre of gravity) and as
// low as the aeroplane stands on them. Left out until 2026-12-26, when the
// film of a flight showed a landing from beside the runway, on nothing.
// x, half track, top of the leg; wheel radius and width; axles; gap between
// the two wheels of an axle.
const GEAR = {
  pc24: { down: -1.9, nose: { x: 4.85, top: -0.6, r: 0.22, w: 0.16, gap: 0.1, axles: [0] }, main: { x: -0.61, y: 1.78, top: -0.6, r: 0.33, w: 0.2, gap: 0.14, axles: [0] } },
  a320: { down: -3.5, nose: { x: 11.99, top: -1.5, r: 0.38, w: 0.22, gap: 0.26, axles: [0] }, main: { x: -0.84, y: 3.78, top: -1, r: 0.58, w: 0.42, gap: 0.5, axles: [0] } },
  a380: { down: -5.68, nose: { x: 28.78, top: -2.8, r: 0.62, w: 0.45, gap: 0.6, axles: [0] }, main: { x: -3.12, y: 5.6, top: -1.6, r: 0.7, w: 0.5, gap: 0.9, axles: [-1.7, 0, 1.7] } },
  concorde: { down: -2.76, nose: { x: 16.26, top: -1, r: 0.4, w: 0.25, gap: 0.3, axles: [0] }, main: { x: -1.78, y: 3.86, top: -0.8, r: 0.6, w: 0.4, gap: 0.4, axles: [-0.85, 0.85] } },
};
const TYRE = Color.fromCssColorString('#1b1c1e');
function undercarriage(shape) {
  const { down, nose, main } = GEAR[shape] ?? GEAR.pc24;
  const legs = [];
  const tyres = [];
  const leg = ({ x, top, r, w, gap, axles }, y) => {
    const axle = down + r;
    const thick = r * 0.28;
    legs.push(...box([x - thick, x + thick], [y - thick, y + thick], [axle, top]));
    legs.push(...box([x + Math.min(...axles) - thick * 0.6, x + Math.max(...axles) + thick * 0.6], [y - gap / 2, y + gap / 2], [axle - thick * 0.6, axle + thick * 0.6]));
    for (const a of axles) {
      for (const side of [-1, 1]) {
        const inner = y + (side * gap) / 2;
        tyres.push(...wheel(x + a, side > 0 ? [inner, inner + w] : [inner - w, inner], axle, r));
      }
    }
  };
  leg(nose, 0);
  leg(main, main.y);
  leg(main, -main.y);
  return [{ colour: METAL, faces: legs }, { colour: TYRE, faces: tyres }];
}

// ---- the finished models --------------------------------------------------
//
// The plates above are what stands there until one of these has arrived, and
// for the types that have none yet.
//
// `down`: how far the wheels hang under the centre of gravity with nothing on
// them; `legs` where they touch, [x right, y forward]. `turn` puts a model
// that is not written in the body frame into it.
const MODELS = {
  pc24: {
    url: 'fly/own/pc24.glb', shadow: 'fly/own/pc24-shadow.png', shadowM: 20,
    down: 2.02, travel: 0.4,
    legs: { noseLeg: [0, 6.6], mainL: [-1.72, -0.25], mainR: [1.72, -0.25] },
    wheels: { noseWheel: ['noseLeg', 0.23], wheelL: ['mainL', 0.31], wheelR: ['mainR', 0.31] },
  },
};

/**
 * How far the ground pushes a leg in, in metres: where its wheel would hang
 * with nothing under it, against where the ground is.
 *
 * Read off the attitude and the height rather than off the flight model's
 * struts, so that the film of a flight, which only kept those, has the same
 * wheels. The legs used to be drawn at one length: braking put the nose down
 * and the nosewheel ran along inside the runway. Joris, 2026-12-28.
 *
 * @param {number} agl  the centre of gravity above the ground
 * @param {[number, number]} leg  [x right, y forward]
 */
export function strutPush(agl, pitch, bank, [x, y], down, travel) {
  if (!Number.isFinite(agl)) return 0;
  const upright = Math.max(0.5, Math.cos(pitch) * Math.cos(bank));
  const above = agl + y * Math.sin(pitch) - x * Math.sin(bank) * Math.cos(pitch) - down * upright;
  return Math.max(0, Math.min(travel, -above / upright));
}

const DEG = Math.PI / 180;

// How far off the drawn ground may be and still be believed. The globe
// answers from the tile it has, and before the fine one has arrived that is
// a triangle a hundred kilometres wide: -1,096 m at Fuerteventura.
const LIFT_MAX_M = 3;
const LIFT_BELOW_M = 25; // height of the wheels at which it has faded out

/**
 * Puts the aeroplane on the ground that is drawn.
 *
 * It rolls on a runway with the terrain model's noise taken out (strip.js,
 * field.js), and what is on the screen still has that noise in it: 0.6 m
 * under the wheels and 1.2 m further on at Le Bourget 07, measured
 * 2026-12-28. So near the ground everything you see of the aeroplane, the
 * eye in the cockpit included, is moved by the difference, and each leg by
 * what is left of it where that leg stands.
 *
 * @param {(lat: number, lon: number) => number|undefined} drawn
 * @param {(lat: number, lon: number) => number} rolled
 */
export function createStance(drawn, rolled) {
  let lift = 0;
  let legs = {};
  let at = null;
  const off = (lat, lon) => {
    const d = drawn(lat, lon) - rolled(lat, lon);
    return Math.abs(d) < LIFT_MAX_M ? d : null;
  };
  return {
    get lift() { return lift; },
    get legs() { return legs; },
    update(a, wheels, spots, dt) {
      const far = !at || Math.abs(a.lat - at.lat) > 0.01 || Math.abs(a.lon - at.lon) > 0.01;
      at = { lat: a.lat, lon: a.lon };
      const weight = Math.max(0, Math.min(1, 1.2 - wheels / LIFT_BELOW_M));
      const here = weight ? off(a.lat, a.lon) : 0;
      const want = (here ?? 0) * weight;
      const k = far ? 1 : 1 - Math.exp(-dt * 6);
      lift += (want - lift) * k;
      const next = {};
      for (const [name, [x, y]] of Object.entries(spots ?? {})) {
        let d = 0;
        if (weight && here !== null && wheels < 3) {
          const north = y * Math.cos(a.heading) - x * Math.sin(a.heading);
          const east = y * Math.sin(a.heading) + x * Math.cos(a.heading);
          const spot = [a.lat + north / 111320, a.lon + east / (111320 * Math.cos(a.lat * DEG))];
          const there = off(...spot);
          // The runway's own slope as well: the flight model stands level on
          // the one height it is given, and at Fuerteventura the nosewheel is
          // seven centimetres further up the hill than the wheels behind it.
          if (there !== null) d = there + rolled(...spot) - rolled(a.lat, a.lon) - lift;
        }
        next[name] = (legs[name] ?? 0) + (d - (legs[name] ?? 0)) * k;
      }
      legs = next;
    },
  };
}

/** The working parts of a model: hinges, legs, wheels and fans. */
function rig(model, spec) {
  const parts = {};
  const part = (name) => {
    const node = model.getNode(name);
    if (node) parts[name] = { node, home: Matrix4.clone(node.originalMatrix) };
  };
  ['aileronL', 'aileronR', 'flapL', 'flapR', 'elevatorL', 'elevatorR', 'rudder', 'brakeL', 'brakeR', 'fanL', 'fanR',
    ...Object.keys(spec.legs), ...Object.keys(spec.wheels)].forEach(part);
  const m3 = new Matrix3();
  const turnOf = { x: Matrix3.fromRotationX, y: Matrix3.fromRotationY, z: Matrix3.fromRotationZ };
  const spun = (axis, angle, at = Cartesian3.ZERO) => Matrix4.fromRotationTranslation(turnOf[axis](angle, m3), at, new Matrix4());
  const set = (name, matrix) => { if (parts[name]) parts[name].node.matrix = matrix; };
  const hinge = (name, angle, slide = null) => {
    const p = parts[name];
    if (!p || Math.abs((p.last ?? 0) - angle) < 1e-4) return;
    p.last = angle;
    set(name, Matrix4.multiply(p.home, spun('x', angle, slide ?? undefined), new Matrix4()));
  };
  let fan = 0;
  let steer = 0;
  const roll = {};
  return (a, dt, gear) => {
    const s = a.surfaces ?? {};
    hinge('aileronL', s.aileronL ?? 0);
    hinge('aileronR', s.aileronR ?? 0);
    hinge('elevatorL', s.elevator ?? 0);
    hinge('elevatorR', s.elevator ?? 0);
    // A positive rudder swings the nose left, so its trailing edge goes left.
    hinge('rudder', -(s.rudder ?? 0));
    const flap = (a.flapDeg ?? 0) * DEG;
    // A Fowler flap runs back and down before it hangs.
    const out = Math.min(1, flap / (15 * DEG));
    hinge('flapL', flap, new Cartesian3(0, -0.16 * out, -0.03 * out));
    hinge('flapR', flap, new Cartesian3(0, -0.16 * out, -0.03 * out));
    hinge('brakeL', -(s.brake ?? 0) * 50 * DEG);
    hinge('brakeR', -(s.brake ?? 0) * 50 * DEG);
    // Not the real three hundred turns a second: at sixty pictures a second
    // that is a fan standing still. This is what the eye makes of it.
    fan = (fan + dt * (3 + 23 * (a.throttle ?? 0))) % (Math.PI * 2);
    for (const name of ['fanL', 'fanR']) if (parts[name]) set(name, Matrix4.multiply(parts[name].home, spun('y', fan), new Matrix4()));

    steer += ((a.onGround ? s.steer ?? 0 : 0) - steer) * Math.min(1, dt * 6);
    const legs = {};
    for (const [name, at] of Object.entries(spec.legs)) {
      const p = parts[name];
      if (!p) continue;
      p.node.show = gear > 0.02;
      const push = strutPush((a.agl ?? NaN) - (a.legGround?.[name] ?? 0), a.pitch ?? 0, a.bank ?? 0, at, spec.down, spec.travel) * (gear > 0.99 ? 1 : 0);
      const away = 1 - gear;
      // The mains fold inwards under the cabin, the nose leg back.
      const turn = name === 'noseLeg'
        ? Matrix4.multiply(spun('z', -steer * 45 * DEG), spun('x', -away * 95 * DEG), new Matrix4())
        : spun('y', Math.sign(at[0]) * away * 88 * DEG);
      const home = Cartesian3.fromElements(p.home[12], p.home[13], p.home[14] + push);
      legs[name] = Matrix4.multiply(Matrix4.fromTranslation(home), turn, new Matrix4());
      set(name, legs[name]);
    }
    for (const [name, [leg, radius]] of Object.entries(spec.wheels)) {
      const p = parts[name];
      if (!p || !legs[leg]) continue;
      p.node.show = gear > 0.02;
      // Rolling with the ground, and running down after the wheels leave it.
      p.speed = a.onGround ? (a.groundSpeed ?? a.speed ?? 0) / radius : (p.speed ?? 0) * Math.exp(-dt * 0.4);
      roll[name] = ((roll[name] ?? 0) - p.speed * dt) % (Math.PI * 2);
      const h = parts[leg].home;
      const offset = new Cartesian3(p.home[12] - h[12], p.home[13] - h[13], p.home[14] - h[14]);
      set(name, Matrix4.multiply(legs[leg], spun('x', roll[name], offset), new Matrix4()));
    }
  };
}

// The aeroplane's shadow. Cesium's own shadow maps shade the whole scene to
// get this one, so it is a picture of the outline, laid on the ground where
// the sun throws it. Above SHADOW_TOP_M it is gone: by then it is soft, and
// the ground under it need not be flat.
const SHADOW_TOP_M = 90;
function createShadow(viewer, spec, sunlight) {
  const material = new Material({
    fabric: {
      uniforms: { image: spec.shadow, strength: 0.5 },
      source: `czm_material czm_getMaterial(czm_materialInput m) {
        czm_material o = czm_getDefaultMaterial(m);
        o.diffuse = vec3(0.0);
        o.alpha = texture(image, m.st).r * strength;
        return o;
      }`,
    },
    translucent: true,
  });
  const primitive = viewer.scene.primitives.add(new Primitive({
    geometryInstances: new GeometryInstance({ geometry: new PlaneGeometry({ vertexFormat: VertexFormat.POSITION_AND_ST }) }),
    appearance: new MaterialAppearance({
      material, flat: true, faceForward: true, translucent: true, materialSupport: MaterialAppearance.MaterialSupport.TEXTURED,
      renderState: { depthMask: false, polygonOffset: { enabled: true, factor: -4, units: -8 }, cull: { enabled: false } },
    }),
    asynchronous: false,
    show: false,
  }));
  const frame = new Matrix4();
  const inverse = new Matrix4();
  const sun = new Cartesian3();
  const icrf = new Matrix3();
  return {
    primitive,
    update(position, heading, bank, agl, on) {
      if (!on || !(agl < SHADOW_TOP_M)) { primitive.show = false; return; }
      const time = viewer.clock?.currentTime ?? JulianDate.now();
      Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(time, sun);
      Matrix3.multiplyByVector(Transforms.computeTemeToPseudoFixedMatrix(time, icrf), sun, sun);
      Cartesian3.normalize(sun, sun);
      bodyFrame(position, heading, 0, 0, frame);
      const s = Matrix4.multiplyByPointAsVector(Matrix4.inverseTransformation(frame, inverse), sun, new Cartesian3());
      // Direct sun through whatever cloud there is; none of it, and only the
      // dark under a standing aeroplane is left, straight down.
      const direct = CesiumMath.clamp(s.z / 0.12, 0, 1) * CesiumMath.clamp(sunlight(), 0, 1);
      const near = CesiumMath.clamp(1 - agl / 6, 0, 1);
      const strength = Math.max(0.6 * direct * (1 - agl / SHADOW_TOP_M), 0.32 * near);
      primitive.show = strength > 0.02;
      if (!primitive.show) return;
      material.uniforms.strength = strength;
      // The body and the wings stand about a metre and a half up on the ground.
      const drop = Math.min(3.5, 1 / Math.max(0.05, s.z)) * direct * Math.max(0, agl - 0.5);
      const m = Matrix4.multiply(frame, Matrix4.fromTranslation(new Cartesian3(-s.x * drop, -s.y * drop, -agl + 0.05)), new Matrix4());
      const size = spec.shadowM;
      primitive.modelMatrix = Matrix4.multiplyByScale(m, new Cartesian3(size * Math.max(0.2, Math.abs(Math.cos(bank))), size, 1), new Matrix4());
    },
  };
}

/**
 * Puts an aeroplane in the scene and hands back the handle that flies it.
 * `shape` names an entry in SHAPES; anything else gets the PC-24.
 *
 * @param {{asset?: (path: string) => string, sunlight?: () => number}} [options]
 *   `asset` turns a path under public/ into an address; without it there is
 *   no finished model. `sunlight` is how much of the sun gets through, 0..1.
 */
export function addAircraft(viewer, shape = 'pc24', { asset = null, sunlight = () => 1 } = {}) {
  const parts = (SHAPES[shape] ?? SHAPES.pc24)();

  const draw = (list) => viewer.scene.primitives.add(new Primitive({
    geometryInstances: list.map((part) => new GeometryInstance({
      geometry: mesh(part.faces),
      attributes: { color: ColorGeometryInstanceAttribute.fromColor(part.colour) },
    })),
    appearance: new PerInstanceColorAppearance({ translucent: false, flat: false }),
    asynchronous: false,
  }));
  const primitive = draw(parts);
  const gear = draw(undercarriage(shape));
  let visible = true;
  let down = true;
  let gearAt = 1;
  let last = 0;

  // The finished one is a megabyte and a half and most flights begin in the
  // cockpit, so it is fetched when somebody first looks from outside.
  const spec = asset ? MODELS[shape] : null;
  let fine = null; // { model, move, shadow }
  let asked = false;
  async function fetchFine() {
    if (asked || !spec) return;
    asked = true;
    try {
      const model = viewer.scene.primitives.add(await Model.fromGltfAsync({
        url: asset(spec.url), upAxis: Axis.Z, forwardAxis: Axis.X, modelMatrix: primitive.modelMatrix, show: true,
      }));
      // At full strength the ground's reflection turns the navy belly white,
      // and with none of it the bare metal is black.
      model.imageBasedLighting.imageBasedLightingFactor = new Cartesian2(1, 0.3);
      const shadow = createShadow(viewer, { ...spec, shadow: asset(spec.shadow) }, sunlight);
      const start = () => {
        fine = { model, move: rig(model, spec), shadow };
        show();
      };
      if (model.ready) start(); else model.readyEvent.addEventListener(start);
    } catch (error) {
      console.warn(`The aeroplane's model did not load; flying the plain one. ${error.message}`);
    }
  }
  function show() {
    primitive.show = visible && !fine;
    gear.show = visible && down && !fine;
    if (fine) fine.model.show = visible;
  }

  const matrix = new Matrix4();
  return {
    primitive,
    /** Where its wheels stand, once the finished model is there. */
    get legs() { return fine && visible ? spec.legs : null; },
    /** For a test: the finished model once it stands there, or null. */
    get model() { return fine?.model ?? null; },
    get shadow() { return fine?.shadow.primitive ?? null; },
    /**
     * @param {object} [state] the aircraft as the flight model reports it:
     *   agl, flapDeg, gearPos, throttle, groundSpeed, onGround, surfaces.
     */
    update(position, heading, pitch, roll, state = null) {
      primitive.modelMatrix = Matrix4.clone(bodyFrame(position, heading, pitch, roll, matrix));
      gear.modelMatrix = primitive.modelMatrix;
      if (!fine) return;
      const now = performance.now();
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      fine.shadow.update(position, heading, roll, state?.agl ?? Infinity, visible);
      if (!visible) return;
      fine.model.modelMatrix = primitive.modelMatrix;
      // Six seconds of travel; the film knows only out or away.
      const want = down ? 1 : 0;
      gearAt = Number.isFinite(state?.gearPos) ? state.gearPos : gearAt + Math.max(-dt / 6, Math.min(dt / 6, want - gearAt));
      fine.move({ ...state, pitch, bank: roll }, dt, gearAt);
    },
    setVisible(on) {
      visible = on;
      if (on) fetchFine();
      show();
    },
    /** Out or away; the plain one has nothing in between. */
    setGear(out) {
      if (out === down) return;
      down = out;
      show();
    },
  };
}
