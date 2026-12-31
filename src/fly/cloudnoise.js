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

// The 27 cells round the one a row is crossing: where their points are.
const nearX = new Float64Array(27);
const nearY2 = new Float64Array(27);
const nearZ2 = new Float64Array(27);

/**
 * One minus the distance to the nearest point: round lumps, dark creases.
 * For a whole row of voxels at once: those in one cell share their 27
 * neighbours, and a row shares its distance to them in y and z.
 */
function worleyRow({ g, out }, y, z, row) {
  const n = SIZE / g;
  const py = ((y + 0.5) / SIZE) * g; const pz = ((z + 0.5) / SIZE) * g;
  const cy = Math.floor(py); const cz = Math.floor(pz);
  for (let cx = 0; cx < g; cx += 1) {
    let j = 0;
    for (let cellZ = cz - 1; cellZ <= cz + 1; cellZ += 1) {
      for (let cellY = cy - 1; cellY <= cy + 1; cellY += 1) {
        for (let cellX = cx - 1; cellX <= cx + 1; cellX += 1) {
          const i = (((cellZ + g) % g) * g * g + ((cellY + g) % g) * g + ((cellX + g) % g)) * 3;
          const ey = cellY + out[i + 1] - py; const ez = cellZ + out[i + 2] - pz;
          nearX[j] = cellX + out[i]; nearY2[j] = ey * ey; nearZ2[j] = ez * ez;
          j += 1;
        }
      }
    }
    for (let x = cx * n; x < (cx + 1) * n; x += 1) {
      const px = ((x + 0.5) / SIZE) * g;
      let best = 9;
      for (j = 0; j < 27; j += 1) {
        const ex = nearX[j] - px;
        const d = ex * ex + nearY2[j] + nearZ2[j];
        if (d < best) best = d;
      }
      row[x] = 1 - Math.min(1, Math.sqrt(best));
    }
  }
}

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const mix = (a, b, t) => a + (b - a) * t;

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

/** Perlin's, a row at a time: the eight corners are looked up once a cell. */
function perlinRow({ g, out }, y, z, row) {
  const n = SIZE / g;
  const py = ((y + 0.5) / SIZE) * g; const pz = ((z + 0.5) / SIZE) * g;
  const y0 = Math.floor(py); const z0 = Math.floor(pz);
  const fy = py - y0; const fz = pz - z0;
  const sy = fade(fy); const sz = fade(fz);
  const at = (x, cy, cz) => ((cz % g) * g * g + (cy % g) * g + (x % g)) * 3;
  for (let x0 = 0; x0 < g; x0 += 1) {
    const a = at(x0, y0, z0); const b = at(x0 + 1, y0, z0);
    const c = at(x0, y0 + 1, z0); const d = at(x0 + 1, y0 + 1, z0);
    const e = at(x0, y0, z0 + 1); const f = at(x0 + 1, y0, z0 + 1);
    const h = at(x0, y0 + 1, z0 + 1); const k = at(x0 + 1, y0 + 1, z0 + 1);
    for (let x = x0 * n; x < (x0 + 1) * n; x += 1) {
      const fx = ((x + 0.5) / SIZE) * g - x0;
      const sx = fade(fx);
      const dot = (i, dx, dy, dz) => out[i] * dx + out[i + 1] * dy + out[i + 2] * dz;
      row[x] = mix(
        mix(mix(dot(a, fx, fy, fz), dot(b, fx - 1, fy, fz), sx), mix(dot(c, fx, fy - 1, fz), dot(d, fx - 1, fy - 1, fz), sx), sy),
        mix(mix(dot(e, fx, fy, fz - 1), dot(f, fx - 1, fy, fz - 1), sx), mix(dot(h, fx, fy - 1, fz - 1), dot(k, fx - 1, fy - 1, fz - 1), sx), sy),
        sz,
      );
    }
  }
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/**
 * The texture, a quarter of a slice at a time, so the caller decides how long
 * to hold the main thread. `yield`s in between; returns { data, sorted }.
 */
export function* cloudNoise() {
  const p = [gradients(4, 11), gradients(8, 23), gradients(16, 37)];
  const w = [points(4, 101), points(8, 211), points(16, 307)];
  const red = new Float32Array(SIZE ** 3);
  const data = new Uint8Array(SIZE ** 3 * 2);
  const [p0, p1, p2, w0, w1, w2] = Array.from({ length: 6 }, () => new Float64Array(SIZE));
  let i = 0;
  let lo = 9; let hi = -9;
  for (let z = 0; z < SIZE; z += 1) {
    for (let y = 0; y < SIZE; y += 1) {
      perlinRow(p[0], y, z, p0); perlinRow(p[1], y, z, p1); perlinRow(p[2], y, z, p2);
      worleyRow(w[0], y, z, w0); worleyRow(w[1], y, z, w1); worleyRow(w[2], y, z, w2);
      for (let x = 0; x < SIZE; x += 1) {
        const per = 0.5 + 0.75 * (p0[x] + 0.5 * p1[x] + 0.25 * p2[x]);
        const lumps = w0[x] * 0.625 + w1[x] * 0.25 + w2[x] * 0.125;
        const r = (per - (lumps - 1)) / (2 - lumps) * 0.55 + lumps * 0.45;
        red[i] = r;
        if (r < lo) lo = r;
        if (r > hi) hi = r;
        data[i * 2 + 1] = Math.round(clamp01(w1[x] * 0.65 + w2[x] * 0.35) * 255);
        i += 1;
      }
      if (y % 16 === 15) yield z;
    }
  }
  for (i = 0; i < red.length; i += 1) data[i * 2] = Math.round(((red[i] - lo) / (hi - lo)) * 255);
  // Every seventh voxel is plenty to read a quantile from.
  const sorted = new Uint8Array(Math.ceil(red.length / 7));
  for (i = 0; i < sorted.length; i += 1) sorted[i] = data[i * 7 * 2];
  sorted.sort();
  return { data, sorted };
}

let made = null;
let holdMs = 0;

/** In this thread, in pieces: `holdMs` of work, then a turn for the others. */
async function inPieces() {
  const making = cloudNoise();
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    const until = performance.now() + holdMs;
    let step;
    do step = making.next(); while (!step.done && performance.now() < until);
    if (step.done) return step.value;
  }
}

/** By a worker (noiseworker.js), or null if it cannot or does not answer. */
function byWorker(makeWorker, patienceMs) {
  return new Promise((resolve) => {
    let worker = null;
    let timer = null;
    const end = (noise) => {
      clearTimeout(timer);
      worker?.terminate();
      resolve(noise);
    };
    try {
      worker = makeWorker();
      worker.onmessage = ({ data }) => end(data);
      worker.onerror = (event) => { event.preventDefault?.(); end(null); };
      timer = setTimeout(end, patienceMs, null);
    } catch {
      end(null);
    }
  });
}

/**
 * The texture, made once for the page. The first to ask sets it going and may
 * bring a worker to make it; whoever asks later gets the same one. Without a
 * worker, or with one that fails, it is made here, at most `ms` at a time.
 */
export function readyNoise(ms = 9, { makeWorker = null, patienceMs = 10000 } = {}) {
  holdMs = Math.max(holdMs, ms);
  made ??= (async () => (makeWorker && await byWorker(makeWorker, patienceMs)) || inPieces())();
  return made;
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
