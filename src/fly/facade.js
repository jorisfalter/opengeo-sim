// The outside of a building, from its walls alone.
//
// Every box in the scenery has a footprint, a height and one colour, which
// from two miles is a town and from half a mile is a set of blocks. There is
// no photograph of the walls to be had, so they are given what nearly every
// wall has: storeys, a bay every few metres, glass that is darker than the
// render by day and mirrors a little of the sky, and a plinth. Roofs get
// gravel, seams and the odd square of plant. It is worked out from where on
// the wall a pixel is, so it costs no texture and no triangle, and it fades
// to the plain colour before a window is smaller than a pixel.
//
// Positions are taken relative to the camera, plus the low half of the
// camera's own split position: whole coordinates from the centre of the
// earth have half a metre of rounding in them, and a window is one metre.
import { Cartesian4, Color, PerInstanceColorAppearance } from 'cesium';
import { ROOF_SNOW, roofSnowOf } from './roofsnow.js';

export const FACADE = `${ROOF_SNOW}
float fHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fHash(i), fHash(i + vec2(1.0, 0.0)), f.x), mix(fHash(i + vec2(0.0, 1.0)), fHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// 'own' is 1.0 for a building whose colour was read off the photograph it
// stands on (roofcolour.js) and 0.0 for one from the palette. The first is
// the colour of a roof, the second of a render: they are drawn differently.
// 'snow' says where snow lies (roofsnow.js); all zero is a summer.
vec3 facade(vec3 base, float own, vec3 normalEC, vec3 positionEC, vec4 snow) {
  vec3 n = normalize(czm_inverseViewRotation * normalEC);
  vec3 rel = czm_inverseViewRotation * positionEC;
  vec3 camera = czm_encodedCameraPositionMCHigh + czm_encodedCameraPositionMCLow;
  vec3 up = normalize(camera);
  vec3 low = czm_encodedCameraPositionMCLow + rel;
  float flat_ = abs(dot(n, up));
  // A sloping roof (roofs.js) is anything from 10 to 45 degrees off level.
  float pitched = 1.0 - smoothstep(0.985, 0.997, flat_);
  vec3 sun = czm_inverseViewRotation * czm_lightDirectionEC;
  float day = smoothstep(-0.05, 0.12, dot(sun, up));
  float away = length(positionEC);
  float mpp = away * 0.0014;
  float seed = fHash(floor(base.rg * 511.0));
  // The sun on one side and the sky on the others: that is what gives a
  // block its corners.
  float lit = 0.62 + 0.52 * max(dot(n, sun), 0.0) * day + 0.10 * flat_;
  if (flat_ > 0.6) {
    vec3 e = normalize(cross(vec3(0.0, 0.0, 1.0), up));
    vec2 r = vec2(dot(e, low), dot(cross(up, e), low));
    vec3 c = mix(base, vec3(dot(base, vec3(0.33))), 0.55) * mix(0.72, 1.0, seed);
    // A roof that was read keeps what was read: greying it by half would
    // turn Kumasi's rust and Chiang Mai's red back into concrete.
    c = mix(c, base * mix(0.86, 1.0, seed), own);
    c *= 0.88 + 0.24 * fNoise(r * 0.14) + 0.10 * (fNoise(r * 2.1) - 0.5) * (1.0 - smoothstep(0.4, 1.6, mpp));
    float seam = min(abs(fract(r.x / 6.0) - 0.5), abs(fract(r.y / 9.0) - 0.5)) * 6.0;
    // Seams and plant are for a flat one.
    c *= 1.0 - 0.045 * (1.0 - pitched) * (1.0 - smoothstep(0.05, 0.12 + mpp, seam)) * (1.0 - smoothstep(0.5, 2.0, mpp));
    vec2 plant = floor(r / 13.0);
    float unit = step(0.90, fHash(plant + 3.0)) * step(0.30, fract(r.x / 13.0)) * step(fract(r.x / 13.0), 0.55) * step(0.35, fract(r.y / 13.0)) * step(fract(r.y / 13.0), 0.65);
    c = mix(c, vec3(0.55), unit * (1.0 - pitched) * 0.5 * (1.0 - smoothstep(1.5, 5.0, mpp)));
    c *= lit;
    // Snow lies on it where it lies on the ground. Patchy while it is thin
    // or the roof is steep, and the patches are not the same on every house.
    if (snow.x + snow.y > 0.0) {
      // Patches smaller than a pixel would glitter: there it is the average.
      float patchy = mix(fNoise(r * 0.31 + seed * 17.0), 0.5, smoothstep(0.8, 3.0, mpp));
      c = mix(c, roofSnowColour(flat_, dot(n, sun), day, snow.w), roofSnow(snow, positionEC, flat_, patchy));
    }
    return c;
  }
  vec3 side = normalize(cross(up, n));
  float x = dot(side, low);
  // Height is measured from the camera's low half as well: which storey is
  // the ground floor is not known, only that they are all the same height.
  float y = dot(up, low);
  float bay = mix(2.6, 4.4, seed);
  float storey = mix(3.0, 3.7, fHash(vec2(seed, 2.0)));
  vec2 cell = vec2(x / bay, y / storey);
  vec2 f = fract(cell);
  float strip_ = step(0.55, seed);
  vec2 lo = mix(vec2(0.22, 0.30), vec2(0.03, 0.34), strip_);
  vec2 hi = mix(vec2(0.78, 0.80), vec2(0.97, 0.78), strip_);
  vec2 px = vec2(mpp / bay, mpp / storey) + 0.01;
  vec2 w = smoothstep(lo - px, lo + px, f) * (1.0 - smoothstep(hi - px, hi + px, f));
  float share = (hi.x - lo.x) * (hi.y - lo.y);
  float glass = mix(w.x * w.y, share, smoothstep(0.35, 1.1, mpp));
  float pane = fHash(floor(cell) + seed * 91.0);
  vec3 dark = mix(vec3(0.07, 0.085, 0.10), vec3(0.30, 0.36, 0.42), pane * pane * 0.8);
  // Under a read roof the wall is a light render with some of the roof in
  // it: nobody photographed the wall, and a wall the colour of its roof
  // tiles is a box dipped in paint.
  vec3 render = mix(vec3(0.60, 0.57, 0.53), vec3(0.82, 0.79, 0.73), fHash(vec2(seed, 5.0)));
  vec3 wall = mix(base, mix(render, base, 0.3), own) * (0.94 + 0.12 * fNoise(vec2(x, y) * 0.35));
  wall *= 1.0 - 0.07 * (1.0 - smoothstep(0.02, 0.05 + px.y, f.y)) * (1.0 - smoothstep(0.3, 1.0, mpp));
  return mix(wall * lit, dark * mix(0.75, 1.1, day), glass * mix(0.50, 0.72, seed));
}
`;

// The rest of a wall's look, shared by scenery.js (the baked boxes) and
// buildingstream.js (everywhere else), so a house is the same house on
// either side of a box edge.

// Alpine roofs and renders, muted enough not to look like a spreadsheet.
const PALETTE = [
  '#a39c91', '#8b857c', '#b5afa4', '#77726b', '#c2bcb1',
  '#948a7e', '#aaa7a1', '#827a71', '#9d8f80', '#8f9294',
].map((css) => Color.fromCssColorString(css));

// The colours of a lit window, one per windowspots.js tone: warm, because
// most homes are, and five of them so a block does not read as one lamp.
export const WINDOW_COLOURS = [
  '#ffd9a0', '#ffe9c8', '#ffcd85', '#fff1dc', '#ffc271',
].map((css) => Color.fromCssColorString(css));

/** Stable per-building variation, so the same building is the same colour. */
export const pick = (lat, lon) => {
  const hash = Math.abs(Math.round(lat * 1e5) * 31 + Math.round(lon * 1e5) * 17);
  return PALETTE[hash % PALETTE.length];
};

// A read roof is told from a palette colour by its alpha, which an opaque
// appearance has no other use for: the palette's is 1, a read roof's is this.
export const READ_ALPHA = 0.5;
// `?roofs=0` gives every building the palette again, to compare with.
export const READ_ROOFS = new URLSearchParams(globalThis.location?.search ?? '').get('roofs') !== '0';

/**
 * The colour of a building: the roof read off the photograph under it
 * (`roof`, 0xRRGGBB from roofcolour.js) if there is one, else the palette.
 */
export const colourOf = (b) => (READ_ROOFS && Number.isInteger(b.roof)
  ? new Color(((b.roof >> 16) & 255) / 255, ((b.roof >> 8) & 255) / 255, (b.roof & 255) / 255, READ_ALPHA)
  : pick(b.lat, b.lon));

// Where snow lies, for every roof drawn with wallAppearance: one vector that
// all of them read, so the baked boxes, the stream and the skyline turn
// white together. Zero until somebody calls snowOnRoofs(), which is a summer.
const SNOW = new Cartesian4(0, 0, 0, 0);

/**
 * Lay snow on the roofs, or take it off: every frame, with what snow.js
 * says lies (`look`, or null for none), sea level above the ellipsoid and
 * how closed the cloud above is.
 */
export function snowOnRoofs(look, seaM = 0, shade = 0) {
  return Cartesian4.fromArray(roofSnowOf(look, seaM, shade), 0, SNOW);
}

/** The facade shader on per-instance colours, dimmed by `uniforms.wallLight` at dusk. */
export function wallAppearance(uniforms) {
  const appearance = new PerInstanceColorAppearance({
    translucent: false,
    flat: false,
    fragmentShaderSource: `
      in vec3 v_positionEC;
      in vec3 v_normalEC;
      in vec4 v_color;
      uniform float wallLight;
      uniform vec4 roofSnowLies;
      ${FACADE}
      void main() {
        float own = step(v_color.a, ${((1 + READ_ALPHA) / 2).toFixed(2)});
        out_FragColor = vec4(facade(v_color.rgb, own, normalize(v_normalEC), v_positionEC, roofSnowLies) * wallLight, 1.0);
      }
    `,
  });
  uniforms.roofSnowLies = SNOW;
  appearance.uniforms = uniforms;
  return appearance;
}
