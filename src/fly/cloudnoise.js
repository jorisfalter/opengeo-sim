// The noise a cloud is cut from.
//
// Two channels in one 64-cubed texture that tiles in every direction. Red is
// Perlin-Worley: Perlin gives the large connected masses, Worley turned
// inside out gives them the round cauliflower outline that makes cumulus read
// as cumulus rather than as smoke. Green is Worley alone, finer, and is what
// eats the edges into wisps. The recipe is the published one from Schneider's
// "Real-time Volumetric Cloudscapes" (2015); the code is ours.
//
// No Cesium in here, so that scripts/test-air.mjs can weigh the clouds in
// Node: how much of the sky a layer covers is a promise to the METAR, and the
// threshold that keeps it is read off this noise rather than guessed.
export const SIZE = 64;

function hash3(x, y, z, seed) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Feature points, one to a cell, laid out once per octave. */
function points(g, seed) {
  const out = new Float32Array(g * g * g * 3);
  let i = 0;
  for (let z = 0; z < g; z += 1) for (let y = 0; y < g; y += 1) for (let x = 0; x < g; x += 1) {
    out[i] = hash3(x, y, z, seed);
    out[i + 1] = hash3(x, y, z, seed + 1);
    out[i + 2] = hash3(x, y, z, seed + 2);
    i += 3;
  }
  return { g, out };
}

/** One minus the distance to the nearest point: round lumps, dark creases. */
function worley({ g, out }, u, v, w) {
  const px = u * g; const py = v * g; const pz = w * g;
  const cx = Math.floor(px); const cy = Math.floor(py); const cz = Math.floor(pz);
  let best = 9;
  for (let dz = -1; dz <= 1; dz += 1) {
    const z = cz + dz; const wz = ((z % g) + g) % g;
    for (let dy = -1; dy <= 1; dy += 1) {
      const y = cy + dy; const wy = ((y % g) + g) % g;
      for (let dx = -1; dx <= 1; dx += 1) {
        const x = cx + dx; const wx = ((x % g) + g) % g;
        const i = (wz * g * g + wy * g + wx) * 3;
        const ex = x + out[i] - px; const ey = y + out[i + 1] - py; const ez = z + out[i + 2] - pz;
        const d = ex * ex + ey * ey + ez * ez;
        if (d < best) best = d;
      }
    }
  }
  return 1 - Math.min(1, Math.sqrt(best));
}

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

function gradients(g, seed) {
  const out = new Float32Array(g * g * g * 3);
  let i = 0;
  for (let z = 0; z < g; z += 1) for (let y = 0; y < g; y += 1) for (let x = 0; x < g; x += 1) {
    const a = hash3(x, y, z, seed) * Math.PI * 2;
    const c = hash3(x, y, z, seed + 1) * 2 - 1;
    const s = Math.sqrt(1 - c * c);
    out[i] = Math.cos(a) * s; out[i + 1] = Math.sin(a) * s; out[i + 2] = c;
    i += 3;
  }
  return { g, out };
}

function perlin({ g, out }, u, v, w) {
  const px = u * g; const py = v * g; const pz = w * g;
  const x0 = Math.floor(px); const y0 = Math.floor(py); const z0 = Math.floor(pz);
  const fx = px - x0; const fy = py - y0; const fz = pz - z0;
  const at = (dx, dy, dz) => {
    const i = (((z0 + dz) % g) * g * g + ((y0 + dy) % g) * g + ((x0 + dx) % g)) * 3;
    return out[i] * (fx - dx) + out[i + 1] * (fy - dy) + out[i + 2] * (fz - dz);
  };
  const sx = fade(fx); const sy = fade(fy); const sz = fade(fz);
  const mix = (a, b, t) => a + (b - a) * t;
  return mix(
    mix(mix(at(0, 0, 0), at(1, 0, 0), sx), mix(at(0, 1, 0), at(1, 1, 0), sx), sy),
    mix(mix(at(0, 0, 1), at(1, 0, 1), sx), mix(at(0, 1, 1), at(1, 1, 1), sx), sy),
    sz,
  );
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/**
 * The texture, a slice at a time, so the caller decides how long to hold the
 * main thread. `yield`s after every slice; returns { data, sorted }.
 */
export function* cloudNoise() {
  const p = [gradients(4, 11), gradients(8, 23), gradients(16, 37)];
  const w = [points(4, 101), points(8, 211), points(16, 307)];
  const red = new Float32Array(SIZE ** 3);
  const data = new Uint8Array(SIZE ** 3 * 2);
  let i = 0;
  let lo = 9; let hi = -9;
  for (let z = 0; z < SIZE; z += 1) {
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        const a = (x + 0.5) / SIZE; const b = (y + 0.5) / SIZE; const c = (z + 0.5) / SIZE;
        const per = 0.5 + 0.75 * (perlin(p[0], a, b, c) + 0.5 * perlin(p[1], a, b, c) + 0.25 * perlin(p[2], a, b, c));
        const w0 = worley(w[0], a, b, c); const w1 = worley(w[1], a, b, c); const w2 = worley(w[2], a, b, c);
        const lumps = w0 * 0.625 + w1 * 0.25 + w2 * 0.125;
        const r = (per - (lumps - 1)) / (2 - lumps) * 0.55 + lumps * 0.45;
        red[i] = r;
        if (r < lo) lo = r;
        if (r > hi) hi = r;
        data[i * 2 + 1] = Math.round(clamp01(w1 * 0.65 + w2 * 0.35) * 255);
        i += 1;
      }
    }
    yield z;
  }
  for (i = 0; i < red.length; i += 1) data[i * 2] = Math.round(((red[i] - lo) / (hi - lo)) * 255);
  // Every seventh voxel is plenty to read a quantile from.
  const sorted = new Uint8Array(Math.ceil(red.length / 7));
  for (i = 0; i < sorted.length; i += 1) sorted[i] = data[i * 7 * 2];
  sorted.sort();
  return { data, sorted };
}

/** The value that this fraction of the noise lies above. */
export function threshold(sorted, fraction) {
  const at = Math.round((1 - clamp01(fraction)) * (sorted.length - 1));
  return sorted[at] / 255;
}

/** Trilinear, wrapped: what the sampler in the shader does. */
export function sample(data, u, v, w, channel = 0) {
  const at = (x, y, z) => data[((((z % SIZE) + SIZE) % SIZE) * SIZE * SIZE
    + (((y % SIZE) + SIZE) % SIZE) * SIZE + (((x % SIZE) + SIZE) % SIZE)) * 2 + channel] / 255;
  const x = u * SIZE - 0.5; const y = v * SIZE - 0.5; const z = w * SIZE - 0.5;
  const x0 = Math.floor(x); const y0 = Math.floor(y); const z0 = Math.floor(z);
  const fx = x - x0; const fy = y - y0; const fz = z - z0;
  let sum = 0;
  for (let k = 0; k < 8; k += 1) {
    const dx = k & 1; const dy = (k >> 1) & 1; const dz = k >> 2;
    sum += at(x0 + dx, y0 + dy, z0 + dz)
      * (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy) * (dz ? fz : 1 - fz);
  }
  return sum;
}
