// The shape of a ship: three of them in one mesh, and the lamps they carry.
//
// Counted in half-beams across, half-lengths along and freeboards up, so one
// mesh does for every size. Eight numbers a corner: position, normal, which
// part it is and which kind of ship it belongs to; the shader folds away the
// corners of the other two kinds. For a lamp the normal is the corner of the
// little square it is drawn as.
export const PART = { hull: 0, deck: 1, house: 2, cargo: 3, funnel: 4, white: 5, red: 6, green: 7 };
export const MESH_FLOATS = 8;

export function shipMesh() {
  const v = [];
  const index = [];
  let kind = 0;
  const face = (corners, normal, part) => {
    const at = v.length / MESH_FLOATS;
    for (const c of corners) v.push(...c, ...normal, part, kind);
    for (let i = 2; i < corners.length; i += 1) index.push(at, at + i - 1, at + i);
  };
  /** An outline, anticlockwise from above, stood up from z0 to z1. */
  const prism = (outline, z0, z1, part, top = part) => {
    outline.forEach(([ax, ay], i) => {
      const [bx, by] = outline[(i + 1) % outline.length];
      const long = Math.hypot(bx - ax, by - ay);
      face([[ax, ay, z0], [bx, by, z0], [bx, by, z1], [ax, ay, z1]], [(by - ay) / long, (ax - bx) / long, 0], part);
    });
    face(outline.map(([x, y]) => [x, y, z1]), [0, 0, 1], top);
  };
  const box = (x, y0, y1, z0, z1, part, top) => prism([[-x, y0], [x, y0], [x, y1], [-x, y1]], z0, z1, part, top);
  const lamp = (x, y, z, part) => face([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(() => [x, y, z]), [0, 0, 0], part);
  const lamps = (mast, bridge) => {
    const first = v.length;
    lamp(0, mast[0], mast[1], PART.white);
    lamp(-1, bridge[0], bridge[1], PART.red);
    lamp(1, bridge[0], bridge[1], PART.green);
    lamp(0, -0.98, 1.2, PART.white);
    for (let i = first, k = 0; i < v.length; i += MESH_FLOATS, k += 1) {
      const [sx, sy] = [[-1, -1], [1, -1], [1, 1], [-1, 1]][k % 4];
      v[i + 3] = sx;
      v[i + 4] = sy;
    }
  };

  // A freighter: a long hull, the bridge aft, and boxes or hatches before it.
  prism([[-0.85, -1], [0.85, -1], [1, -0.88], [1, 0.72], [0.62, 0.9], [0, 1], [-0.62, 0.9], [-1, 0.72]], 0, 1, PART.hull, PART.deck);
  box(0.92, -0.86, -0.76, 1, 3.4, PART.house);
  box(0.3, -0.94, -0.88, 1, 3.1, PART.funnel);
  for (let bay = 0; bay < 7; bay += 1) box(0.94, -0.7 + bay * 0.2, -0.7 + bay * 0.2 + 0.17, 1, 2.3 + ((bay * 5) % 3) * 0.25, PART.cargo);
  lamps([0.8, 2.6], [-0.8, 3]);

  // A ferry: white, decks nearly from end to end.
  kind = 1;
  prism([[-0.9, -1], [0.9, -1], [1, -0.9], [1, 0.6], [0.6, 0.88], [0, 1], [-0.6, 0.88], [-1, 0.6]], 0, 1, PART.hull, PART.deck);
  box(0.95, -0.88, 0.62, 1, 2.3, PART.house);
  box(0.8, -0.7, 0.52, 2.3, 3.1, PART.house);
  box(0.28, -0.5, -0.36, 3.1, 4.2, PART.funnel);
  lamps([0.35, 4], [0.45, 3]);

  // A fishing boat.
  kind = 2;
  prism([[-0.85, -1], [0.85, -1], [1, -0.6], [1, 0.3], [0.6, 0.75], [0, 1], [-0.6, 0.75], [-1, 0.3]], 0, 1, PART.hull, PART.deck);
  box(0.6, -0.05, 0.4, 1, 2.5, PART.house);
  box(0.1, -0.2, -0.14, 1, 4, PART.funnel);
  lamps([-0.17, 4], [0.2, 2.5]);

  return { vertices: new Float32Array(v), indices: new Uint16Array(index) };
}
