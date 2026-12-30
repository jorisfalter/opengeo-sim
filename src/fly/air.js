// The air: sky, haze, cloud and the shadow of cloud, in one pass.
//
// Before this there were four things that each had an opinion about the
// atmosphere — Cesium's sky, Cesium's fog, a flat sheet with a texture on it
// and a crowd of billboards — and none of them knew what the others thought.
// So the horizon was a white band, the deck had an edge, and the mountains
// faded towards a colour the sky behind them was not. Here a pixel is a ray:
// it is marched through one atmosphere with one sun in it, whatever it ends
// on, so what is far away dissolves into exactly the sky that is behind it.
//
// Two stages. `opengeo_air` runs on fewer pixels than the screen, because
// cloud is soft and marching it is the expensive part; `opengeo_air_mix` runs
// on all of them, puts the result over the picture without bleeding across
// the edge of a ridge, and lays the cloud shadows on the ground.
//
// **Depth.** sky.js explains at length why a post-process stage cannot know
// how far away anything is. That is true of `czm_readDepth`, which converts
// to a conventional depth and loses everything in the conversion. The texture
// itself still holds the logarithm, and undoing that by hand gives metres.
//
// Positions are metres east and north of a point that is only ever wrapped by
// whole periods of the noise, and heights are above the ellipsoid. The curve
// of the earth is the quadratic term, which is right to a metre at 100 km.
import {
  Cartesian2, Cartesian3, Cartesian4, Matrix4, PixelDatatype, PixelFormat, PostProcessStage,
  PostProcessStageComposite, PostProcessStageSampleMode, Sampler, Texture3D,
  TextureMagnificationFilter, TextureMinificationFilter, TextureWrap, Transforms,
  Simon1994PlanetaryPositions, Matrix3,
} from 'cesium';
import { SIZE, cloudNoise, sample, threshold } from './cloudnoise.js';

const DEG = Math.PI / 180;
const scratch4 = new Cartesian4();
const M = 111320;
// Everything the noise is sampled at divides this, so wrapping is invisible.
export const PERIOD_M = 192000;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/**
 * What each kind of layer looks like. A METAR gives a base and a cover; the
 * depth, the grain and the density are what cloud of that sort usually is.
 *
 *   fill    how much of the volume is cloud, for the share of sky reported
 *   grainM  the size of the noise tile, so a quarter of it is one cloud
 *   flat    0 for heaped cloud with its own tops, 1 for a level sheet
 */
export const KINDS = {
  low: {
    FEW: { depthM: 700, fill: 0.06, grainM: 8000, flat: 0, sigma: 0.045 },
    SCT: { depthM: 900, fill: 0.22, grainM: 8000, flat: 0, sigma: 0.045 },
    BKN: { depthM: 750, fill: 0.52, grainM: 9600, flat: 0.55, sigma: 0.035 },
    OVC: { depthM: 600, fill: 0.93, grainM: 12000, flat: 1, sigma: 0.022 },
  },
  mid: {
    FEW: { depthM: 300, fill: 0.12, grainM: 4000, flat: 0.5, sigma: 0.016 },
    SCT: { depthM: 350, fill: 0.27, grainM: 4000, flat: 0.5, sigma: 0.016 },
    BKN: { depthM: 450, fill: 0.55, grainM: 4800, flat: 0.8, sigma: 0.014 },
    OVC: { depthM: 700, fill: 0.95, grainM: 9600, flat: 1, sigma: 0.009 },
  },
};
const CIRRUS = { FEW: 0.25, SCT: 0.4, BKN: 0.62, OVC: 0.85 };

/** Where a layer's noise turns into cloud. */
export const edgeOf = (kind, sorted) => threshold(sorted, kind.fill) - (kind.flat === 1 ? 0.26 : 0.13);

/**
 * How high a sheet reaches over this point, as a share of its depth. The top
 * of stratocumulus is a field of cells two kilometres across with creases
 * between them, on a longer swell; seen from above that is the only thing
 * that says how far down it is. topAt() in the shader is the same sum.
 */
export function topAt(data, x, y, weather, flat) {
  const bend = weather * 0.35;
  const cells = sample(data, x / 19200 + bend, y / 19200 - bend, 0.37, 1);
  const lumps = sample(data, x / 6400, y / 6400, 0.63, 1);
  return 1 + (clamp(0.30 + cells * 0.62 + (lumps - 0.5) * 0.30 + weather * 0.5, 0.42, 1) - 1) * flat;
}

/** cloudAt() from the shader, without its finest detail: 0 clear, 1 thick. */
export function densityAt(data, layer, x, y, alt) {
  let h = (alt - layer.base) / layer.depthM;
  if (h <= 0 || h >= 1) return 0;
  const weather = sample(data, x / 48000, y / 48000, 0.31) - 0.5;
  if (layer.flat > 0) h /= topAt(data, x, y, weather, layer.flat);
  if (h >= 1) return 0;
  const n = sample(data, x / layer.grainM, y / layer.grainM, (alt / layer.grainM) * 1.3)
    + weather * (0.62 + (0.22 - 0.62) * layer.flat);
  const heap = smooth(0, 0.07, h) * (1 - smooth(0.25, 1, h) * 0.55);
  const slab = smooth(0, 0.22, h) * (1 - smooth(0.7, 1, h));
  const shape = (1 - (1 - heap) * 0.9) * (1 - layer.flat) + (1 - (1 - slab) * 0.35) * layer.flat;
  return clamp((n * shape - layer.edge) / 0.26, 0, 1) * (h > 0.9 ? (1 - h) * 10 : 1);
}

/** Sunlight left after the air it crossed, per colour, one above it all. */
export function sunlight(elevationDeg, heightM = 0, haze = 0.05) {
  const mu = Math.sin(elevationDeg * DEG);
  const up = Math.max(mu, 0);
  const mass = 1 / (up + 0.025 * Math.exp(-11 * up));
  const thin = Math.exp(-heightM / 8000);
  const set = smooth(-1.6, 0.8, elevationDeg + Math.sqrt(Math.max(0, heightM)) * 0.0321);
  return [[5.8, 0.65], [13.5, 1.88], [33.1, 0.085]].map(([r, o]) =>
    set * Math.exp(-(r * 8e-3 * thin + o * 1.5e-2 + haze * thin) * mass));
}

// As many trails as the shader has room for.
export const TRAILS = 16;
// And as many straight pieces of steam over cooling towers (plumes.js).
export const PLUMES = 20;

const COMMON = `
precision highp float;
precision highp sampler3D;
uniform highp sampler2D depthTexture;
uniform sampler3D u_noise;
uniform vec4 u_layer0;    // base, depth, threshold, extinction
uniform vec4 u_layer1;
uniform vec4 u_layer2;
uniform vec4 u_look0;     // 1/grain, flat, gain, unused
uniform vec4 u_look1;
uniform vec4 u_look2;
uniform vec4 u_cirrus;    // height, amount, unused, unused
uniform float u_layers;
uniform vec3 u_east;      // eye space
uniform vec3 u_north;
uniform vec3 u_up;
uniform vec3 u_sun;       // east, north, up
uniform vec4 u_at;        // east, north, height, ground
uniform vec2 u_tan;
const float R = 6371000.0;
const float FAR = 1.0e8;

float distanceAt(vec2 uv, float slant) {
  float d = texture(depthTexture, uv).r;
  if (d >= 1.0 || d <= 0.0) return FAR;
  float z = exp2(d * czm_log2FarDepthFromNearPlusOne) - 1.0 + czm_currentFrustum.x;
  return min(FAR, z * slant);
}
vec3 eyeRay(vec2 uv) { return vec3((uv * 2.0 - 1.0) * u_tan, -1.0); }
vec3 toLocal(vec3 e) { return vec3(dot(e, u_east), dot(e, u_north), dot(e, u_up)); }
// A point along the ray, with the earth falling away under it.
vec3 along(vec3 dir, float t) {
  float flatM = t * length(dir.xy);
  return vec3(u_at.xy + dir.xy * t, u_at.z + dir.z * t + flatM * flatM / (2.0 * R));
}
float remap01(float v, float lo, float hi) { return clamp((v - lo) / (hi - lo), 0.0, 1.0); }

// How high a sheet reaches here: cells two kilometres across with creases
// between them, on a longer swell. The same sum as topAt() in the script.
float topAt(vec2 p, float weather, float level) {
  float bend = weather * 0.35;
  float cells = textureLod(u_noise, vec3(p / 19200.0 + vec2(bend, -bend), 0.37), 0.0).g;
  float lumps = textureLod(u_noise, vec3(p / 6400.0, 0.63), 0.0).g;
  return mix(1.0, clamp(0.30 + cells * 0.62 + (lumps - 0.5) * 0.30 + weather * 0.5, 0.42, 1.0), level);
}

float cloudAt(vec3 p, vec4 layer, vec4 look, float detail) {
  float h = (p.z - layer.x) / layer.y;
  if (h <= 0.0 || h >= 1.0) return 0.0;
  // Weather: the same noise read very large, so cloud gathers in some
  // places and leaves others open instead of being spread like wallpaper.
  float weather = textureLod(u_noise, vec3(p.xy / 48000.0, 0.31), 0.0).r - 0.5;
  if (look.y > 0.0) h /= topAt(p.xy, weather, look.y);
  if (h >= 1.0) return 0.0;
  float n = textureLod(u_noise, p * vec3(look.x, look.x, look.x * 1.3), 0.0).r;
  n += weather * mix(0.62, 0.22, look.y);
  // Heaped cloud is flat underneath and narrows upwards; a sheet is not.
  float heap = smoothstep(0.0, 0.07, h) * (1.0 - smoothstep(0.25, 1.0, h) * 0.55);
  float slab = smoothstep(0.0, 0.22, h) * (1.0 - smoothstep(0.7, 1.0, h));
  float edge = layer.z;
  float shape = mix(1.0 - (1.0 - heap) * 0.9, 1.0 - (1.0 - slab) * 0.35, look.y);
  float d = remap01(n * shape, edge, edge + 0.26);
  if (h > 0.9) d *= (1.0 - h) * 10.0;
  if (d <= 0.0 || detail <= 0.0) return d;
  float fine = textureLod(u_noise, p / 1200.0, 0.0).g;
  float finer = textureLod(u_noise, p / 375.0 + 0.4, 0.0).g;
  float bite = (fine * 0.62 + finer * 0.38);
  bite = mix(1.0 - bite, bite, smoothstep(0.1, 0.5, h));
  return remap01(d, bite * detail * mix(0.62, 0.34, look.y), 1.0);
}
`;

const MARCH = `
${COMMON}
uniform vec3 u_sunColor;
uniform vec3 u_skyColor;
uniform vec3 u_groundColor;
uniform vec4 u_haze;      // extinction at the ground, its depth, falloff, sun gain
uniform float u_steps;
uniform vec2 u_lid;       // height of the lowest deck, how closed it is
uniform sampler2D colorTexture;
in vec2 v_textureCoordinates;

const vec3 BR = vec3(5.8e-6, 13.5e-6, 33.1e-6);
const vec3 BO = vec3(0.65e-6, 1.88e-6, 0.085e-6);

float hg(float mu, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (12.566 * pow(max(1.0 + g2 - 2.0 * g * mu, 1e-4), 1.5));
}
float hazeAt(float h) {
  return u_haze.x * exp(-max(0.0, h - u_at.w - u_haze.y) / u_haze.z);
}

// Single scattering along the ray, with a constant share added for the light
// that has bounced more than once; without that share the horizon goes brown.
void air(vec3 dir, float far, out vec3 seen, out vec3 light) {
  seen = vec3(1.0);
  light = vec3(0.0);
  // Leave at 60 km up, or where the ray meets the sea.
  float a = dot(dir.xy, dir.xy) / (2.0 * R);
  float c = u_at.z - 60000.0;
  float out60 = c < 0.0 ? 2.0 * -c / (dir.z + sqrt(max(0.0, dir.z * dir.z - 4.0 * a * c))) : far;
  float end = min(far, out60);
  float mu = dot(dir, u_sun);
  float phaseR = 0.0597 * (1.0 + mu * mu);
  float phaseM = 0.42 * hg(mu, 0.70) + 0.30 * hg(mu, 0.25) + 0.12 * hg(mu, -0.1);
  float up = max(u_sun.z, 0.0);
  float mass = 1.0 / (up + 0.025 * exp(-11.0 * up));
  // With the sun down the earth's shadow has a height, and air above it is
  // still lit: that is all twilight is.
  float down = max(0.0, -u_sun.z);
  float shadow = R * (1.0 / sqrt(max(1e-3, 1.0 - down * down)) - 1.0);
  const int N = 18;
  float last = 0.0;
  for (int i = 1; i <= N; i++) {
    float f = float(i) / float(N);
    float t = end * f * f;
    float ds = t - last;
    float h = max(0.0, along(dir, last + ds * 0.5).z);
    last = t;
    float thin = exp(-h / 8000.0);
    float m = hazeAt(h);
    vec3 br = BR * thin;
    float ozone = max(0.0, 1.0 - abs(h - 25000.0) / 15000.0);
    vec3 ext = br + vec3(m) * 1.08 + BO * ozone;
    vec3 step_ = exp(-ext * ds);
    vec3 sunT = exp(-(BR * 8000.0 * thin + BO * 15000.0 + vec3(m * u_haze.z * 0.9)) * mass);
    sunT *= smoothstep(shadow * 0.75 - 1.0, shadow * 1.35 + 900.0 * step(0.0001, down), h + 1.0);
    // Under a closed deck the haze is lit by the deck and not by the sun.
    float lid = u_lid.y * (1.0 - smoothstep(u_lid.x + 50.0, u_lid.x + 400.0, h));
    vec3 single = sunT * (1.0 - lid * 0.96) * (br * phaseR + m * phaseM);
    sunT = mix(sunT, vec3(dot(sunT, vec3(0.33))) * 6.5, lid);
    // Droplets scatter every colour alike, and near the ground half of what
    // they catch came up off the land: haze is paler than the sky, not bluer.
    vec3 pale = mix(u_skyColor, vec3(dot(u_skyColor, vec3(0.3, 0.5, 0.2))), 0.7);
    vec3 multi = (sunT * 0.34 + u_skyColor * 0.62) * br * 0.060 + (sunT * 0.34 + pale * 0.62) * m * 0.046;
    vec3 s = (single + multi) * u_haze.w;
    light += seen * s * (1.0 - step_) / max(ext, vec3(1e-9));
    seen *= step_;
  }
}

// Where the ray crosses a height: nearest and farthest positive roots.
vec2 crossing(vec3 dir, float height) {
  float a = dot(dir.xy, dir.xy) / (2.0 * R);
  float c = u_at.z - height;
  float disc = dir.z * dir.z - 4.0 * a * c;
  if (disc < 0.0) return vec2(-1.0);
  float s = sqrt(disc);
  float q = -0.5 * (dir.z + (dir.z < 0.0 ? -s : s));
  float r0 = c / q;
  float r1 = a > 1e-14 ? q / a : -1.0;
  return vec2(min(r0, r1), max(r0, r1));
}

void slab(vec3 dir, vec4 layer, out float t0, out float t1) {
  float base = layer.x;
  float top = layer.x + layer.y;
  t0 = 0.0; t1 = -1.0;
  vec2 b = crossing(dir, base);
  vec2 t = crossing(dir, top);
  if (u_at.z < base) {
    if (b.y <= 0.0) return;
    t0 = b.y; t1 = t.y;
  } else if (u_at.z > top) {
    if (t.x <= 0.0) return;
    t0 = t.x; t1 = b.x > 0.0 ? b.x : t.y;
  } else {
    t0 = 0.0;
    t1 = b.x > 0.0 ? b.x : t.y;
  }
}

void march(vec3 dir, float far, vec4 layer, vec4 look, float jitter,
           inout vec3 lit, inout float through, inout vec2 mean) {
  float t0, t1;
  slab(dir, layer, t0, t1);
  t1 = min(t1, min(far, 140000.0));
  if (t1 <= t0 || through < 0.02) return;
  float span = min(t1 - t0, 45000.0 + layer.y * 8.0);
  // Short steps close by, long ones far away: a step should be about as wide
  // as the pixel it ends up in.
  float mu = dot(dir, u_sun);
  float phase0 = mix(hg(mu, 0.78), hg(mu, -0.18), 0.42);
  float phase1 = mix(hg(mu, 0.39), hg(mu, -0.09), 0.42);
  float phase2 = mix(hg(mu, 0.18), hg(mu, -0.04), 0.42);
  float n = clamp(span / (layer.y * 0.055), 14.0, u_steps);
  float grow = t0 < 3000.0 && span > 6000.0 ? 2.0 : 1.0;
  float prev = 0.0;
  // From above, a sheet is a landscape: what matters is exactly where the ray
  // meets it. Long strides through the clear air over the creases, the
  // surface found by halving, and short strides from there on.
  float top = layer.x + layer.y;
  bool over = look.y > 0.4 && u_at.z > top;
  float relief = look.y * smoothstep(top - layer.y * 0.5, top, u_at.z);
  float stride = span / (n * 0.6);
  bool found = false;
  float slope = -1.0e3;
  for (float i = 0.0; i < n; i += 1.0) {
    float ds, t;
    if (over) {
      if (prev >= span) break;
      ds = found ? min(stride, max(layer.y * 0.05, (t0 + prev) * 0.004)) : stride;
      t = t0 + prev + ds * jitter;
    } else {
      float edge = span * pow((i + 1.0) / n, grow);
      ds = edge - prev;
      t = t0 + prev + ds * jitter;
    }
    vec3 p = along(dir, t);
    float fineness = 1.0 - smoothstep(9000.0, 45000.0, t);
    float d = cloudAt(p, layer, look, fineness);
    if (over && !found && d > 0.001) {
      float lo = max(t0, t - ds);
      float hi = t;
      for (int k = 0; k < 5; k++) {
        float mid = (lo + hi) * 0.5;
        if (cloudAt(along(dir, mid), layer, look, fineness) > 0.001) hi = mid; else lo = mid;
      }
      found = true;
      prev = hi - t0;
      continue;
    }
    prev += ds;
    if (d <= 0.001) { found = false; continue; }
    float sigma = d * layer.w;
    // Towards the sun, in lengthening strides.
    float depth = 0.0;
    float reach = layer.y * 0.07;
    vec3 q = p;
    vec3 sunward = normalize(vec3(u_sun.xy, max(u_sun.z, 0.09)));
    for (int k = 0; k < 5; k++) {
      q += sunward * reach;
      depth += cloudAt(q, layer, look, k < 2 ? fineness * 0.6 : 0.0) * reach;
      reach *= 1.75;
    }
    depth *= layer.w;
    // Three orders of scattering, each dimmer, wider and further reaching.
    float direct = exp(-depth) * phase0 + 0.5 * exp(-depth * 0.28) * phase1 + 0.30 * exp(-depth * 0.07) * phase2;
    float h = clamp((p.z - layer.x) / layer.y, 0.0, 1.0);
    // Skylight from above, and what the ground sends back from below.
    vec3 ambient = u_skyColor * mix(0.42, 1.0, h) + u_groundColor * (1.0 - h) * 0.55;
    vec3 colour = u_sunColor * direct * 13.0 + ambient;
    // A sheet is deep enough that light arrives from everywhere at once.
    // From above that is not the whole story: a flank turned from the sun and
    // the crease behind it see less of it, and are lit by blue sky instead.
    // The tilt of the surface is worked out once, where the ray meets it.
    if (relief > 0.0 && slope < -100.0) {
      vec2 way = u_sun.xy / max(length(u_sun.xy), 1e-3);
      float w0 = textureLod(u_noise, vec3(p.xy / 48000.0, 0.31), 0.0).r - 0.5;
      float rise = topAt(p.xy + way * 160.0, w0, look.y) - topAt(p.xy - way * 160.0, w0, look.y);
      slope = rise * layer.y / 320.0 * min(length(u_sun.xy) / max(u_sun.z, 0.05), 2.5);
    }
    float shade = mix(1.0, (0.22 + 0.98 * exp(-depth * 0.16)) * clamp(1.0 - slope * 0.9, 0.3, 1.3), relief);
    float crease = mix(1.0, smoothstep(0.2, 0.95, h), relief * 0.7);
    colour *= mix(1.0, 0.55 + 0.45 * crease, relief);
    colour += u_sunColor * look.y * (0.66 + 0.40 * h) * (0.35 + u_sun.z) * shade * crease * mix(1.0, 0.85, relief);
    // Exposed for the cloud, as a camera would be: with the sun up it is all
    // brighter than white, and what is white has no shape.
    colour *= mix(1.0, 0.70, relief * smoothstep(0.12, 0.40, u_sun.z));
    float a = 1.0 - exp(-sigma * ds);
    float w = through * a;
    lit += colour * w;
    mean += vec2(t, 1.0) * w;
    through *= 1.0 - a;
    if (through < 0.015) { through = 0.0; break; }
  }
}

void main() {
  vec3 ray = eyeRay(v_textureCoordinates);
  float slant = length(ray);
  vec3 dir = toLocal(ray / slant);
  float far = distanceAt(v_textureCoordinates, slant);
  bool sky = far >= FAR * 0.5;

  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 lit = vec3(0.0);
  float through = 1.0;
  vec2 mean = vec2(0.0);
  if (u_layers > 0.5) march(dir, far, u_layer0, u_look0, jitter, lit, through, mean);
  if (u_layers > 1.5) march(dir, far, u_layer1, u_look1, jitter, lit, through, mean);
  if (u_layers > 2.5) march(dir, far, u_layer2, u_look2, jitter, lit, through, mean);

  // Cirrus: ice, a kilometre of almost nothing. One sample on a shell, the
  // noise drawn out along the wind up there.
  if (u_cirrus.y > 0.0 && through > 0.02) {
    vec2 hit = crossing(dir, u_cirrus.x);
    float t = u_at.z < u_cirrus.x ? hit.y : hit.x;
    if (t > 0.0 && t < min(far, 260000.0)) {
      vec2 p = along(dir, t).xy;
      float bend = textureLod(u_noise, vec3(p / 96000.0, 0.7), 0.0).r;
      vec2 s = vec2(p.x * 0.8 + p.y * 0.6, p.y * 0.8 - p.x * 0.6) + bend * vec2(9000.0, 16000.0);
      float n = textureLod(u_noise, vec3(s / vec2(96000.0, 16000.0), 0.12), 0.0).r * 0.55
              + textureLod(u_noise, vec3(s / vec2(38400.0, 4800.0), 0.55), 0.0).r * 0.3
              + textureLod(u_noise, vec3(s / vec2(12000.0, 1500.0), 0.8), 0.0).g * 0.15;
      float open = textureLod(u_noise, vec3(p / 192000.0, 0.2), 0.0).r;
      float a = smoothstep(0.72 - u_cirrus.y * 0.42, 1.0 - u_cirrus.y * 0.25, n * 0.75 + open * 0.35);
      a *= 0.62 * smoothstep(260000.0, 90000.0, t);
      float mu = dot(dir, u_sun);
      vec3 colour = u_sunColor * (hg(mu, 0.75) * 1.7 + 0.42) + u_skyColor * 0.5;
      lit += colour * a * through;
      mean += vec2(t, 1.0) * a * through;
      through *= 1.0 - a;
    }
  }

  vec3 seen, light;
  air(dir, sky ? 1.0e7 : far, seen, light);
  vec3 total = light * through;
  if (mean.y > 0.0) {
    vec3 seenC, lightC;
    air(dir, mean.x / mean.y, seenC, lightC);
    total += lit * seenC + lightC * (1.0 - through);
  }
  out_FragColor = vec4(total, through * dot(seen, vec3(0.3, 0.5, 0.2)));
}
`;

// The march starts every ray a different fraction of a step in, which trades
// bands for grain. Averaged over five by five of its own pixels the grain is
// gone: that is what the pattern was made for. Done before the picture is
// enlarged, because after it every grain is a dot four pixels wide.
const SOFT = `
${COMMON}
uniform sampler2D u_air;
uniform vec2 u_airSize;
in vec2 v_textureCoordinates;
void main() {
  vec2 uv = v_textureCoordinates;
  float slant = length(eyeRay(uv));
  float own = log2(distanceAt(uv, slant) + 1.0);
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int y = -2; y <= 2; y++) {
    for (int x = -2; x <= 2; x++) {
      vec2 suv = uv + vec2(float(x), float(y)) / u_airSize;
      if (suv.x < 0.0 || suv.y < 0.0 || suv.x > 1.0 || suv.y > 1.0) continue;
      float there = log2(distanceAt(suv, slant) + 1.0);
      float w = (1.0 - abs(float(x)) / 3.0) * (1.0 - abs(float(y)) / 3.0) * exp(-abs(there - own) * 9.0);
      sum += textureLod(u_air, suv, 0.0) * w;
      total += w;
    }
  }
  out_FragColor = sum / max(total, 1e-5);
}
`;

const MIX = `
${COMMON}
uniform sampler2D colorTexture;
uniform sampler2D u_air;
uniform vec2 u_airSize;
uniform vec3 u_sunDisc;
uniform vec3 u_shade;     // strength of a cloud shadow, unused, daylight
uniform vec3 u_warm;      // colour of the light on the ground
uniform float u_trails;   // how many condensation trails
uniform vec4 u_trailHead[${TRAILS}]; // metres east, north and up of the eye; age in s
uniform vec4 u_trailTail[${TRAILS}];
uniform vec4 u_trailLook[${TRAILS}]; // life in s, strength, metres flown, unused
uniform vec3 u_trailSun;  // the sun at eleven kilometres
uniform vec3 u_skyColor;
uniform float u_plumes;   // how many pieces of steam
uniform vec4 u_plumeFrom[${PLUMES}]; // metres east, north and up of the eye; radius
uniform vec4 u_plumeTo[${PLUMES}];
uniform vec4 u_plumeLook[${PLUMES}]; // how solid at each end, unused, unused
uniform vec3 u_plumeSun;  // the sun on low cloud, less under a deck
uniform float u_plumeRisen; // how far its lumps have climbed
uniform vec4 u_haze;      // extinction at the ground, its depth, falloff, sun gain
in vec2 v_textureCoordinates;

// The steam over a cooling tower: a few straight pieces, each a cone with
// round ends that leans downwind and widens (plumes.js works out where). Here
// for the reason the trails are: it has to be in front of the sky and behind
// a ridge. Unlike a trail it is solid, so it has a lit side and a shaded one,
// and an edge that billows: the cloud noise, read where the ray meets the
// cone, moves that edge in and out. That noise already blows along with the
// wind, as the clouds do (u_at); here it climbs as well.
vec3 plumes(vec3 c, vec3 dir, float far) {
  float pixel = 2.0 * u_tan.y / czm_viewport.w;
  for (int i = 0; i < ${PLUMES}; i++) {
    if (float(i) >= u_plumes) break;
    vec3 head = u_plumeFrom[i].xyz;
    vec3 run = u_plumeTo[i].xyz - head;
    float len = max(length(run), 1.0);
    vec3 e = run / len;
    // Where along the piece this ray passes it closest.
    float b = dot(e, dir);
    float across = max(1.0 - b * b, 1e-6);
    float s = clamp((b * dot(head, dir) - dot(head, e)) / across, 0.0, len);
    vec3 p = head + e * s;
    float t = dot(p, dir);
    if (t <= 0.0) continue;
    float f = s / len;
    float wide = mix(u_plumeFrom[i].w, u_plumeTo[i].w, f);
    // Never thinner than a pixel, but then as much fainter.
    float drawn = sqrt(wide * wide + 0.36 * pixel * pixel * t * t);
    vec3 off = p - dir * t;
    float q = length(off) / drawn;
    if (q > 1.15) continue;
    // The ray enters it this far before it passes the middle.
    float front = t - drawn * sqrt(max(1.0 - q * q, 0.0));
    if (front >= far) continue;
    vec3 w = u_at.xyz + dir * max(front, 0.0) - vec3(0.0, 0.0, u_plumeRisen);
    // Lumps smaller than a pixel would only glitter: far off they are left
    // out, the finer ones first (a voxel of each is 3 m and 9 m).
    float grain = pixel * t;
    float lump = 0.6 * mix(0.46, textureLod(u_noise, w / 600.0, 0.0).r, clamp(36.0 / grain - 0.5, 0.0, 1.0))
      + 0.4 * mix(0.46, textureLod(u_noise, w / 200.0 + 0.37, 0.0).r, clamp(12.0 / grain - 0.5, 0.0, 1.0));
    lump = clamp((lump - 0.30) / 0.32, 0.0, 1.0);
    float edge = 0.62 + 0.5 * lump;
    float a = 1.0 - smoothstep(0.72 * edge, edge, q);
    a *= mix(u_plumeLook[i].x, u_plumeLook[i].y, f) * min(1.0, wide / drawn);
    // Flown into, it thins to nothing rather than cutting the view in two.
    a *= smoothstep(0.0, 1.5 * wide, t);
    // The haze between here and there, which is thickest near the ground.
    float there = u_at.z + dir.z * t;
    float murk = 0.0;
    for (int k = 0; k < 3; k++) {
      float h = mix(u_at.z, there, float(k) * 0.5);
      murk += u_haze.x * exp(-max(0.0, h - u_at.w - u_haze.y) / u_haze.z) * (k == 1 ? 0.5 : 0.25);
    }
    a *= exp(-murk * t);
    if (a <= 0.003) continue;
    // Lit as a ball would be where the ray meets it.
    vec3 n = normalize(-off / drawn - dir * sqrt(max(edge * edge - q * q, 0.0)));
    float sunny = smoothstep(-0.5, 0.9, dot(n, u_sun));
    vec3 colour = u_plumeSun * (0.28 + 0.72 * sunny) + u_skyColor * (0.30 + 0.12 * n.z);
    colour *= 0.88 + 0.12 * lump;
    c = mix(c, colour, a);
  }
  return c;
}

// Condensation trails, each a tube of ice from a point behind the aeroplane
// to where it has gone or has not formed yet. Here and not as something in
// the scene, because ice in front of the sky has no depth of its own to give,
// and what has none is behind the sky; and at the full size of the picture,
// because a fresh one is three pixels wide.
vec3 trails(vec3 c, vec3 dir, float far, float clear) {
  float mu = dot(dir, u_sun);
  float glare = 0.4375 / (12.566 * pow(max(1.5625 - 1.5 * mu, 1e-4), 1.5));
  vec3 lit = u_trailSun * (glare * 1.7 + 0.46) + u_skyColor * 0.5;
  float pixel = 2.0 * u_tan.y / czm_viewport.w;
  for (int i = 0; i < ${TRAILS}; i++) {
    if (float(i) >= u_trails) break;
    vec3 head = u_trailHead[i].xyz;
    vec3 run = u_trailTail[i].xyz - head;
    float len = max(length(run), 1.0);
    vec3 e = run / len;
    // Where along the trail this ray passes it closest.
    float b = dot(e, dir);
    float across = max(1.0 - b * b, 1e-6);
    float s = clamp((b * dot(head, dir) - dot(head, e)) / across, 0.0, len);
    // It follows the earth and the line between its ends does not.
    vec3 p = head + e * s + vec3(0.0, 0.0, s * (len - s) / (2.0 * R));
    float t = dot(p, dir);
    if (t <= 0.0 || t >= far) continue;
    vec3 off = p - dir * t;
    float age = mix(u_trailHead[i].w, u_trailTail[i].w, s / len);
    float wide = 12.0 + 0.3 * age;
    // Never thinner than a pixel, but then as much fainter.
    float drawn = sqrt(wide * wide + 0.36 * pixel * pixel * t * t);
    float near = dot(off, off) / (drawn * drawn);
    if (near > 12.0) continue;
    float depth = 0.9 * sqrt(12.0 / wide) * (wide / drawn) * exp(-0.5 * near) / max(sqrt(across), 0.12);
    depth *= 1.0 - smoothstep(0.45, 1.0, age / u_trailLook[i].x);
    // The older, the more it has come apart into tufts.
    float tuft = textureLod(u_noise, vec3((u_trailLook[i].z - s) / 6000.0, 0.37, float(i % 7) / 7.0), 0.0).r;
    depth *= mix(1.0, smoothstep(0.25, 0.65, tuft) * 1.5, smoothstep(15.0, 150.0, age));
    float a = (1.0 - exp(-depth)) * u_trailLook[i].y;
    // Looking up at one, the cloud and the air in the ray are in front of it.
    // Looking down on one they are behind it.
    float higher = smoothstep(-300.0, 0.0, p.z + t * t / (2.0 * R));
    a *= mix(1.0, clear, higher);
    c = c * (1.0 - a * mix(1.0, 0.5, higher)) + lit * a;
  }
  return c;
}

vec3 shoulder(vec3 c) {
  // Untouched to 0.5, then bending towards white. Rational rather than
  // exponential, so the sky round the sun still has a gradient in it, and by
  // brightness rather than by channel, so it stays its own colour.
  float l = max(c.r, max(c.g, c.b));
  if (l <= 0.5) return c;
  float over = l - 0.5;
  float bent = 0.5 + 0.5 * over * (1.0 + over / 36.0) / (0.62 + over);
  vec3 kept = c * (bent / l);
  return mix(kept, vec3(bent), smoothstep(1.0, 9.0, l) * 0.7);
}

void main() {
  vec2 uv = v_textureCoordinates;
  vec3 ray = eyeRay(uv);
  float slant = length(ray);
  vec3 dir = toLocal(ray / slant);
  float far = distanceAt(uv, slant);

  // The four air samples round this pixel, each weighed by whether it was
  // looking at the same thing. Without that a ridge wears a halo of sky.
  vec2 at = uv * u_airSize - 0.5;
  vec2 cell = floor(at);
  vec2 f = at - cell;
  vec4 sum = vec4(0.0);
  float total = 0.0;
  float own = log2(far + 1.0);
  for (int k = 0; k < 4; k++) {
    vec2 o = vec2(float(k & 1), float(k >> 1));
    vec2 suv = clamp((cell + o + 0.5) / u_airSize, vec2(0.0), vec2(1.0));
    float there = log2(distanceAt(suv, slant) + 1.0);
    vec2 b = mix(1.0 - f, f, o);
    float w = b.x * b.y * exp(-abs(there - own) * 9.0) + 1e-5;
    sum += textureLod(u_air, suv, 0.0) * w;
    total += w;
  }
  vec4 air = sum / total;
  // Not one of the four looked at what this pixel looks at: a wire they all
  // missed, or the sky right beside a wire they all hit. The mean of them is
  // then sky laid over the wire and a black edge along it, so look a cell or
  // two further, and failing that take the little air there is up to it.
  if (total < 2e-4) {
    vec4 wide = vec4(0.0);
    float match_ = 0.0;
    for (int y = -2; y <= 2; y++) {
      for (int x = -2; x <= 2; x++) {
        vec2 suv = clamp((floor(at + 0.5) + vec2(float(x), float(y)) + 0.5) / u_airSize, vec2(0.0), vec2(1.0));
        float w = exp(-abs(log2(distanceAt(suv, slant) + 1.0) - own) * 9.0);
        wide += textureLod(u_air, suv, 0.0) * w;
        match_ += w;
      }
    }
    if (match_ > 0.01) air = wide / match_;
    else if (far < FAR * 0.5) air = mix(vec4(0.0, 0.0, 0.0, 1.0), air, 1.0 - exp(-far / 15000.0));
  }

  vec3 scene = pow(max(texture(colorTexture, uv).rgb, vec3(0.0)), vec3(2.2));
  // What the picture had to clip — the sun on the water, a lamp — was
  // brighter than white, and gets some of that back.
  scene *= 1.0 + 3.5 * pow(smoothstep(0.72, 1.0, min(scene.r, scene.g)), 2.0);
  if (far < FAR * 0.5) {
    if (u_shade.x > 0.0 && far > 2.0) {
      // Up from the ground towards the sun to where the cloud is.
      vec3 p = along(dir, far);
      float block = 0.0;
      vec3 s = vec3(u_sun.xy / max(u_sun.z, 0.12), 1.0);
      if (u_layers > 0.5) block += cloudAt(p + s * max(0.0, u_layer0.x + u_layer0.y * 0.3 - p.z), u_layer0 , u_look0, 0.0);
      if (u_layers > 1.5) block += cloudAt(p + s * max(0.0, u_layer1.x + u_layer1.y * 0.3 - p.z), u_layer1 , u_look1, 0.0) * 0.6;
      scene *= 1.0 - u_shade.x * smoothstep(0.0, 0.55, block);
    }
    scene *= u_warm;
  } else {
    // What is behind the sky here is Cesium's star box and the moon. The box
    // is shown from dusk on (sky.js), and its stars were carried through the
    // air as they are, so a twilight sky still bright enough to read by was
    // already dotted with them. A star is a point that has to beat the sky
    // round it, so the dim ones go as the sky brightens, and the moon, bright
    // enough to see by day, stays.
    float skyL = dot(air.rgb, vec3(0.2126, 0.7152, 0.0722));
    float dim = 1.0 - smoothstep(0.35, 0.8, max(scene.r, max(scene.g, scene.b)));
    scene *= 1.0 - dim * smoothstep(0.004, 0.05, skyL);
    float mu = dot(dir, u_sun);
    // Half a degree across, and dimmer at the limb.
    float disc = smoothstep(0.9999885, 0.9999925, mu);
    scene += u_sunDisc * disc * 12.0;
  }
  vec3 c = scene * air.a + air.rgb;
  if (u_plumes > 0.5) c = plumes(c, dir, far);
  if (u_trails > 0.5) c = trails(c, dir, far, air.a);
  c = shoulder(c);
  c = pow(c, vec3(1.0 / 2.2));
  // A little of what a camera does to a hazy day: blacks down, colour up.
  // By day only; at night there is nothing to spare at the dark end.
  float l = dot(c, vec3(0.3, 0.59, 0.11));
  vec3 graded = mix(vec3(l), c, 1.16);
  graded = mix(graded, graded * graded * (3.0 - 2.0 * graded), 0.34);
  c = mix(c, max(graded, vec3(0.0)), u_shade.z);
  // A clear sky is a slow gradient and eight bits show the steps in it.
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  out_FragColor = vec4(c + (n - 0.5) / 255.0, 1.0);
}
`;

/** Whether this browser can do it at all. */
export const airSupported = (scene) => Boolean(scene.context.webgl2 && scene.context.depthTexture);

/**
 * How much work the air is allowed to be, from 0 to 1: how many pixels are
 * marched and in how many steps. Pixels go by ratio, because it is halving
 * them that you feel and not taking away ten thousand.
 */
export function effort(level) {
  const q = clamp(level, 0, 1);
  return { pixels: 7e4 * 6 ** q, steps: Math.round(24 + 40 * q) };
}

/**
 * The next level for a machine that takes `ms` a frame. A little slow is a
 * small step down; a slideshow is a big one, so that it lasts seconds.
 */
export function nextLevel(level, ms, ceiling = 1) {
  if (ms > 36) return Math.max(0, level - (ms > 55 ? 0.35 : 0.15));
  if (ms < 22) return Math.min(ceiling, level + 0.1);
  return level;
}
const REMEMBER = 'opengeo.air';

export function createAir(viewer) {
  const { scene } = viewer;
  const params = new URLSearchParams(location.search);
  const v4 = () => new Cartesian4();
  const u = {
    layer: [v4(), v4(), v4()],
    look: [v4(), v4(), v4()],
    cirrus: v4(), count: 0,
    east: new Cartesian3(), north: new Cartesian3(), up: new Cartesian3(),
    sun: new Cartesian3(0, 0, 1), at: v4(), tan: new Cartesian2(1, 1),
    sunColor: new Cartesian3(1, 1, 1), skyColor: new Cartesian3(0.3, 0.4, 0.6),
    groundColor: new Cartesian3(0.1, 0.1, 0.1), haze: v4(),
    disc: new Cartesian3(), shade: new Cartesian3(), warm: new Cartesian3(1, 1, 1),
    size: new Cartesian2(1, 1), lid: new Cartesian2(1e6, 0),
    trails: 0, trailSun: new Cartesian3(),
    heads: Array.from({ length: TRAILS }, v4), tails: Array.from({ length: TRAILS }, v4), looks: Array.from({ length: TRAILS }, v4),
    plumes: 0, plumeSun: new Cartesian3(), plumeRisen: 0,
    plumeFrom: Array.from({ length: PLUMES }, v4), plumeTo: Array.from({ length: PLUMES }, v4), plumeLook: Array.from({ length: PLUMES }, v4),
  };
  // The same for each piece of steam.
  const plumeEnds = Array.from({ length: PLUMES }, () => [new Cartesian3(), new Cartesian3()]);
  // Both ends of each trail in earth-fixed metres; relative to the eye in sync().
  const ends = Array.from({ length: TRAILS }, () => [new Cartesian3(), new Cartesian3()]);
  let noise = null;
  let texture = null;
  let stage = null;
  let enabled = true;
  let steps = 64;
  let origin = null;
  let drift = { x: 0, y: 0 };
  let last = null;
  let pace = 28;
  let waited = 0;
  let laid = [];
  let gone = false;

  // How many pixels to march. Software rendering — a CI runner — gets few:
  // it has to be right there, not pretty. `?air=high` is for photographs.
  const debug = scene.context._gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = debug ? String(scene.context._gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : '';
  const software = /swiftshader|llvmpipe|software/i.test(renderer);
  const phone = window.matchMedia('(pointer: coarse)').matches;
  const high = params.get('air') === 'high';
  // Two ceilings: what suits the device, and what the page asks for.
  const most = phone ? 0.4 : 1;
  let ceiling = most;
  let level = most;
  let budget = 0;
  const work = (to) => {
    level = clamp(to, 0, ceiling);
    ({ pixels: budget, steps } = effort(level));
    if (high) { budget = 3.6e5; steps = 64; } else if (software) { budget = 3e4; steps = 24; }
  };
  // Start where the last flight on this machine ended up, one step braver:
  // finding out all over again is half a minute of slideshow.
  let kept = NaN;
  try { kept = parseFloat(localStorage.getItem(REMEMBER)); } catch { /* private window */ }
  work(Number.isFinite(kept) ? kept + 0.1 : most);
  let climbs = 6;
  let settled = Infinity;
  const scale = () => clamp(Math.sqrt(budget / (scene.drawingBufferWidth * scene.drawingBufferHeight)), 0.12, 1);

  // Built a few slices at a time: a third of a second in one go is a frozen
  // cockpit, and nobody misses the clouds for the first moments of loading.
  (async () => {
    const making = cloudNoise();
    let step = making.next();
    while (!step.done) {
      const until = performance.now() + (software ? 4000 : 9);
      while (!step.done && performance.now() < until) step = making.next();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    if (gone) return;
    noise = step.value;
    texture = new Texture3D({
      context: scene.context,
      width: SIZE, height: SIZE, depth: SIZE, flipY: false,
      pixelFormat: PixelFormat.RG,
      pixelDatatype: PixelDatatype.UNSIGNED_BYTE,
      source: { arrayBufferView: noise.data, width: SIZE, height: SIZE, depth: SIZE },
      sampler: new Sampler({
        wrapS: TextureWrap.REPEAT, wrapT: TextureWrap.REPEAT, wrapR: TextureWrap.REPEAT,
        minificationFilter: TextureMinificationFilter.LINEAR,
        magnificationFilter: TextureMagnificationFilter.LINEAR,
      }),
    });
    build();
    settled = performance.now() + 15000;
  })();

  let builtFor = 0;
  function build() {
    if (stage) scene.postProcessStages.remove(stage);
    builtFor = scale();
    const shared = {
      u_noise: () => texture,
      u_layer0: () => { sync(false); return u.layer[0]; }, u_layer1: () => u.layer[1], u_layer2: () => u.layer[2],
      u_look0: () => u.look[0], u_look1: () => u.look[1], u_look2: () => u.look[2],
      u_cirrus: () => u.cirrus, u_layers: () => u.count,
      u_east: () => { sync(false); return u.east; }, u_north: () => u.north, u_up: () => u.up,
      u_sun: () => u.sun, u_at: () => u.at, u_tan: () => u.tan,
    };
    const march = new PostProcessStage({
      name: 'opengeo_air',
      fragmentShader: MARCH,
      textureScale: builtFor,
      pixelDatatype: scene.context.colorBufferHalfFloat || scene.context.colorBufferFloat
        ? PixelDatatype.HALF_FLOAT : PixelDatatype.UNSIGNED_BYTE,
      uniforms: {
        ...shared,
        u_sunColor: () => u.sunColor, u_skyColor: () => u.skyColor, u_groundColor: () => u.groundColor,
        u_haze: () => u.haze, u_steps: () => steps, u_lid: () => u.lid,
      },
    });
    const airSize = () => {
      const t = march.outputTexture;
      if (t) { u.size.x = t.width; u.size.y = t.height; }
      return u.size;
    };
    const soft = new PostProcessStage({
      name: 'opengeo_air_soft',
      fragmentShader: SOFT,
      textureScale: builtFor,
      pixelDatatype: march.pixelDatatype,
      uniforms: { ...shared, u_air: 'opengeo_air', u_airSize: airSize },
    });
    const mix = new PostProcessStage({
      name: 'opengeo_air_mix',
      fragmentShader: MIX,
      sampleMode: PostProcessStageSampleMode.NEAREST,
      uniforms: {
        ...shared,
        u_air: 'opengeo_air_soft',
        u_airSize: airSize,
        u_sunDisc: () => u.disc, u_shade: () => u.shade, u_warm: () => u.warm,
        u_trails: () => u.trails, u_trailHead: () => u.heads, u_trailTail: () => u.tails, u_trailLook: () => u.looks,
        u_trailSun: () => u.trailSun, u_skyColor: () => u.skyColor,
        u_plumes: () => u.plumes, u_plumeFrom: () => u.plumeFrom, u_plumeTo: () => u.plumeTo, u_plumeLook: () => u.plumeLook,
        u_plumeSun: () => u.plumeSun, u_plumeRisen: () => u.plumeRisen, u_haze: () => u.haze,
      },
    });
    stage = new PostProcessStageComposite({
      name: 'opengeo_air_all', stages: [march, soft, mix], inputPreviousStageTexture: false,
    });
    stage.enabled = enabled;
    scene.postProcessStages.add(stage);
  }

  const frame = new Matrix4();
  const toFixed = new Matrix3();
  const scratch = new Cartesian3();
  const sunFixed = new Cartesian3();

  /** The layers as the shader wants them, nearest to the camera first. */
  function lay(layers, height) {
    const water = layers.filter((layer) => KINDS[layer.band]?.[layer.cover]).map((layer) => {
      const kind = KINDS[layer.band][layer.cover];
      return { ...kind, base: layer.height, top: layer.height + kind.depthM, band: layer.band, cover: layer.cover };
    });
    const under = water.filter((l) => (l.base + l.top) / 2 < height).sort((a, b) => b.base - a.base);
    const over = water.filter((l) => (l.base + l.top) / 2 >= height).sort((a, b) => a.base - b.base);
    laid = [...under, ...over].slice(0, 3);
    u.count = laid.length;
    laid.forEach((l, i) => {
      l.edge = edgeOf(l, noise.sorted);
      Cartesian4.fromElements(l.base, l.depthM, l.edge, l.sigma, u.layer[i]);
      Cartesian4.fromElements(1 / l.grainM, l.flat, 1, 0, u.look[i]);
    });
    const ice = layers.find((layer) => layer.band === 'high');
    u.cirrus.x = ice ? ice.height : 0;
    u.cirrus.y = ice ? CIRRUS[ice.cover] ?? 0.4 : 0;
  }

  let wanted = [];
  let synced = -1;
  /**
   * Everything that depends on the camera, worked out when the shader asks
   * and not before: the shake, the free look and a photograph's camera lock
   * all move it after the frame loop has had its say.
   */
  function sync(force) {
    const { frameNumber } = scene.frameState;
    if (!force && frameNumber === synced) return;
    synced = force ? -1 : frameNumber;
    const { camera } = viewer;
    const place = camera.positionCartographic;
    const lat = place.latitude / DEG;
    const lon = place.longitude / DEG;
    // Only a jump moves the origin; the wrap below handles everything else.
    if (!origin || Math.abs(lat - origin.lat) > 4 || Math.abs(lon - origin.lon) > 6) {
      origin = { lat, lon, scale: Math.cos(lat * DEG) };
    }
    const wrap = (v) => ((v % PERIOD_M) + PERIOD_M) % PERIOD_M;
    u.at.x = wrap((lon - origin.lon) * M * origin.scale - drift.x);
    u.at.y = wrap((lat - origin.lat) * M - drift.y);
    u.at.z = place.height;
    lay(wanted, place.height);

    // The camera's own east, north and up, in eye space.
    Transforms.eastNorthUpToFixedFrame(camera.positionWC, undefined, frame);
    for (const [i, axis] of [u.east, u.north, u.up].entries()) {
      Matrix4.getColumn(frame, i, scratch4);
      Cartesian3.fromCartesian4(scratch4, scratch);
      axis.x = Cartesian3.dot(scratch, camera.rightWC);
      axis.y = Cartesian3.dot(scratch, camera.upWC);
      axis.z = -Cartesian3.dot(scratch, camera.directionWC);
    }
    const inertial = Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(viewer.clock.currentTime, scratch);
    const turn = Transforms.computeTemeToPseudoFixedMatrix(viewer.clock.currentTime, toFixed);
    Matrix3.multiplyByVector(turn, inertial, sunFixed);
    Cartesian3.normalize(sunFixed, sunFixed);
    const local = [0, 1, 2].map((i) => {
      Matrix4.getColumn(frame, i, scratch4);
      return Cartesian3.dot(Cartesian3.fromCartesian4(scratch4, scratch), sunFixed);
    });
    Cartesian3.fromElements(...local, u.sun);

    const toEye = (fixed, to) => {
      const from = Cartesian3.subtract(fixed, camera.positionWC, scratch);
      // The first three columns of `frame` are east, north and up.
      to.x = from.x * frame[0] + from.y * frame[1] + from.z * frame[2];
      to.y = from.x * frame[4] + from.y * frame[5] + from.z * frame[6];
      to.z = from.x * frame[8] + from.y * frame[9] + from.z * frame[10];
    };
    for (let i = 0; i < u.trails; i += 1) {
      toEye(ends[i][0], u.heads[i]);
      toEye(ends[i][1], u.tails[i]);
    }
    for (let i = 0; i < u.plumes; i += 1) {
      toEye(plumeEnds[i][0], u.plumeFrom[i]);
      toEye(plumeEnds[i][1], u.plumeTo[i]);
    }

    const { frustum } = camera;
    const tanY = Math.tan(frustum.fovy / 2);
    u.tan.x = tanY * frustum.aspectRatio;
    u.tan.y = tanY;
  }

  return {
    get enabled() { return enabled && Boolean(stage); },
    // A PostProcessStage starts out unready while Cesium compiles it and
    // allocates its textures. Merely having built the composite is not
    // enough to replace the native sky yet.
    get ready() { return Boolean(stage?.ready); },
    /** What is being drawn, for scripts/. */
    get state() {
      return {
        on: enabled && Boolean(stage?.ready), layers: laid.map(({ band, cover, base, top }) => ({ band, cover, base, top })),
        cirrus: u.cirrus.y, trails: u.trails, plumes: u.plumes, level: Math.round(level * 100) / 100, steps, scale: builtFor, software,
      };
    },
    /** The base of the lowest broken or closed deck in metres, or null. */
    get deckM() { return u.lid.x < 1e5 ? u.lid.x : null; },
    /** The sky's colour overhead and at the horizon, for the sea to mirror. */
    get light() {
      return { sun: u.sunColor, sky: u.skyColor, direction: u.sun };
    },

    toggle(on) {
      enabled = on ?? !enabled;
      if (stage) stage.enabled = enabled;
      return enabled;
    },

    /**
     * The condensation trails to draw from now on, at most TRAILS of them.
     * @param {object[]} list  contrails.js' `trailOf`, each with `weight` 0 to 1
     */
    trails(list) {
      u.trails = Math.min(TRAILS, list.length);
      for (let i = 0; i < u.trails; i += 1) {
        const { head, tail, life, phase, weight } = list[i];
        Cartesian3.fromDegrees(head.lon, head.lat, head.alt, undefined, ends[i][0]);
        Cartesian3.fromDegrees(tail.lon, tail.lat, tail.alt, undefined, ends[i][1]);
        u.heads[i].w = head.age;
        u.tails[i].w = tail.age;
        // The noise repeats every 6 km of it, and a float has seven digits.
        Cartesian4.fromElements(life, weight, phase % 6000, 0, u.looks[i]);
      }
    },

    /**
     * The steam to draw from now on, at most PLUMES pieces of it.
     * @param {object[]} list  plumes.js' `piecesOf`: `from` and `to`, each a
     *   place with its radius `r` in metres and how solid it is there, `a`
     * @param {number} [risen]  metres its lumps have climbed since the flight began
     */
    plumes(list, risen = 0) {
      u.plumes = Math.min(PLUMES, list.length);
      for (let i = 0; i < u.plumes; i += 1) {
        const { from, to } = list[i];
        Cartesian3.fromDegrees(from.lon, from.lat, from.alt, undefined, plumeEnds[i][0]);
        Cartesian3.fromDegrees(to.lon, to.lat, to.alt, undefined, plumeEnds[i][1]);
        u.plumeFrom[i].w = from.r;
        u.plumeTo[i].w = to.r;
        Cartesian4.fromElements(from.a, to.a, 0, 0, u.plumeLook[i]);
      }
      // The coarser lumps repeat every 600 m and the finer every 200.
      u.plumeRisen = ((risen % 600) + 600) % 600;
    },

    /**
     * Whether a point is in cloud, by the same arithmetic as the shader. Two
     * oktas of cumulus is mostly holes, and flying at their height is not
     * the same as flying in one.
     */
    inCloud(lat, lon, alt) {
      if (!noise || !origin) return false;
      const x = (lon - origin.lon) * M * origin.scale - drift.x;
      const y = (lat - origin.lat) * M - drift.y;
      return laid.some((l) => densityAt(noise.data, l, x, y, alt) > 0.45);
    },

    /**
     * @param {object} o
     * @param {object[]} o.layers      as sky.js has them
     * @param {number} o.sunDeg
     * @param {number} o.night         0 by day, 1 after civil twilight
     * @param {number|null} o.surfaceM reported visibility on the ground
     * @param {number} o.murkM         how deep the murk is
     * @param {number} [o.murkFadeM]   how quickly it ends above that
     * @param {number} o.groundM       the ground's height above the ellipsoid
     * @param {number} o.damp          0 dry air, 1 saturated
     * @param {number} o.under         how much cloud is overhead, 0 to 1
     * @param {{dir: number, kt: number}|null} o.wind
     */
    update({ layers, sunDeg, night, surfaceM, murkM, murkFadeM, groundM, damp, under, wind }) {
      if (!enabled || !stage) return;
      if (Math.abs(scale() / builtFor - 1) > 0.1) build();
      const now = performance.now();
      const dt = last === null ? 0 : (now - last) / 1000;
      last = now;
      if (wind && dt < 1) {
        const speed = wind.kt * 0.514 * 1.3;
        drift.x = (drift.x - Math.sin(wind.dir * DEG) * speed * dt) % PERIOD_M;
        drift.y = (drift.y - Math.cos(wind.dir * DEG) * speed * dt) % PERIOD_M;
      }
      wanted = layers;
      u.at.w = groundM;
      sync(true);

      // The light. At the height of low cloud, not of the camera: it is the
      // cloud it falls on.
      const day = sunlight(sunDeg, 1500, 0.04 + 0.05 * damp);
      const gain = 1 + 1.4 * smooth(8, -4, sunDeg);
      Cartesian3.fromElements(day[0] * 0.98 * gain, day[1] * 0.98 * gain, day[2] * 0.98 * gain, u.sunColor);
      // Eleven kilometres up it is still day when the ground is in the dusk.
      const high = sunlight(sunDeg, 11000, 0.02);
      Cartesian3.fromElements(high[0] * gain, high[1] * gain, high[2] * gain, u.trailSun);
      const sky = smooth(-9, 22, sunDeg);
      const dusk = smooth(-8, 0, sunDeg) * (1 - smooth(0, 14, sunDeg));
      const dim = 1 - 0.25 * under;
      Cartesian3.fromElements(
        (0.006 + 0.36 * sky + 0.05 * dusk) * dim,
        (0.008 + 0.46 * sky + 0.02 * dusk) * dim,
        (0.014 + 0.60 * sky + 0.04 * dusk) * dim, u.skyColor,
      );
      Cartesian3.fromElements(0.13 * sky, 0.13 * sky, 0.10 * sky, u.groundColor);
      // "Ten kilometres or more" is a floor and says nothing about how clear
      // it is; how damp the air is does.
      const open = surfaceM === null || surfaceM >= 30000;
      const seenM = open ? 170000 - 60000 * damp : surfaceM;
      Cartesian4.fromElements(2.6 / seenM, open ? 0 : murkM, open ? 1500 : murkFadeM ?? Math.max(120, murkM * 0.5), 8.5 * gain, u.haze);
      const disc = sunlight(sunDeg, Math.max(0, u.at.z), 0.05);
      Cartesian3.fromElements(...disc, u.disc);
      const noon = sunlight(45, 0, 0.05);
      const low = smooth(24, 1, sunDeg) * (1 - night) * (1 - under);
      const at0 = sunlight(Math.max(sunDeg, 1.5), 0, 0.05).map((v, i) => v / noon[i]);
      const peak = Math.max(...at0, 1e-3);
      const fill = [0.2, 0.24, 0.34];
      const warm = at0.map((v, i) => 1 + ((v / peak) * 0.72 + fill[i] - 1) * low);
      Cartesian3.fromElements(...warm, u.warm);
      // What is under a deck is in its shadow wherever you look at it from.
      // This used to follow the cloud over the aeroplane, so the murk below
      // caught fire the moment the wheels were in the base.
      const deck = layers.filter((l) => KINDS[l.band] && (l.cover === 'OVC' || l.cover === 'BKN'))
        .sort((a, b) => a.height - b.height)[0];
      u.lid.x = deck ? deck.height : 1e6;
      u.lid.y = deck ? Math.max(deck.cover === 'OVC' ? 1 : 0.6, smooth(0.35, 0.8, under)) : 0;
      // Steam stands under that deck, in its shade. And it is whiter than the
      // low sun on it: thick cloud scatters every colour many times over. The
      // first picture, with the December sun at 15 degrees, had it tan.
      const grey = (u.sunColor.x + u.sunColor.y + u.sunColor.z) / 3;
      const dimmed = 1 - 0.5 * u.lid.y;
      Cartesian3.fromElements(
        (u.sunColor.x + (grey - u.sunColor.x) * 0.45) * dimmed,
        (u.sunColor.y + (grey - u.sunColor.y) * 0.45) * dimmed,
        (u.sunColor.z + (grey - u.sunColor.z) * 0.45) * dimmed, u.plumeSun,
      );
      u.shade.z = (1 - night) * (1 - 0.6 * under);
      u.shade.x = 0.52 * smooth(2, 12, sunDeg) * (1 - 0.75 * under);

      // Too slow for this machine: fewer steps, not a slideshow.
      // Not while loading: everything is slow then, and what is given up here
      // used to be given up for the whole flight.
      if (dt > 0 && dt < 1 && !high && !software && now > settled) {
        // Averaged over about a second of whatever this machine calls one.
        pace += (dt * 1000 - pace) * Math.min(1, dt);
        waited += dt;
        const to = waited > 2 ? nextLevel(level, pace, ceiling) : level;
        // Up is tried a few times a flight, so that it does not keep hopping.
        if (to < level || (to > level && climbs > 0 && waited > 6)) {
          if (to > level) climbs -= 1;
          waited = 0;
          work(to);
          try { localStorage.setItem(REMEMBER, level.toFixed(2)); } catch { /* private window */ }
        }
      }
    },

    /**
     * How much the air may cost, 0 to 1, for a page that has its own idea of
     * what the machine can do. It is a ceiling: a machine too slow for it
     * still goes lower by itself. Returns the level in use.
     */
    quality(q) {
      if (Number.isFinite(q)) {
        ceiling = clamp(q, 0, 1);
        climbs = 6;
        work(ceiling);
      }
      return level;
    },

    destroy() {
      gone = true;
      if (stage) scene.postProcessStages.remove(stage);
      texture?.destroy();
      stage = null;
      texture = null;
    },
  };
}
