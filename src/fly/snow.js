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
// **The snow line.** One depth for the whole view is right on a prairie and
// wrong in the mountains, which is where people fly to look at snow: on
// 28 December 2026 the fields of Innsbruck, Chambery and Sion had none, and
// so the Nordkette, the Belledonne and the four-thousanders of the Valais
// stood over them in the green of an August photograph. The model knows
// better than that. Asked for the cells round the aeroplane instead of only
// the one under it, with each cell's own mean height (`elevation=nan`), the
// answer that day round Innsbruck was bare ground in all six cells below
// 1,110 m and 13 to 122 cm in all seventeen above 1,320 m. So the same one
// request now carries sixteen more places, `snowLineOf` reads the height
// between the highest bare cell and the lowest white one, and water.js lays
// snow on every piece of ground above it, lit by the sun the day has.
// Where the cells do not sort by height (a plain with snow in the north
// and none in the south), there is no line and the answer is the one under
// the aeroplane, as before.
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

/**
 * The cells asked about besides the one under the aeroplane: two rings of
 * eight, the outer turned half a step. Twelve kilometres is the next cell
 * of a regional model, thirty-five is as far as a mountain is still looked
 * at; nearer than that the same valley is asked sixteen times.
 */
const RINGS_M = [12000, 35000];
const PER_RING = 8;
/** A cell with this much lying is a white one: half way up `coverOf`. */
export const LYING_M = 0.025;
/** Cells that must have answered, and the height they must span, for a line. */
const LINE_CELLS = 8;
const LINE_SPAN_M = 300;
/** How far below the lowest white cell the line is put at most. */
const LINE_BELOW_M = 300;
/** How fast a line that is already drawn moves to a new answer, metres a second. */
const LINE_MOVE_M_S = 40;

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

/** The places one request asks about: the aeroplane first, then the rings. */
export function cellsAround(lat, lon) {
  const cells = [{ lat, lon }];
  const shrink = Math.max(0.05, Math.cos((lat * Math.PI) / 180));
  RINGS_M.forEach((radius, ring) => {
    for (let i = 0; i < PER_RING; i += 1) {
      const bearing = ((i + ring / 2) / PER_RING) * 2 * Math.PI;
      const north = (radius * Math.cos(bearing)) / 111320;
      const east = (radius * Math.sin(bearing)) / (111320 * shrink);
      cells.push({
        lat: Math.max(-89.9, Math.min(89.9, lat + north)),
        lon: ((((lon + east + 180) % 360) + 360) % 360) - 180,
      });
    }
  });
  return cells;
}

/**
 * The height above which snow lies, from what the model says about the
 * cells round the aeroplane, or null when they do not say one thing.
 *
 * Sorted by height, the cells of a mountain range in winter read bare,
 * bare, bare, white, white: the line is between the last bare one and the
 * first white one. One cell may be out of place (a cold hollow, a föhn
 * slope) and no more. Cells that are all white or all bare have no line
 * between them, and neither have cells on a plain, whose few metres of
 * difference decide nothing: there the depth under the aeroplane is the
 * whole answer.
 *
 * @param {Array<{elevationM: number, depthM: number}>} cells
 * @returns {number|null} metres above sea level
 */
export function snowLineOf(cells) {
  const sorted = (cells ?? [])
    .filter((c) => c && Number.isFinite(c.elevationM) && Number.isFinite(c.depthM))
    .sort((a, b) => a.elevationM - b.elevationM);
  const n = sorted.length;
  if (n < LINE_CELLS) return null;
  if (sorted[n - 1].elevationM - sorted[0].elevationM < LINE_SPAN_M) return null;
  const white = sorted.map((c) => c.depthM >= LYING_M);
  const whites = white.filter(Boolean).length;
  let whiteBelow = 0;
  let best = null;
  // Cut between k-1 and k. Of two cuts that are equally wrong the higher
  // one wins: a mountain left bare is the photograph it always was, a
  // valley whitened is a mistake nobody had before.
  for (let k = 1; k < n; k += 1) {
    if (white[k - 1]) whiteBelow += 1;
    const whiteAbove = whites - whiteBelow;
    const bareBelow = k - whiteBelow;
    const wrong = whiteBelow + (n - k - whiteAbove);
    if (whiteAbove < 1 || bareBelow < 1) continue;
    if (!best || wrong <= best.wrong) best = { k, wrong };
  }
  if (!best || best.wrong > 1) return null;
  // Half way between the two, but not far below the white one: when the
  // cells leave a kilometre open between them (one summit cell over a
  // plain), what is known is where snow lies, not how far down it reaches.
  const whiteAt = sorted[best.k].elevationM;
  return Math.max((sorted[best.k - 1].elevationM + whiteAt) / 2, whiteAt - LINE_BELOW_M);
}

/**
 * The snow under the aeroplane and in the cells round it, in one request.
 *
 * `elevation=nan` asks for each cell as the model has it, at the cell's
 * own mean height, which is the height that comes back; without it the
 * service answers for the 90 m terrain at the point, and a depth that
 * belongs to a cell of two to eleven kilometres is filed under the height
 * of one spot in it.
 *
 * @returns {Promise<{depthM: number, lineM: number|null, cells: Array<{elevationM: number, depthM: number}>}>}
 */
export async function askSnowAround(lat, lon, fetchImpl = (...a) => fetch(...a)) {
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), FETCH_MS);
  try {
    const places = cellsAround(lat, lon);
    const url = `${SNOW_API}?latitude=${places.map((p) => p.lat.toFixed(2)).join(',')}`
      + `&longitude=${places.map((p) => p.lon.toFixed(2)).join(',')}`
      + `&elevation=${places.map(() => 'nan').join(',')}&current=snow_depth`;
    const response = await fetchImpl(url, { signal: control.signal });
    if (!response.ok) throw new Error(`snow depth HTTP ${response.status}`);
    const body = await response.json();
    // One place comes back as an object, several as a list in the order asked.
    const answers = Array.isArray(body) ? body : [body];
    const depthOf = (answer) => {
      const depth = answer?.current?.snow_depth;
      return typeof depth === 'number' && Number.isFinite(depth) && depth > 0 ? depth : 0;
    };
    const cells = answers
      .filter((answer) => typeof answer?.elevation === 'number' && Number.isFinite(answer.elevation))
      .map((answer) => ({ elevationM: answer.elevation, depthM: depthOf(answer) }));
    return { depthM: depthOf(answers[0]), lineM: snowLineOf(cells), cells };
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
 * Where the model's cells sort by height there is a snow line as well, and
 * the look carries it as `lineM` (metres above sea level) with `line`, how
 * much of it is drawn: nought to one, so that a line found or lost in
 * flight comes and goes over a few seconds, and one that moves, moves.
 *
 * @param {object} [options]
 * @param {number|null} [options.depthM] a depth to use instead of asking (`?snow=` in centimetres)
 * @param {number|null} [options.lineM] a snow line to use instead of the model's (`?snowline=` in metres)
 * @param {boolean} [options.enabled]
 */
export function createSnow({
  fetchImpl = (...a) => fetch(...a), now = () => Date.now(), depthM = null, lineM = null, enabled = true,
} = {}) {
  const forced = Number.isFinite(depthM) ? Math.max(0, depthM) : null;
  const forcedLine = Number.isFinite(lineM) ? lineM : null;
  const state = {
    enabled,
    /** Metres lying at the last place asked, or null before any answer. */
    depthM: forced,
    cover: forced === null ? 0 : coverOf(forced),
    /** Metres above sea level where the snow begins, or null without a line. */
    lineM: forcedLine,
    /** How much of the line is drawn, 0 to 1. */
    line: forcedLine === null ? 0 : 1,
    /** How many cells the last answer had. */
    cells: 0,
    asked: 0,
    errors: 0,
    source: forced === null ? null : 'forced',
  };
  let target = state.cover;
  let lineTarget = forcedLine;
  let askedAt = null; // {lat, lon, when}
  let waiting = false;
  let retryAt = 0;
  let seenAt = now();

  const ask = (lat, lon) => {
    waiting = true;
    state.asked += 1;
    askSnowAround(lat, lon, fetchImpl).then((answer) => {
      const first = askedAt === null;
      state.cells = answer.cells.length;
      state.depthM = answer.depthM;
      state.source = 'model';
      target = coverOf(answer.depthM);
      if (forcedLine === null) lineTarget = answer.lineM;
      // The first answer of a flight arrives while the page is still
      // opening; nobody should watch a green field turn white there.
      if (first) {
        state.cover = target;
        state.lineM = lineTarget;
        state.line = lineTarget === null ? 0 : 1;
      }
      askedAt = { lat, lon, when: now() };
    }, () => {
      state.errors += 1;
      retryAt = now() + RETRY_MS;
    }).finally(() => {
      waiting = false;
    });
  };

  /** The line this frame: towards the latest answer, never in one jump. */
  const moveLine = (dt) => {
    if (lineTarget === null) {
      state.line = Math.max(0, state.line - dt / FADE_S);
      if (state.line === 0) state.lineM = null;
      return;
    }
    if (state.lineM === null) state.lineM = lineTarget;
    else if (state.lineM !== lineTarget) {
      const step = LINE_MOVE_M_S * dt;
      state.lineM = state.lineM < lineTarget
        ? Math.min(lineTarget, state.lineM + step)
        : Math.max(lineTarget, state.lineM - step);
    }
    state.line = Math.min(1, state.line + dt / FADE_S);
  };

  return {
    state,
    /**
     * @param {number} lat
     * @param {number} lon
     * @returns {{cover: number, brightness: number, gamma: number, saturation: number, lineM?: number, line?: number}}
     */
    update(lat, lon) {
      if (!state.enabled) return NO_SNOW;
      const t = now();
      // Its own clock, clamped: a tab that was in the background for an
      // hour comes back one step further, not all the way.
      const dt = Math.max(0, Math.min(0.5, (t - seenAt) / 1000));
      seenAt = t;
      // A depth that was given needs nobody's answer.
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
      moveLine(dt);
      const look = snowLook(state.cover);
      if (state.lineM === null || state.line <= 0) return look;
      return { ...look, lineM: state.lineM, line: state.line };
    },
    toggle(on) {
      state.enabled = on ?? !state.enabled;
      return state.enabled;
    },
  };
}
