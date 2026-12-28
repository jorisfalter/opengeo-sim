// The shape of a pylon, a wire, a mast and a wind turbine, as ribbons.
//
// A ribbon is a line with a width, which the shader in pylons.js turns to
// face whoever looks at it. Seen from any side a round or square bar is a
// line with a width too, so a beam costs four corners instead of sixteen,
// and a field with two hundred pylons round it stays under a hundred
// thousand. Metres, [east, north, up] from the foot. No Cesium in here:
// scripts/test-pylons.mjs measures it.

export const KIND = { steel: 0, wire: 1, lamp: 2, tube: 3, blade: 4, nacelle: 5 };

const LAMP_FROM_M = 60; // lower than this nobody has to light it

/**
 * Pylons come in two shapes here: three arms a side for two circuits, which
 * is most of the world's, and one wide arm for a single circuit. A line that
 * does not say how many cables it has gets the first.
 */
export const shapeOf = (cables) => (cables > 0 && cables < 6 ? 'flat' : 'double');

const ARMS = {
  double: [[0.62, 0.15], [0.76, 0.185], [0.90, 0.14]], // height, reach, as shares of the pylon's height
  flat: [[0.84, 0.24]],
};
const STRING = 0.05; // the insulators, likewise

/** Where the wires hang, [across, up] in metres: left ones first, then right, then the earth wire on top. */
export function hooks(height, shape) {
  const arms = ARMS[shape];
  const at = (side) => arms.map(([z, reach]) => [side * reach * height, (z - STRING) * height]);
  const middle = shape === 'flat' ? [[0, (0.84 - STRING) * height]] : [];
  return [...at(-1), ...middle, ...at(1), [0, height]];
}

/** Half the width of the pylon's body at a share `t` of its height. */
const girth = (t, height) => height * (t < 0.6 ? 0.085 + (0.022 - 0.085) * (t / 0.6) : 0.022 + (0.006 - 0.022) * ((t - 0.6) / 0.4));

/**
 * @param {number} height
 * @param {string} shape  of `shapeOf`
 * @param {number[]} dir  the way the line runs, [east, north], unit length
 * @param {boolean} plain half the bracing, for a touch screen
 * @returns {{a: number[], b: number[], w: number, w2: number, kind: number}[]} `w` is half the width
 */
export function pylon(height, shape, dir, plain = false) {
  const out = [];
  const [e, n] = dir;
  // Local: x across the line (where the arms are), y along it, z up.
  const at = ([x, y, z]) => [x * n + y * e, -x * e + y * n, z];
  const thick = Math.max(0.6, height / 45);
  const bar = (a, b, w) => out.push({ a: at(a), b: at(b), w: w * thick, w2: w * thick, kind: KIND.steel });
  const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
  const levels = [0, 0.2, 0.36, 0.49, 0.6, 0.8, 1];
  const corner = (i, t) => {
    const g = girth(t, height);
    // Two metres into the ground: the terrain under it is a little off.
    return [corners[i % 4][0] * g, corners[i % 4][1] * g, t === 0 ? -2 : t * height];
  };
  for (let i = 0; i < 4; i += 1) {
    bar(corner(i, 0), corner(i, 0.6), 0.13);
    bar(corner(i, 0.6), corner(i, 1), 0.09);
    for (let l = 1; l < levels.length; l += 1) {
      const [low, high] = [levels[l - 1], levels[l]];
      bar(corner(i, low), corner(i + 1, high), 0.055);
      if (!plain && low < 0.6) bar(corner(i + 1, low), corner(i, high), 0.055);
    }
  }
  for (const [z, reach] of ARMS[shape]) {
    for (const side of [-1, 1]) {
      const g = girth(z, height);
      const tip = [side * reach * height, 0, z * height];
      bar([side * g, g, z * height], tip, 0.075);
      bar([side * g, -g, z * height], tip, 0.075);
      bar([side * g * 0.8, 0, (z + 0.055) * height], tip, 0.065);
      bar(tip, [tip[0], 0, (z - STRING) * height], 0.10);
    }
    if (shape === 'flat') bar([0, 0, z * height], [0, 0, (z - STRING) * height], 0.10);
  }
  return out;
}

/** Which hook of the one goes to which of the other, when a line changes shape. */
export function pairsOf(from, to) {
  const n = Math.max(from, to) - 1; // the last is the earth wire
  const pairs = Array.from({ length: n }, (_, k) => [Math.floor((k * (from - 1)) / n), Math.floor((k * (to - 1)) / n)]);
  return [...pairs, [from - 1, to - 1]];
}

/** How far a wire hangs through over so many metres, and never to the ground. */
export const sagOf = (span, low) => Math.min(0.00008 * span * span + 0.008 * span, Math.max(0, low - 7));

/** A radio mast: a slim lattice, held up by guys when it is a tall one. */
export function mast(height) {
  const out = [];
  const guyed = height > 90;
  const foot = guyed ? 0.9 : Math.max(0.35, height * 0.035);
  const top = guyed ? 0.9 : 0.35;
  const at = (i, t) => {
    const r = foot + (top - foot) * t;
    const turn = (i % 3) * (Math.PI * 2 / 3);
    return [Math.sin(turn) * r, Math.cos(turn) * r, t === 0 ? -2 : t * height];
  };
  const panels = Math.min(12, Math.max(4, Math.round(height / 9)));
  for (let i = 0; i < 3; i += 1) {
    out.push({ a: at(i, 0), b: at(i, 1), w: 0.07, w2: 0.05, kind: KIND.steel });
    for (let l = 0; l < panels; l += 1) out.push({ a: at(i, l / panels), b: at(i + 1, (l + 1) / panels), w: 0.035, w2: 0.035, kind: KIND.steel });
    // The aerials: three upright panels near the top.
    const turn = i * (Math.PI * 2 / 3) + 0.5;
    const [x, y] = [Math.sin(turn) * (top + 0.5), Math.cos(turn) * (top + 0.5)];
    out.push({ a: [x, y, height - 4], b: [x, y, height - 1.8], w: 0.17, w2: 0.17, kind: KIND.tube });
    if (guyed) {
      for (const t of [0.55, 0.95]) {
        out.push({ a: [Math.sin(turn) * height * 0.5, Math.cos(turn) * height * 0.5, 0], b: at(i, t), w: 0.02, w2: 0.02, kind: KIND.wire });
      }
    }
  }
  out.push({ a: [0, 0, height], b: [0, 0, height + 2.5], w: 0.04, w2: 0.02, kind: KIND.steel });
  if (height >= LAMP_FROM_M) out.push({ a: [0, 0, height + 2.4], b: [0, 0, height + 3.4], w: 0.5, w2: 0.5, kind: KIND.lamp });
  return out;
}

/**
 * A wind turbine. The tower stands still; the blades and the housing behind
 * them are given from the hub, because the shader turns them: `a` and `b`
 * are then [distance out, angle at rest, radians a second], and for the
 * housing [distance along the shaft, 0, 0].
 */
export function turbine(hub, rotor, seed = 0) {
  const r = rotor / 2;
  // Blade tips do some 65 m/s in a good wind, whatever the size.
  const spin = Math.min(6, 65 / r) * (0.92 + 0.16 * seed);
  const out = [
    { a: [0, 0, -2], b: [0, 0, hub], w: Math.max(0.12, rotor * 0.024), w2: Math.max(0.08, rotor * 0.013), kind: KIND.tube },
    { a: [-rotor * 0.05, 0, 0], b: [rotor * 0.045, 0, 0], w: rotor * 0.02, w2: rotor * 0.018, kind: KIND.nacelle },
  ];
  for (let i = 0; i < 3; i += 1) {
    const rest = seed * 6.283 + (i * Math.PI * 2) / 3;
    out.push({ a: [0, rest, spin], b: [r * 0.22, rest, spin], w: rotor * 0.009, w2: rotor * 0.017, kind: KIND.blade });
    out.push({ a: [r * 0.22, rest, spin], b: [r, rest, spin], w: rotor * 0.017, w2: rotor * 0.003, kind: KIND.blade });
  }
  if (hub >= LAMP_FROM_M) out.push({ a: [0, 0, hub + rotor * 0.02], b: [0, 0, hub + rotor * 0.02 + 1], w: 0.5, w2: 0.5, kind: KIND.lamp });
  return out;
}
