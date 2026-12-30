// Snow on the roofs, where snow lies.
//
// snow.js asks the weather model how much snow lies under the aeroplane and
// where the snow line is on the mountains round it, and sky.js and water.js
// turn the ground white accordingly. The buildings stayed what they were: a
// village under half a metre of snow with every roof in the red and brown
// that was read off a summer photograph, which is the one thing that is
// white in any picture of a village in winter.
//
// A roof is white when the ground it stands on is: wherever the cover under
// the aeroplane says so, and above the snow line where there is one. How
// much a roof holds goes by its slope. A flat one and a shallow one are
// covered, a steep one has shed most of it, and a wall holds none.
//
// No Cesium in this file: the arithmetic is here once in GLSL, for the
// shader in facade.js, and once in JavaScript, which scripts/test-roofs.mjs
// reads to check it.

/** Half the height over which the snow line comes in, as on the ground (water.js). */
export const ROOF_BAND_M = 110;
/**
 * What a slope holds, by the cosine of its pitch: nothing steeper than 52
 * degrees, everything flatter than 32. roofs.js pitches a house at 22 to 36
 * degrees give or take an eighth, so most are covered and the steepest
 * alpine ones are patched.
 */
export const HELD_FROM = 0.62;
export const HELD_FULL = 0.85;
/** The earth's diameter, for how far the ground has dropped away at a distance. */
const DIAMETER_M = 12742000;

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smoothstep = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/**
 * The three numbers the shader is given, from the look snow.js returns.
 *
 * @param {{cover?: number, lineM?: number, line?: number}|null} look
 * @param {number} seaM  sea level above the ellipsoid here: the line is in
 *   metres above the sea and the shader measures from the ellipsoid
 * @param {number} [shade]  how closed the cloud above is, 0 to 1 (sky.state.under)
 * @returns {[number, number, number, number]} cover under the aeroplane (0 to 1),
 *   how far the snow line is drawn (0 to 1), the line above the ellipsoid,
 *   and the shade
 */
export function roofSnowOf(look, seaM = 0, shade = 0) {
  const cover = clamp01(Number.isFinite(look?.cover) ? look.cover : 0);
  const lined = Number.isFinite(look?.lineM);
  const line = lined ? clamp01(Number.isFinite(look.line) ? look.line : 1) : 0;
  return [cover, line, line > 0 ? look.lineM + (Number.isFinite(seaM) ? seaM : 0) : 0,
    clamp01(Number.isFinite(shade) ? shade : 0)];
}

/**
 * How white a roof is, 0 to 1. The same sum as `roofSnow` in ROOF_SNOW.
 *
 * @param {number[]} snow     what roofSnowOf returned
 * @param {number} heightM    of the roof above the ellipsoid
 * @param {number} level      cosine of its pitch: 1 flat, 0 a wall
 * @param {number} [noise]    0 to 1, what makes a thin cover patchy
 */
export function roofSnowAt(snow, heightM, level, noise = 0.5) {
  const lying = Math.max(snow[0], snow[1] * smoothstep(-ROOF_BAND_M, ROOF_BAND_M, heightM - snow[2]));
  const held = smoothstep(HELD_FROM, HELD_FULL, level);
  return smoothstep(0.25, 0.75, lying * held + (noise - 0.5) * 0.5);
}

/** Height above the ellipsoid of a point `upM` above the eye and `awayM` from it. */
export const roofHeight = (eyeM, upM, awayM) => eyeM + upM + (awayM * awayM) / DIAMETER_M;

const f = (v) => v.toFixed(2);

/**
 * The GLSL. `snow` is the uniform and `fromEye` the pixel in eye
 * coordinates. Up is the ellipsoid's normal, not the way from the centre of
 * the earth: at 45 degrees north those differ by 33 m of height at 10 km.
 *
 * The white is lit as the snow on the mountain is (water.js): by the sky
 * where the roof faces away from the sun and by the sun where it faces it,
 * so a white roof and the white field beside it are one colour. Under a
 * closed deck there is no sun, the sky is grey and there is a quarter less
 * of it (`setGloom` in sky.js): snow mostly lies on days like that.
 */
export const ROOF_SNOW = `
float roofSnow(vec4 snow, vec3 fromEye, float level, float patchy) {
  float height = czm_eyeHeight + dot(czm_eyeEllipsoidNormalEC, fromEye) + dot(fromEye, fromEye) / ${DIAMETER_M}.0;
  float lying = max(snow.x, snow.y * smoothstep(-${ROOF_BAND_M}.0, ${ROOF_BAND_M}.0, height - snow.z));
  float held = smoothstep(${f(HELD_FROM)}, ${f(HELD_FULL)}, level);
  return smoothstep(0.25, 0.75, lying * held + (patchy - 0.5) * 0.5);
}
vec3 roofSnowColour(float level, float facingSun, float day, float shade) {
  vec3 white = mix(vec3(0.56, 0.62, 0.72), vec3(0.86, 0.88, 0.92), shade) * (0.72 + 0.28 * level)
    + vec3(0.48, 0.43, 0.36) * pow(max(facingSun, 0.0), 0.6) * day * (1.0 - shade);
  return min(white * (1.0 - 0.28 * shade), vec3(1.0));
}
`;
