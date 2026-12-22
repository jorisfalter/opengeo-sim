// The sea, worked out instead of photographed.
//
// A satellite picture of the sea is a picture of one moment's glint, stitched
// to another moment's next door. So over water the photograph is replaced:
// sixteen trains of waves running before the wind that is actually blowing,
// a surface that mirrors the sky at a grazing angle and shows its own depth
// from above, and the sun broken up over the slopes the way Cox and Munk
// measured it from an aeroplane in 1954 — by how steep the sea is, which is
// how hard the wind blows.
//
// **What keeps it from boiling.** A wave narrower than a pixel cannot be
// drawn, and drawing it anyway is noise. Each train fades out as the pixel
// under it grows, and the slope it would have had is not thrown away but
// added to the roughness: far out the waves are gone and the sun road is
// wide, which is what the sea does.
//
// The crest shape (exp of a sine, with each train dragged along by the ones
// before it) is the one from afl_ext's "Very fast procedural ocean", MIT.
import { Cartesian3, Matrix4, Transforms, Material, Cartesian4 } from 'cesium';

const DEG = Math.PI / 180;
// The waves repeat over this, which is why the camera's own position may be
// wrapped to it. Long enough that two crests never look like twins.
const PERIOD_M = 4096;

const SOURCE = `
float seaHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float seaNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(seaHash(i), seaHash(i + vec2(1.0, 0.0)), f.x),
             mix(seaHash(i + vec2(0.0, 1.0)), seaHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 seaSky(vec3 r, vec3 s) {
  float up = clamp(r.z, 0.0, 1.0);
  vec3 c = mix(horizon, zenith, pow(up, 0.42));
  float near = max(dot(normalize(vec3(r.xy, 0.02)), normalize(vec3(s.xy, 0.02))), 0.0);
  c += sunColor * 0.22 * pow(near, 5.0) * (1.0 - up) * (1.0 - cloudShade);
  return mix(c, deck, cloudShade * 0.85);
}
czm_material czm_getMaterial(czm_materialInput surface) {
  czm_material m = czm_getDefaultMaterial(surface);
  // Over land, the light under a closed deck: a little cool skylight laid
  // over shadows that were photographed on a sunny day.
  m.diffuse = vec3(0.23, 0.27, 0.32);
  m.alpha = diffuseFill;
  #ifdef HAS_WATER_MASK
  vec3 e = -surface.positionToEyeEC;
  vec2 rel = vec2(dot(e, east), dot(e, north));
  vec2 dx = dFdx(rel); vec2 dy = dFdy(rel);
  float pixel = max(length(dx), length(dy));
  if (surface.waterMask > 0.0) {
    float away = length(e);
    vec3 v = -vec3(rel, dot(e, up)) / away;
    // The ground falls away with the curve; the wave's own up does not.
    v = normalize(vec3(v.xy, max(v.z - away / 12742000.0, 0.004)));
    float lake = smoothstep(18.0, 45.0, surface.height - seaM);
    float blow = max(wind.z * mix(1.0, 0.35, lake), 0.8);
    float steep = 0.003 + 0.00512 * blow;
    vec2 p = at + rel;
    vec2 slope = vec2(0.0);
    float crest = 0.0; float weight = 0.0;
    float lost = 0.0022;
    float length_ = mix(clamp(blow * blow * 1.3, 9.0, 130.0), 5.0, lake);
    float share = steep * 2.0 / 13.0;
    vec2 drag = vec2(0.0);
    float turn = 0.0;
    for (int i = 0; i < 16; i++) {
      float keep = 1.0 - smoothstep(0.16, 0.5, pixel / length_);
      if (length_ < 0.32) break;
      if (keep > 0.0) {
        // Spread round the wind, wider for the short ones.
        float a = sin(turn * 1.7) * (0.62 + float(i) * 0.085);
        vec2 d = vec2(wind.x * cos(a) - wind.y * sin(a), wind.x * sin(a) + wind.y * cos(a));
        vec2 k = floor(d * (${PERIOD_M}.0 / length_) + 0.5) / ${PERIOD_M}.0;
        float kk = max(length(k), 1e-4) * 6.2831853;
        float x = 6.2831853 * dot(k, p + drag) - sqrt(9.81 * kk) * time + turn * 7.0;
        float w = exp(sin(x) - 1.0);
        // Waves come in sets. Without this a long train is corduroy.
        float set = 0.35 + 1.3 * seaNoise((p - d * time * sqrt(9.81 / kk) * 0.5) / (length_ * 3.7) + turn);
        float s = w * cos(x) * keep * sqrt(share) * 1.75 * set;
        slope += (k * 6.2831853 / kk) * s;
        drag -= (k * 6.2831853 / kk) * s * length_ * 0.22;
        crest += w * length_ * keep; weight += length_;
      }
      lost += share * 0.5 * (1.0 - keep * keep);
      length_ *= 0.62 + 0.15 * fract(turn * 0.731);
      turn += 2.399;
    }
    // Gusts: patches of rough and smooth a few hundred metres across.
    float gust = seaNoise(p / 512.0 * 2.0 + 3.0) * 0.6 + seaNoise(p / 128.0) * 0.4;
    slope *= 0.72 + 0.56 * gust;
    lost *= 0.72 + 0.56 * gust;
    vec3 n = normalize(vec3(-slope, 1.0));
    float nv = max(dot(n, v), 0.02);
    float sigma = sqrt(lost);
    float fresnel = 0.02 + 0.98 * pow(1.0 - nv, 5.0 * exp(-2.69 * sigma)) / (1.0 + 22.7 * pow(sigma, 1.5));
    vec3 r = reflect(-v, n);
    // Slopes too small to draw still tip the mirror upwards on average.
    r.z = abs(r.z) + sigma * 0.55;
    r = normalize(r);
    vec3 body = mix(vec3(0.006, 0.040, 0.068), vec3(0.012, 0.048, 0.045), lake);
    // Light through the back of a crest.
    body += vec3(0.0, 0.030, 0.026) * smoothstep(0.35, 0.8, crest / max(weight, 1.0)) * (1.0 - lake);
    vec3 light = (sunColor * max(sun.z, 0.0) * (1.0 - cloudShade) + zenith * 1.6 + deck * cloudShade);
    vec3 c = body * light * (1.0 - fresnel) + seaSky(r, sun) * fresnel;
    // The sun, spread over every slope there is no pixel for.
    if (sun.z > -0.02) {
      vec3 h = normalize(v + sun);
      vec2 z = -h.xy / max(h.z, 0.02) - slope;
      float pdf = exp(-dot(z, z) / lost) / (3.1416 * lost);
      float fh = 0.02 + 0.98 * pow(1.0 - max(dot(h, v), 0.0), 5.0);
      float glint = fh * pdf / (4.0 * pow(max(h.z, 0.12), 4.0) * nv);
      c += sunColor * glint * 0.9 * (1.0 - cloudShade) * smoothstep(-0.02, 0.05, sun.z);
    }
    // Whitecaps, by Monahan's count of them: none in a breeze, one part in
    // a hundred at twenty knots, and streaks in a gale.
    float white = min(3.84e-6 * pow(blow, 3.41), 0.12) * (1.0 - lake);
    if (white > 0.0002) {
      float lace = seaNoise(p * 0.5 + slope * 6.0) * 0.55 + seaNoise(p * 2.0 - time * 0.2) * 0.45;
      float top = crest / max(weight, 1.0) + (gust - 0.5) * 0.25;
      float drawn = smoothstep(0.62 - white * 2.2, 0.80 - white * 2.2, top) * smoothstep(0.35, 0.75, lace);
      float foam = mix(drawn, white * 1.6, smoothstep(1.5, 7.0, pixel));
      c = mix(c, light * 0.42 + 0.02, clamp(foam, 0.0, 0.85));
    }
    // The buffer stops at white; air.js opens the last tenth out again.
    // Channel by channel, so a glint goes white in the middle as a real one does.
    vec3 over = max(c - 0.55, vec3(0.0));
    c = min(c, vec3(0.55)) + 0.45 * (1.0 - exp(-over / 0.7));
    c = pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
    m.diffuse = min(c, vec3(1.0));
    // At the very edge the photograph shows through: a beach has shallows.
    m.alpha = smoothstep(0.15, 0.85, surface.waterMask) * 0.97;
  }
  #endif
  return m;
}
`;

export function createSea(viewer) {
  const { scene } = viewer;
  const vec = (x = 0, y = 0, z = 0) => new Cartesian3(x, y, z);
  const material = new Material({
    fabric: {
      type: 'OpengeoSea',
      uniforms: {
        east: vec(1), north: vec(0, 1), up: vec(0, 0, 1),
        at: { x: 0, y: 0 }, time: 0.001, wind: vec(1, 0, 5), sun: vec(0, 0, 1),
        sunColor: vec(1, 1, 1), zenith: vec(0.1, 0.2, 0.4), horizon: vec(0.4, 0.5, 0.6),
        deck: vec(0.4, 0.4, 0.4), cloudShade: 0.001, diffuseFill: 0.001, seaM: 0.001,
      },
      source: SOURCE,
    },
  });
  const u = material.uniforms;
  const frame = new Matrix4();
  const column = new Cartesian4();
  const started = performance.now();
  let origin = null;
  let synced = -1;
  // The camera's axes, asked for by the shader at the moment it draws: the
  // frame loop is not the last thing to move the camera.
  const axes = { east: u.east, north: u.north, up: u.up, at: u.at };
  const sync = () => {
    if (synced === scene.frameState.frameNumber) return;
    synced = scene.frameState.frameNumber;
    const { camera } = viewer;
    Transforms.eastNorthUpToFixedFrame(camera.positionWC, undefined, frame);
    [axes.east, axes.north, axes.up].forEach((axis, i) => {
      Matrix4.getColumn(frame, i, column);
      axis.x = Cartesian3.dot(column, camera.rightWC);
      axis.y = Cartesian3.dot(column, camera.upWC);
      axis.z = -Cartesian3.dot(column, camera.directionWC);
    });
    const { latitude, longitude } = camera.positionCartographic;
    if (!origin || Math.abs(latitude - origin.lat) > 0.05 || Math.abs(longitude - origin.lon) > 0.08) {
      origin = { lat: latitude, lon: longitude, scale: Math.cos(latitude) };
    }
    const wrap = (v) => ((v % PERIOD_M) + PERIOD_M) % PERIOD_M;
    axes.at.x = wrap((longitude - origin.lon) * 6371000 * origin.scale);
    axes.at.y = wrap((latitude - origin.lat) * 6371000);
  };
  for (const name of ['east', 'north', 'up', 'at']) {
    Object.defineProperty(u, name, { enumerable: true, get() { sync(); return axes[name]; } });
  }
  Object.defineProperty(u, 'time', {
    enumerable: true, get: () => ((performance.now() - started) / 1000) % 3600,
  });

  return {
    material,
    get state() {
      return { windMs: Math.round(u.wind.z * 10) / 10, shade: u.cloudShade };
    },
    /**
     * @param {object} o
     * @param {{dir: number|null, kt: number}|null} o.wind  where it blows from
     * @param {{x,y,z}} o.sun       east, north, up
     * @param {number} o.night      0 by day, 1 after civil twilight
     * @param {number} o.seaM       sea level above the ellipsoid
     */
    update({ wind, sun, sunColor, zenith, horizon, under, night, fill, seaM }) {
      const to = ((wind?.dir ?? 250) + 180) * DEG;
      u.wind.x = Math.sin(to);
      u.wind.y = Math.cos(to);
      // Ten metres up over open water it blows harder than at the field.
      u.wind.z = Math.max(1.5, (wind?.kt ?? 5) * 0.514 * 1.15);
      Object.assign(u.sun, sun);
      u.sunColor = sunColor;
      u.zenith = zenith;
      u.horizon = horizon;
      const grey = (0.30 * (sunColor.x + sunColor.y + sunColor.z)) / 3 * Math.max(0.12, sun.z) * 1.3
        + zenith.y * 0.55;
      u.deck = new Cartesian3(grey, grey * 1.02, grey * 1.05);
      u.cloudShade = under;
      u.diffuseFill = fill;
      if (Number.isFinite(seaM)) u.seaM = seaM;
    },
  };
}
