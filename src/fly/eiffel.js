// The Eiffel Tower, as beams.
//
// Joris flew eight hundred metres past it on Christmas Day at 650 ft, with
// nearly half of it above him, and saw nothing. The building data does know
// it, as one solid block 99 m square and 330 m high, or 9 m high from further
// off. So it is built here from its published dimensions: no download, and
// nobody's model to license.
//
// Plain numbers and no Cesium, so scripts/test-eiffel.mjs can measure it.
// Metres, x and y along the sides of the base, z up from the esplanade.

// Height, half the width over the outside, and the side of one leg.
// 125 m across the feet, 70.7 at the first floor (57.6 m), 41 at the second
// (115.7), and the four legs run together a third of the way up from there.
const PROFILE = [
  [0, 62.4, 25], [57.6, 34.2, 15.5], [115.7, 18.8, 9.6], [150, 13.2, 8.4],
  [186, 9.6, 8.6], [230, 6.9, 6.9], [276, 4.9, 4.9],
];
export const HEIGHT_M = 330;
export const FLOORS = [57.6, 115.7, 276.1];

/** Half width and leg size at a height. Curved between the points, as it is. */
export function outline(z) {
  let i = 0;
  while (i < PROFILE.length - 2 && z > PROFILE[i + 1][0]) i += 1;
  const [a, b] = [PROFILE[i], PROFILE[i + 1]];
  const t = Math.min(1, Math.max(0, (z - a[0]) / (b[0] - a[0])));
  // Straight to the first floor; above it, geometric gives the famous curve.
  const at = (k) => (i === 0 ? a[k] + (b[k] - a[k]) * t : a[k] * (b[k] / a[k]) ** t);
  return { half: at(1), leg: Math.min(at(2), at(1)) };
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/**
 * @returns {{axis: number[], off: number[], normal: number[], kind: number[], index: number[], beams: number}}
 *   `axis` is a point on a beam's centre line and `off` the way from there to
 *   its corner, apart so that the shader can keep a beam from getting thinner
 *   than a pixel. `kind` is 0 for iron, 1 for a deck, 2 for masonry.
 */
export function buildEiffel() {
  const axis = []; const off = []; const normal = []; const kind = []; const index = [];
  let beams = 0;

  const quad = (corners, n, k) => {
    const first = axis.length / 3;
    for (const [p, o] of corners) { axis.push(...p); off.push(...o); normal.push(...n); kind.push(k); }
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };
  /** A square beam from a to b, `w` thick at a and `w2` at b. */
  const beam = (a, b, w, w2 = w) => {
    const d = unit(sub(b, a));
    const s = unit(cross(d, Math.abs(d[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
    const t = cross(d, s);
    const corner = (i, size) => {
      const [p, q] = [[-1, -1], [1, -1], [1, 1], [-1, 1]][i % 4];
      return s.map((v, j) => ((v * p + t[j] * q) * size) / 2);
    };
    const faces = [t.map((v) => -v), s, t, s.map((v) => -v)];
    for (let i = 0; i < 4; i += 1) {
      quad([[a, corner(i, w)], [a, corner(i + 1, w)], [b, corner(i + 1, w2)], [b, corner(i, w2)]], faces[i], 0);
    }
    beams += 1;
  };
  /** An upright box; `top` is the half width at the top when it tapers. */
  const box = (x, y, z0, z1, hx, hy = hx, k = 1, top = 1) => {
    const p = (sx, sy, up) => [[x + sx * hx * (up ? top : 1), y + sy * hy * (up ? top : 1), up ? z1 : z0], [0, 0, 0]];
    const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    ring.forEach(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % 4];
      quad([p(ax, ay, 0), p(bx, by, 0), p(bx, by, 1), p(ax, ay, 1)], [[0, -1, 0], [1, 0, 0], [0, 1, 0], [-1, 0, 0]][i], k);
    });
    quad(ring.map(([a, b]) => p(a, b, 1)), [0, 0, 1], k);
    quad([...ring].reverse().map(([a, b]) => p(a, b, 0)), [0, 0, -1], k);
  };
  /** One panel of lattice between two uprights: a cross, and a finer one. */
  const lattice = (a0, b0, a1, b1, w, fine) => {
    beam(a0, b1, w); beam(b0, a1, w); beam(a1, b1, w * 1.1);
    if (!fine) return;
    const [l, r, lo, hi] = [mix(a0, a1, 0.5), mix(b0, b1, 0.5), mix(a0, b0, 0.5), mix(a1, b1, 0.5)];
    for (const [p, q] of [[l, hi], [hi, r], [r, lo], [lo, l]]) beam(p, q, w * 0.6);
  };

  // Levels for the panels: about as high as the leg is wide.
  const levels = [3];
  for (const stop of [57.6, 115.7, 276]) {
    const from = levels.at(-1);
    let n = 0;
    for (let z = from; z < stop; z += outline(z).leg * (stop > 200 ? 0.95 : 0.8)) n += 1;
    // Even in proportion rather than in metres, so that they shrink going up.
    const ratio = (outline(stop).leg / outline(from).leg) ** (1 / n);
    let sum = 0;
    for (let i = 0; i < n; i += 1) sum += ratio ** i;
    let z = from;
    for (let i = 0; i < n; i += 1) { z += ((stop - from) * ratio ** i) / sum; levels.push(i === n - 1 ? stop : z); }
  }

  for (const [sx, sy] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) {
    const at = (z) => {
      const { half, leg } = outline(z);
      const [o, n] = [half, half - leg];
      return [[o, o], [n, o], [n, n], [o, n]].map(([x, y]) => [x * sx, y * sy, z]);
    };
    for (let i = 0; i + 1 < levels.length; i += 1) {
      const [z0, z1] = [levels[i], levels[i + 1]];
      const [low, high] = [at(z0), at(z1)];
      const merged = outline(z0).half - outline(z0).leg < 0.4;
      const w = 0.42 + 0.75 * (outline(z0).leg / 25);
      for (let c = 0; c < 4; c += 1) {
        // Once the legs have met, the inside chord is shared and hidden.
        if (!(merged && c === 2)) beam(low[c], high[c], w * 1.45);
        const d = (c + 1) % 4;
        if (merged && (c === 1 || c === 2)) continue;
        lattice(low[c], low[d], high[c], high[d], w * 0.62, z0 < 200);
      }
    }
    // The feet: sloping masonry under each corner of the leg.
    const { half, leg } = outline(0);
    for (const [x, y] of [[half, half], [half - leg, half], [half - leg, half - leg], [half, half - leg]]) {
      box((x - 0.6) * sx, (y - 0.6) * sy, -9, 4, 4.4, 4.4, 2, 0.6);
    }
  }

  // The four sides between the legs: the arch, and the girders above it.
  const sides = [(a, o, z) => [a, -o, z], (a, o, z) => [o, a, z], (a, o, z) => [-a, o, z], (a, o, z) => [-o, -a, z]];
  for (const side of sides) {
    const arch = (t, grow) => {
      const z = 8 + (40 + grow) * Math.sin(t);
      return side((36.6 + grow) * Math.cos(t), outline(z).half + 0.3, z);
    };
    const N = 28;
    for (let i = 0; i < N; i += 1) {
      const [t0, t1] = [(Math.PI * i) / N, (Math.PI * (i + 1)) / N];
      beam(arch(t0, 0), arch(t1, 0), 0.9); beam(arch(t0, 3.4), arch(t1, 3.4), 0.7);
      beam(arch(t0, 0), arch(t1, 3.4), 0.35); beam(arch(t1, 0), arch(t0, 3.4), 0.35);
    }
    for (const [z0, z1, n] of [[51.6, 57.2, 20], [111, 115.4, 12]]) {
      const [h0, h1] = [outline(z0).half, outline(z1).half];
      for (let i = 0; i < n; i += 1) {
        const p = (j, z, h) => side(-h + (2 * h * j) / n, h, z);
        lattice(p(i, z0, h0), p(i + 1, z0, h0), p(i, z1, h1), p(i + 1, z1, h1), 0.4, false);
        beam(p(i, z0, h0), p(i + 1, z0, h0), 0.6);
      }
    }
  }

  // First floor: a gallery round an open middle, with the pavilions on it.
  for (const [x, y, hx, hy] of [[0, 26, 35.4, 9.4], [0, -26, 35.4, 9.4], [26, 0, 9.4, 16.6], [-26, 0, 9.4, 16.6]]) {
    box(x, y, 57.2, 58.8, hx, hy);
    box(x * 0.96, y * 0.96, 58.8, 63, x ? 5 : 15, x ? 15 : 5);
  }
  // Second floor, with its upper deck.
  box(0, 0, 115.2, 116.6, 20.5);
  box(0, 0, 116.6, 120.2, 13.5);
  box(0, 0, 120.2, 121, 15.6);
  // The intermediate platform, then the top: decks, cabin, dome and masts.
  box(0, 0, 195.6, 196.6, 9.6);
  box(0, 0, 272.5, 275.6, 5.2, 5.2, 1, 1.6);
  box(0, 0, 275.6, 279.4, 8.4);
  box(0, 0, 279.4, 283.6, 5.6);
  box(0, 0, 283.6, 287, 4.4, 4.4, 1, 0.8);
  box(0, 0, 287, 293, 2.9, 2.9, 1, 0.75);
  box(0, 0, 293, 299, 2, 2, 1, 0.5);
  beam([0, 0, 298], [0, 0, 316], 1.9, 1.1);
  beam([0, 0, 316], [0, 0, HEIGHT_M], 1, 0.35);
  for (const z of [302, 306, 310, 314]) { beam([-1.8, 0, z], [1.8, 0, z], 0.4); beam([0, -1.8, z], [0, 1.8, z], 0.4); }

  return { axis, off, normal, kind, index, beams };
}

/**
 * How it is lit at a moment: gold from dusk until 23:45 (a quarter to one
 * was before the savings of 2022), and glittering for the first five minutes
 * of every hour after dark.
 */
export function lightsAt(date, night) {
  if (!(night > 0)) return { glow: 0, sparkle: 0 };
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(date).split(':').map(Number);
  const open = h >= 12 ? h * 60 + m < 23 * 60 + 45 : false;
  if (!open) return { glow: 0, sparkle: 0 };
  return { glow: Math.min(1, night * 1.6), sparkle: night > 0.5 && m < 5 ? 1 : 0 };
}
