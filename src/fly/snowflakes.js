// Snow in the air: the arithmetic.
//
// snow.js is the snow that lies; this is the snow that falls. Until now a
// field that reported `-SN` got what a field in rain gets, drops of water
// running up the windscreen, and nothing in the air at all. On 29 December
// 2026 that was 170 of the 5,073 stations reporting (159 of the 2,389 north
// of 40° N), against 233 with rain: in winter the wrong picture nearly as
// often as the right one.
//
// What a pilot sees in snow is not on the glass, it is in front of it. On
// the stand the flakes come down past the nose at a metre a second and lean
// with the wind. Rolling, they start to come at you. At a hundred and forty
// knots they are white lines out of one point, the point the aeroplane is
// going to, and that point slides off to the side in a crosswind. All three
// are the same thing seen at three speeds: flakes that hang in the moving
// air, and a camera moving through them. So that is what is drawn, and the
// only input is how the air moves past the camera.
//
// How. Every flake the camera passes comes out of one point, the one the
// camera is moving towards through the air, and leaves through the opposite
// one. Take that line as an axis: `theta` is how far a direction is from it
// and `phi` the angle round it. In the pair (phi, y = ln tan(theta / 2)), a
// Mercator map of the sky with its poles on the axis, everything at one
// distance slides along y at one rate, speed over distance, and a round
// flake stays round. So a layer of snow is a grid in (phi, y) that scrolls,
// with one flake in some of its cells, and there are four layers
// (LAYERS), each at its own distance and so at its own pace: the near ones
// big and quick, the far ones small and slow.
//
// A Mercator map is too large near its poles, by 1 / sin(theta) each way.
// That is right for the size of a flake, which is small while it is far
// ahead and grows as it comes past, and wrong for how many there are, so
// cells are emptied by sin² to keep as many flakes in every part of the sky.
//
// A streak is the same flake drawn out along y by as far as it travels in
// SHUTTER_S, in cells that are longer by as much.
//
// What it is not: a flake does not keep its place when the axis turns, it
// swings with it; nothing is hidden behind anything; and it does not settle
// on the aeroplane.
//
// This file has no Cesium in it, and `scripts/test-snowfall.mjs` does in
// JavaScript what the shader in snowfall.js does in GLSL, from the constants
// below, to count what ends up on the screen.

const DEG = Math.PI / 180;
const KT = 0.514444;

// Furthest first, which is the order they are painted in: metres from the
// eye, and how many cells go round the axis. Nearer than a metre is inside
// the aeroplane; beyond ten a flake is far less than a pixel and the
// reported visibility has already turned it into haze.
export const LAYERS = [
  { dist: 10, cells: 240 },
  { dist: 5, cells: 200 },
  { dist: 2.5, cells: 160 },
  { dist: 1.2, cells: 100 },
];
// The grid repeats after this many cells along y.
export const ROWS = 128;
// An aggregate flake near freezing is 3 to 12 mm across, and the big ones
// are the ones that are seen; this is the radius of a middling one of
// those, and each flake is 0.6 to 1.2 times it.
export const FLAKE_M = 0.006;
// A flake is never drawn smaller than this many pixels in radius, or it
// would be a flicker between two pixels, nor smaller than this angle, or on
// a sharp screen it would be dust: the far ones are fainter instead.
export const LEAST_PX = 1.3;
export const LEAST_RAD = 0.002;
// As shares of a cell: the widest a flake is drawn, and how far from the
// cell's edge its middle stays. MARGIN >= WIDEST keeps a flake whole.
export const WIDEST = 0.25;
export const MARGIN = 0.25;
// The longest a streak is drawn, in units of y. At the side of the view
// that is the same number in radians, 26°, and less nearer the point they
// come from. A flake a metre off at approach speed would make a line right
// across the screen, which reads as a scratch and not as snow.
export const LONGEST = 0.45;
// A flake drawn out into a line is fainter, but not by as much as it is
// longer: the eye follows it.
export const STREAK_FADE = 0.3;
// Longer cells hold fewer flakes; more of them are filled to make up for
// it, as far as that goes.
export const STREAK_FILL = 0.75;
export const FULLEST = 0.9;
// Snow falls at about a metre a second whatever its size.
export const FALL_MS = 1.1;
// How long the eye or a camera gathers one picture.
export const SHUTTER_S = 0.025;
// Below this a flake is a flake, above the second number a full streak.
export const STREAK_FROM_MS = 3;
export const STREAK_FULL_MS = 12;
// Faster than this between two frames is not flying, it is a jump to
// another place.
export const JUMP_MS = 900;
// Snow that reaches the ground comes out of a deck; with no deck reported it
// is taken to stop this far above the station.
export const NO_DECK_TOP_M = 2500;
export const TOP_FADE_M = 300;

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * The share of cells that hold a flake, from the rate in millimetres of
 * water an hour. `SN` in a METAR is read as 1.2 (weather.js), which is 0.16
 * here: about 320 flakes on a screen. Less than proportional, because heavy
 * snow is mostly bigger flakes, and capped, because past that it is a white
 * screen and the visibility is what says so.
 */
export function amountOf(mmH) {
  if (!(mmH > 0)) return 0;
  return Math.min(0.4, 0.16 * (mmH / 1.2) ** 0.6);
}

/**
 * Whether what a report says is falling is snow. `frozen` is also true for
 * hail (GR, GS), which falls from a summer thunderstorm and is no flake.
 */
export function isSnow(report) {
  if (!report?.frozen) return false;
  const wx = String(report.wx ?? '');
  return !/GR|GS/.test(wx) || /SN|SG|IC|PL/.test(wx);
}

/** 1 under the top of the cloud the snow falls from, 0 above it. */
export function belowTop(altM, topM) {
  if (!Number.isFinite(topM)) return 1;
  return 1 - smooth(topM - TOP_FADE_M, topM, altM);
}

/**
 * How the camera moves through the air the flakes hang in: east, north, up,
 * metres a second. `wind.dir` is where it blows from, as a METAR says it.
 */
export function throughAir(cameraVel, wind = null) {
  const w = (wind?.kt ?? 0) * KT;
  const from = (wind?.dir ?? 0) * DEG;
  return [
    cameraVel[0] + Math.sin(from) * w,
    cameraVel[1] + Math.cos(from) * w,
    cameraVel[2] + FALL_MS,
  ];
}

/** How long a flake is drawn out, in metres, at this speed through the air. */
export function streakOf(speedMs) {
  return speedMs * SHUTTER_S * smooth(STREAK_FROM_MS, STREAK_FULL_MS, speedMs);
}

/** One layer's cell: its width round the axis, and its length along y. */
export function cellOf(layer, streakM) {
  const wide = (2 * Math.PI) / layer.cells;
  const drawnOut = Math.min(streakM / layer.dist, LONGEST);
  return { wide, drawnOut, long: wide + drawnOut };
}

/**
 * How far each layer's grid has scrolled, in cells, after `dt` more seconds
 * at this speed. Changed in place and kept inside one repeat.
 */
export function scroll(phase, speedMs, streakM, dt) {
  LAYERS.forEach((layer, i) => {
    const moved = (speedMs * dt) / (layer.dist * cellOf(layer, streakM).long);
    phase[i] = (((phase[i] + moved) % ROWS) + ROWS) % ROWS;
  });
  return phase;
}

/**
 * A direction square to the axis, carried along as the axis turns, so that
 * `phi` never jumps. Any fixed reference would: the axis points straight up
 * on the stand and due east on a flight to the east.
 *
 * @param {number[]} axis  a unit vector
 * @param {number[]} side  the direction so far, changed in place
 */
export function carry(axis, side) {
  const along = side[0] * axis[0] + side[1] * axis[1] + side[2] * axis[2];
  let v = side.map((x, i) => x - axis[i] * along);
  let n = Math.hypot(...v);
  if (n < 1e-3) {
    // It had fallen onto the axis: any other direction will do.
    const other = Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const d = other[0] * axis[0] + other[1] * axis[1] + other[2] * axis[2];
    v = other.map((x, i) => x - axis[i] * d);
    n = Math.hypot(...v);
  }
  for (let i = 0; i < 3; i += 1) side[i] = v[i] / n;
  return side;
}

/**
 * How bright a flake is. By day it is the brightest thing under the cloud;
 * at night it is a grey that only shows against the dark, until your own
 * lamp is on it.
 */
export function flakeLight(night) {
  return 0.92 - 0.8 * clamp01(night);
}

/**
 * One step of the camera's own speed, measured from where it was drawn.
 * A frame that took too long, or a jump across the map, is not a speed:
 * the last one stands.
 *
 * @param {number[]} vel   the speed so far, changed in place
 * @param {number[]} moved metres since the last frame, east/north/up
 * @param {number} dt      seconds since the last frame
 */
export function follow(vel, moved, dt) {
  if (!(dt > 0) || dt > 0.5) return vel;
  const raw = moved.map((m) => m / dt);
  if (!(Math.hypot(...raw) <= JUMP_MS)) return vel;
  // Slowly: on the stand the snow falls at a metre a second, and an
  // aeroplane settling on its gear at a tenth of that would otherwise swing
  // every flake in the picture.
  const k = 1 - Math.exp(-dt / 0.4);
  for (let i = 0; i < 3; i += 1) vel[i] += (raw[i] - vel[i]) * k;
  return vel;
}

const f = (x) => (Number.isInteger(x) ? `${x}.0` : String(x));
export const SHADER_CONSTANTS = `
const float ROWS = ${f(ROWS)};
const float FLAKE_M = ${f(FLAKE_M)};
const float LEAST_PX = ${f(LEAST_PX)};
const float LEAST_RAD = ${f(LEAST_RAD)};
const float WIDEST = ${f(WIDEST)};
const float MARGIN = ${f(MARGIN)};
const float LONGEST = ${f(LONGEST)};
const float STREAK_FADE = ${f(STREAK_FADE)};
const float STREAK_FILL = ${f(STREAK_FILL)};
const float FULLEST = ${f(FULLEST)};
`;
