// Snow on the ground, where there is snow on the ground today.
//
// Every photograph the ground is made of was taken in summer: Sentinel-2
// cloudless is a mosaic of the clearest days of the year, and a national
// survey flies when the trees are in leaf. The weather is the hour's own, so
// in winter the two disagree in the largest way a picture can: Regina at
// minus fifteen under twenty centimetres of snow is drawn as a green prairie.
// Measured 2026-12-27 on a fixed sample of 400 of the 7,790 airfields with a
// 4,600 ft runway: 32 had three centimetres or more lying (8 %), and of the
// 120 north of 40 N, 30 (25 %). Every one of them was green.
//
// How deep the snow lies is a thing a weather model keeps for every cell of
// the world, and Open-Meteo hands it out without a key (`snow_depth`, in
// metres; CC BY 4.0, the same service the model weather already comes from).
// One request of a few hundred bytes where the aeroplane is, asked again
// when it has flown on or half an hour has passed.
//
// The snow itself is not a layer and not a texture. A photograph of ground
// under snow differs from the photograph of the same ground in summer in
// three ways that an imagery layer already has a control for: it has no
// colour, open ground is much lighter than anything else, and woods and
// water stay dark. So the photograph is desaturated and pushed up a power
// curve (`gamma` and `brightness`, in that order in Cesium's GlobeFS):
// a meadow of 0.25 comes out at 0.88, a spruce wood of 0.12 at 0.29. That
// was looked at on Sentinel tiles of Regina, Samedan and Bishkek before it
// was written down, against a straight multiplication (meadows stay grey)
// and against Cesium's `contrast` (pivots on mid grey, so at night the snow
// would turn black instead of dark). It costs nothing per frame and nothing
// in memory, which is what a tablet has to spare.
//
// What stays as it is: roads painted on the ground (ploughed), drawn
// runways and aprons (cleared), buildings, trees, and water.
//
// No Cesium and no DOM in this file, so scripts/test-snow.mjs runs it in
// node; sky.js is the part that hands the look to the imagery layers.

export const SNOW_API = 'https://api.open-meteo.com/v1/forecast';
// On the glass with the other credits. It names the model weather as well,
// which has come from the same service since weather.js had a second source
// and was not credited anywhere.
export const SNOW_CREDIT = 'Model weather and snow cover: Open-Meteo.com (CC BY 4.0)';

/**
 * Where a dusting ends and a cover begins, in metres of lying snow. A
 * centimetre is patches in the furrows and under hedges; from four the
 * ground is white. The step between is narrow on purpose: half-white is not
 * something snow does for long, and the half-way look is the weakest one.
 */
export const DUSTING_M = 0.01;
export const COVERED_M = 0.04;

/** How far to fly before asking again: a model cell is 9 to 25 km. */
export const ASK_AGAIN_M = 20000;
/** How long an answer stands. Lying snow changes by the hour, not the minute. */
export const ASK_AGAIN_MS = 30 * 60 * 1000;
/** After a failure. One small request; no reason to hurry, none to give up. */
export const RETRY_MS = 2 * 60 * 1000;
const FETCH_MS = 8000;
/** Seconds for the ground to turn white, or green again, in flight. */
const FADE_S = 6;

// The look of ground that is fully covered, as multipliers on what the
// layer would have had anyway (night, overcast and the colour of the light
// are sky.js's and stay in force: snow at midnight is dark, only less so).
const FULL = { brightness: 7, gamma: 1 / 1.5, saturation: 0.08 };

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** 0 for bare ground, 1 for ground that is white, from metres of lying snow. */
export function coverOf(depthM) {
  if (!Number.isFinite(depthM)) return 0;
  const t = clamp01((depthM - DUSTING_M) / (COVERED_M - DUSTING_M));
  return t * t * (3 - 2 * t);
}

/**
 * What a photographed layer is multiplied by at a given cover.
 *
 * The colour goes first and the light follows: at half cover the ground is
 * already grey, so on the way to white it is never a brighter green, which
 * is what scaling all three together gives and looks like an overexposed
 * summer rather than a thin winter.
 *
 * @returns {{cover: number, brightness: number, gamma: number, saturation: number}}
 */
export function snowLook(cover) {
  const c = clamp01(Number.isFinite(cover) ? cover : 0);
  if (c === 0) return NO_SNOW;
  const drained = clamp01(c * 2);
  return {
    cover: c,
    // Geometric, so each step of cover lightens by the same factor.
    brightness: FULL.brightness ** c,
    gamma: 1 + (FULL.gamma - 1) * c,
    saturation: 1 + (FULL.saturation - 1) * drained,
  };
}

/** Bare ground: every multiplier one. The same object every time. */
export const NO_SNOW = Object.freeze({ cover: 0, brightness: 1, gamma: 1, saturation: 1 });

/** Metres between two points; flat-earth is plenty over twenty kilometres. */
function apartM(a, b) {
  const north = (a.lat - b.lat) * 111320;
  let dLon = Math.abs(a.lon - b.lon);
  if (dLon > 180) dLon = 360 - dLon;
  const east = dLon * 111320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(north, east);
}

/**
 * Metres of snow lying at a place, from the weather model.
 *
 * @returns {Promise<number>} 0 where the model has none or says nothing (the sea)
 */
export async function askSnow(lat, lon, fetchImpl = (...a) => fetch(...a)) {
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), FETCH_MS);
  try {
    const url = `${SNOW_API}?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&current=snow_depth`;
    const response = await fetchImpl(url, { signal: control.signal });
    if (!response.ok) throw new Error(`snow depth HTTP ${response.status}`);
    const depth = (await response.json())?.current?.snow_depth;
    return typeof depth === 'number' && Number.isFinite(depth) && depth > 0 ? depth : 0;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The snow under the aeroplane, kept up to date as it flies.
 *
 * `update` is called every frame and never waits and never throws: it
 * returns the look for this frame and, when the answer it has is old or
 * from somewhere else, asks for a new one behind the scenes. Without an
 * answer the ground is bare, which is what it was before this file existed.
 *
 * @param {object} [options]
 * @param {number|null} [options.depthM] a depth to use instead of asking (`?snow=` in centimetres)
 * @param {boolean} [options.enabled]
 */
export function createSnow({
  fetchImpl = (...a) => fetch(...a), now = () => Date.now(), depthM = null, enabled = true,
} = {}) {
  const forced = Number.isFinite(depthM) ? Math.max(0, depthM) : null;
  const state = {
    enabled,
    /** Metres lying at the last place asked, or null before any answer. */
    depthM: forced,
    cover: forced === null ? 0 : coverOf(forced),
    asked: 0,
    errors: 0,
    source: forced === null ? null : 'forced',
  };
  let target = state.cover;
  let askedAt = null; // {lat, lon, when}
  let waiting = false;
  let retryAt = 0;
  let seenAt = now();

  const ask = (lat, lon) => {
    waiting = true;
    state.asked += 1;
    askSnow(lat, lon, fetchImpl).then((depth) => {
      const first = state.depthM === null;
      state.depthM = depth;
      state.source = 'model';
      target = coverOf(depth);
      // The first answer of a flight arrives while the page is still
      // opening; nobody should watch a green field turn white there.
      if (first) state.cover = target;
      askedAt = { lat, lon, when: now() };
    }, () => {
      state.errors += 1;
      retryAt = now() + RETRY_MS;
    }).finally(() => {
      waiting = false;
    });
  };

  return {
    state,
    /**
     * @param {number} lat
     * @param {number} lon
     * @returns {{cover: number, brightness: number, gamma: number, saturation: number}}
     */
    update(lat, lon) {
      if (!state.enabled) return NO_SNOW;
      const t = now();
      // Its own clock, clamped: a tab that was in the background for an
      // hour comes back one step further, not all the way.
      const dt = Math.max(0, Math.min(0.5, (t - seenAt) / 1000));
      seenAt = t;
      if (forced === null && !waiting && Number.isFinite(lat) && Number.isFinite(lon)) {
        const stale = !askedAt
          || t - askedAt.when > ASK_AGAIN_MS
          || apartM(askedAt, { lat, lon }) > ASK_AGAIN_M;
        if (stale && t >= retryAt) ask(lat, lon);
      }
      if (state.cover !== target) {
        const step = dt / FADE_S;
        state.cover = state.cover < target
          ? Math.min(target, state.cover + step)
          : Math.max(target, state.cover - step);
      }
      return snowLook(state.cover);
    },
    toggle(on) {
      state.enabled = on ?? !state.enabled;
      return state.enabled;
    },
  };
}
