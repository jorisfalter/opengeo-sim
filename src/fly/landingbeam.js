// Your own landing light: when it is on, where it points, how far it reaches.
//
// After dark every runway in this simulator was a black floor between two
// rows of lamps, right down to the wheels. That is not what a night landing
// looks like from the flight deck, in any cockpit video there is: in the
// last hundred feet the landing lights put a pool of white on the touchdown
// zone, the paint and the rubber come up out of the dark, and the flare is
// judged by watching that pool grow. On the roll the lit patch runs ahead
// of the nose; taxiing, the taxi light makes a smaller, dimmer one.
//
// Split from landinglight.js the way craftlamps.js is split from
// craftlights.js: this half is arithmetic with no Cesium in it, so
// `npm run test:detail` (scripts/test-landinglight.mjs) checks it in Node,
// and the shader there is written from these constants rather than beside
// them.
//
// The figures are habit and geometry rather than a regulation, and chosen,
// not fitted:
//   - aimed AIM_DEG below the aeroplane's own axis, so that in a normal
//     approach attitude (nose 2 to 3° up on a 3° path) the middle of the
//     beam lands 200 to 500 m ahead from fifty to a hundred feet, which is
//     where a pilot looks;
//   - full within INNER_DEG of that axis and gone at OUTER_DEG, which
//     covers a 45 m runway at 250 m and leaves the grass beside it dark;
//   - falling off as 1 / (1 + (d / FALLOFF_M)²): a point source near at
//     hand, without the pole at the lamp. Gone by REACH_M.
// How strong it looks is not in lux. The night in this world is made by
// turning the daylight photograph down to `gloom` (sky.js), and the eye is
// already adapted to that; so the lamp gives back up to LIT of the daylight
// photograph where it falls, scaled by the night factor so that it is
// nothing by day and under an overcast noon, which is also the truth.

const DEG = Math.PI / 180;
const clamp01 = (x) => Math.min(1, Math.max(0, x));

export const AIM_DEG = 6;
export const INNER_DEG = 7;
export const OUTER_DEG = 24;
export const FALLOFF_M = 70;
export const REACH_M = 900;
// Beyond this the fade to REACH_M begins.
export const FADE_FROM_M = 600;
// How much of the daylight photograph the beam gives back at its heart.
export const LIT = 0.5;
// The taxi light, on the ground below TAXI_KT; full strength from ROLL_KT.
export const TAXI = 0.45;
export const TAXI_KT = 10;
export const ROLL_KT = 30;
// Real ones go on at ten thousand feet, but the beam ends at REACH_M: above
// this it touches no ground, and the pass would run for nothing.
export const ON_BELOW_M = 1000;
// Under this the night factor is no night: the light is left off and the
// pass that draws it is not run at all.
export const NIGHT_FROM = 0.02;

const KT = 0.514444;
const COS_INNER = Math.cos(INNER_DEG * DEG);
const COS_OUTER = Math.cos(OUTER_DEG * DEG);

const smooth = (edge0, edge1, x) => {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};

/**
 * How bright the lamp is, 0 to 1: off, the taxi light, or the landing light.
 *
 * @param {object} a  the aircraft: onGround, agl and alt (m), groundSpeed (m/s), gear
 */
export function switchedOn(a) {
  if (!a) return 0;
  if (a.onGround) {
    const kt = Math.max(0, a.groundSpeed ?? 0) / KT;
    return TAXI + (1 - TAXI) * clamp01((kt - TAXI_KT) / (ROLL_KT - TAXI_KT));
  }
  // In the air it follows the gear: a simplification of the switch on the
  // overhead panel, which pilots set with the gear on the way down and
  // leave until the gear is up on the way out.
  if (a.gear === false) return 0;
  // Above the ground, not the sea: El Alto's runway is 4,061 m up.
  return (a.agl ?? a.alt ?? Infinity) < ON_BELOW_M ? 1 : 0;
}

/** The share of the beam at this angle off its axis, as a cosine. */
export function beam(cosOff) {
  const t = smooth(COS_OUTER, COS_INNER, cosOff);
  return t * t;
}

/** The share of the beam that is left at this distance from the lamp. */
export function falloff(distanceM) {
  const r = distanceM / FALLOFF_M;
  return (1 / (1 + r * r)) * (1 - smooth(FADE_FROM_M, REACH_M, distanceM));
}

/**
 * What the lit colour is multiplied by at the heart of the beam, per unit
 * of beam × falloff: the light given back over the light that is there.
 *
 * @param {number} night  sun.js night factor, 0 by day
 * @param {number} gloom  sky.js gloom, what the photograph is turned down to
 */
export function boost(night, gloom) {
  if (!(night > NIGHT_FROM)) return 0;
  return (LIT * clamp01(night)) / Math.max(0.04, gloom || 0);
}

/**
 * How bright a pixel may become in the beam: white ground at its heart.
 *
 * The pass multiplies whatever is drawn where the ground is, and a lamp on
 * the ground (a blue taxiway edge, a red stop bar) is drawn there too.
 * Multiplied freely, its colour runs to white. So the gain stops at this
 * ceiling, and what is above it already is left as it is. A ceiling and not
 * a gate on brightness: with a gate the soft edge of a lamp came out
 * brighter than its middle, a dark ring round every lamp in the pool.
 */
export function ceiling(gloom) {
  return Math.min(1, LIT + Math.max(0, gloom || 0));
}

/**
 * The gain a pixel really gets, from the gain the beam would give it.
 *
 * @param {number} gain       strength x beam x falloff
 * @param {number} brightest  the largest of the pixel's r, g, b, 0 to 1
 */
export function limited(gain, brightest, gloom) {
  return Math.min(gain, Math.max(0, ceiling(gloom) / Math.max(brightest, 1e-4) - 1));
}

/**
 * The beam's axis in the aeroplane's own frame (x right, y forward, z up):
 * the nose, AIM_DEG down.
 */
export function axisInBody() {
  return [0, Math.cos(AIM_DEG * DEG), -Math.sin(AIM_DEG * DEG)];
}

/**
 * The whole sum for one point, in a frame of east, north, up metres with the
 * lamp at the origin — what the shader does per pixel, for the tests.
 *
 * @param {number[]} point  [e, n, u] from the lamp
 * @param {number[]} axis   unit [e, n, u] of the beam
 * @returns {number} the factor the colour there is multiplied by
 */
export function litFactor(point, axis, strength, night, gloom) {
  const d = Math.hypot(point[0], point[1], point[2]);
  if (!(d > 0)) return 1;
  const c = (point[0] * axis[0] + point[1] * axis[1] + point[2] * axis[2]) / d;
  return 1 + strength * beam(c) * falloff(d) * boost(night, gloom);
}

/**
 * The axis in east, north, up for an attitude in radians (heading from
 * north, nose up, right wing down), the same order aircraft.js bodyFrame
 * uses.
 */
export function axisENU(heading, pitch, bank = 0) {
  const ch = Math.cos(heading), sh = Math.sin(heading);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cb = Math.cos(bank), sb = Math.sin(bank);
  const F = [sh * cp, ch * cp, sp];
  const R0 = [ch, -sh, 0];
  // U0 = R0 × F
  const U0 = [
    R0[1] * F[2] - R0[2] * F[1],
    R0[2] * F[0] - R0[0] * F[2],
    R0[0] * F[1] - R0[1] * F[0],
  ];
  const R = [R0[0] * cb - U0[0] * sb, R0[1] * cb - U0[1] * sb, R0[2] * cb - U0[2] * sb];
  // U = R × F
  const U = [
    R[1] * F[2] - R[2] * F[1],
    R[2] * F[0] - R[0] * F[2],
    R[0] * F[1] - R[1] * F[0],
  ];
  const [, y, z] = axisInBody();
  return [F[0] * y + U[0] * z, F[1] * y + U[1] * z, F[2] * y + U[2] * z];
}

// For the shader: the same numbers, written in rather than passed.
export const SHADER_CONSTANTS = `
const float COS_INNER = ${COS_INNER.toFixed(6)};
const float COS_OUTER = ${COS_OUTER.toFixed(6)};
const float FALLOFF_M = ${FALLOFF_M.toFixed(1)};
const float FADE_FROM_M = ${FADE_FROM_M.toFixed(1)};
const float REACH_M = ${REACH_M.toFixed(1)};
`;
