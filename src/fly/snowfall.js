// Snow in the air: the drawing. snowflakes.js has the why and the numbers.
//
// A post-processing pass, like the rain on the glass (rain.js), and added
// before it so that a drop on the windscreen bends the flakes behind it. It
// needs no depth: the furthest flake is ten metres off, and nothing in this
// scene stands that close to the eye. It is switched off, not run at zero,
// whenever it is not snowing where the aeroplane is, so it costs nothing on
// every other day; in snow it is one pass with four cell lookups per pixel
// and no texture but the picture itself.
//
// `?snowfall=2` makes it snow at two millimetres an hour anywhere, which is
// how to look at it in July; `?snowfall=0` turns it off.
import {
  Cartesian2, Cartesian3, Cartesian4, Matrix4, PostProcessStage, Transforms,
} from 'cesium';

import {
  LAYERS, SHADER_CONSTANTS, amountOf, belowTop, carry, flakeLight, follow, scroll, streakOf, throughAir,
} from './snowflakes.js';

const f = (x) => (Number.isInteger(x) ? `${x}.0` : String(x));

export const FS = `
${SHADER_CONSTANTS}
uniform sampler2D colorTexture;
uniform float amount;    // share of cells with a flake, 0 is none
uniform vec3 along;      // where the camera is going through the air
uniform vec3 side;       // two directions square to that, for the angle
uniform vec3 other;      //   round it
uniform float streak;    // metres a flake is drawn out
uniform vec4 phase;      // how far each layer has scrolled, in cells
uniform vec3 right;      // the camera's axes, east/north/up
uniform vec3 up;
uniform vec3 ahead;
uniform vec2 tanHalf;    // half the field of view, as tangents
uniform float light;     // how bright a flake is
uniform vec3 beam;       // your landing light, a unit vector
uniform float lamp;      // and how much of it is on, 0 by day
in vec2 v_textureCoordinates;

float hash1(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

vec2 hash2(vec2 p) {
  return fract(sin(vec2(dot(p, vec2(269.5, 183.3)), dot(p, vec2(113.5, 271.9)))) * 43758.5453123);
}

// How much of this pixel is a flake of the layer \`dist\` metres off, whose
// grid has \`cells\` cells round the axis. \`at\` is the pixel on the map:
// the angle round the axis, and y. \`sine\` is sin(theta), which is also how
// much smaller than on the map things are on the screen here.
float flake(vec2 at, float sine, float dist, float cells, float scrolled, float seed, float least) {
  float wide = 6.2831853 / cells;
  float drawnOut = min(streak / dist, LONGEST);
  float long_ = wide + drawnOut;
  vec2 cell = vec2(at.x / wide, at.y / long_ - scrolled);
  vec2 id = floor(cell);
  vec2 f = cell - id;
  // As many flakes in every part of the sky: see snowflakes.js.
  float middle = (id.y + 0.5 + scrolled) * long_;
  float sineThere = 2.0 / (exp(middle) + exp(-middle));
  id = vec2(mod(id.x, cells), mod(id.y, ROWS)) + seed;
  float filled = min(FULLEST, amount * pow(long_ / wide, STREAK_FILL)) * sineThere * sineThere;
  // Coming in over a tenth of that, not in one frame, as its cell moves
  // out from the pole and the share that is filled grows.
  float here = (filled - hash1(id)) / (0.1 * filled + 1e-5);
  if (here <= 0.0) return 0.0;

  float r = FLAKE_M * (0.6 + 0.6 * hash1(id + 7.3)) / dist;
  // Never smaller on the screen than \`least\`, as long as it fits its cell,
  // and fainter for it instead.
  float drawn = min(max(r, least / sine), WIDEST * wide);
  float faint = min(1.0, drawn * sine / least);
  vec2 h = hash2(id);
  float room = wide * (1.0 - 2.0 * MARGIN);
  vec2 d = vec2(
    (f.x - MARGIN) * wide - h.x * room,
    f.y * long_ - (MARGIN * wide + 0.5 * drawnOut + h.y * room));
  d.y = max(abs(d.y) - 0.5 * drawnOut, 0.0);
  return smoothstep(drawn, drawn * 0.3, length(d))
    * sqrt(min(1.0, r / drawn)) * faint * faint * min(1.0, here)
    * pow(1.0 + drawnOut / (2.0 * drawn), -STREAK_FADE);
}

void main() {
  vec4 colour = texture(colorTexture, v_textureCoordinates);
  if (amount <= 0.0) {
    out_FragColor = colour;
    return;
  }
  vec2 ndc = v_textureCoordinates * 2.0 - 1.0;
  vec3 eye = normalize(vec3(ndc * tanHalf, -1.0));
  vec3 dir = right * eye.x + up * eye.y - ahead * eye.z;
  float cosine = clamp(dot(dir, along), -0.9999, 0.9999);
  float sine = sqrt(1.0 - cosine * cosine);
  // The map: y is minus infinity where the camera is going and plus
  // infinity where it has been, and a flake only ever goes up it.
  vec2 at = vec2(atan(dot(dir, other), dot(dir, side)), 0.5 * log((1.0 - cosine) / (1.0 + cosine)));
  float least = max(LEAST_PX * 2.0 * tanHalf.y / max(czm_viewport.w, 1.0), LEAST_RAD);
  // What the lamp adds: the cone it throws, and less of it further out.
  float lit = lamp * smoothstep(0.90, 0.985, dot(dir, beam));

  vec3 c = colour.rgb;
  float a;
${LAYERS.map(({ dist, cells }, i) => `  a = flake(at, sine, ${f(dist)}, ${f(cells)}, phase.${'xyzw'[i]}, ${f(17 * i + 3)}, least);
  c = mix(c, vec3(min(1.0, light + lit * ${(0.9 / (1 + dist / 6)).toFixed(3)})), a * 0.9);`).join('\n')}
  out_FragColor = vec4(c, colour.a);
}
`;

/**
 * @param {import('cesium').Viewer} viewer
 * @param {{enabled?: boolean}} [options]
 */
export function createSnowfall(viewer, { enabled: start = true } = {}) {
  const scene = viewer.scene;
  let enabled = start;
  let amount = 0;
  let streak = 0;
  let light = 0.92;
  let lamp = 0;
  let last = performance.now();
  let was = null; // where the camera was a frame ago
  const vel = [0, 0, 0];
  const scrolled = [0, 0, 0, 0];
  const axis = [0, 0, 1];
  const sideways = [1, 0, 0];
  const phase = new Cartesian4();
  const along = new Cartesian3(0, 0, 1);
  const side = new Cartesian3(1, 0, 0);
  const other = new Cartesian3(0, 1, 0);
  const right = new Cartesian3(1, 0, 0);
  const up = new Cartesian3(0, 0, 1);
  const ahead = new Cartesian3(0, 1, 0);
  const beam = new Cartesian3(0, 1, 0);
  const tanHalf = new Cartesian2(1, 0.6);
  const enu = new Matrix4();
  const toLocal = new Matrix4();
  const step = new Cartesian3();

  const stage = scene.postProcessStages.add(
    new PostProcessStage({
      name: 'opengeo_snowfall',
      fragmentShader: FS,
      uniforms: {
        amount: () => amount,
        along: () => along,
        side: () => side,
        other: () => other,
        streak: () => streak,
        phase: () => phase,
        right: () => right,
        up: () => up,
        ahead: () => ahead,
        tanHalf: () => tanHalf,
        light: () => light,
        beam: () => beam,
        lamp: () => lamp,
      },
    }),
  );
  stage.enabled = false;

  return {
    get enabled() {
      return enabled;
    },
    /** What is in the air, for the weather sheet and the checks in scripts/. */
    get state() {
      return {
        on: stage.enabled,
        amount: Math.round(amount * 1000) / 1000,
        streakM: Math.round(streak * 100) / 100,
        speed: Math.round(Math.hypot(...vel) * 10) / 10,
        along: [along.x, along.y, along.z].map((x) => Math.round(x * 1000) / 1000),
        scrolled: scrolled.map((x) => Math.round(x * 1000) / 1000),
        light: Math.round(light * 100) / 100,
        lamp: Math.round(lamp * 100) / 100,
      };
    },

    toggle(on) {
      enabled = on ?? !enabled;
      if (!enabled) { stage.enabled = false; amount = 0; }
      return enabled;
    },

    /**
     * Every frame, after the camera is set.
     *
     * @param {object} o
     * @param {number} o.mmH     what is falling, millimetres of water an hour
     * @param {boolean} o.frozen whether it is snow
     * @param {number} o.altM    the aeroplane, metres above the ellipsoid
     * @param {number|null} o.topM  the top of the cloud it falls from
     * @param {{dir: number, kt: number}|null} o.wind
     * @param {number} o.night   0 day, 1 night
     * @param {number} o.lamp    your landing light, 0 to 1
     * @param {number[]} o.beam  where it points, east/north/up
     * @param {boolean} o.paused  the flakes hang still with everything else
     */
    set({ mmH = 0, frozen = false, altM = 0, topM = null, wind = null, night = 0, lamp: lampOn = 0, beam: lampAxis = null, paused = false }) {
      const now = performance.now();
      const elapsed = (now - last) / 1000;
      const dt = Math.min(0.5, elapsed);
      last = now;
      if (!enabled) return;
      const wanted = frozen ? amountOf(mmH) * belowTop(altM, topM) : 0;
      // Over seconds, as the rain arrives, and for the same reason.
      amount += (wanted - amount) * (1 - Math.exp(-dt / 2.5));
      if (Math.abs(wanted - amount) < 0.002) amount = wanted;
      stage.enabled = amount > 0.002;

      // Where the camera went since the last frame, in its own east, north
      // and up. Followed also while it is not snowing, so that the first
      // flake of a shower already knows how fast it is coming.
      const camera = scene.camera;
      const here = camera.positionWC;
      Transforms.eastNorthUpToFixedFrame(here, undefined, enu);
      Matrix4.inverseTransformation(enu, toLocal);
      if (was) {
        Matrix4.multiplyByPointAsVector(toLocal, Cartesian3.subtract(here, was, step), step);
        follow(vel, [step.x, step.y, step.z], paused ? 0 : elapsed);
      }
      was = Cartesian3.clone(here, was ?? new Cartesian3());
      if (!stage.enabled) return;

      // Paused, the flakes hang, but you can still look around among them.
      Matrix4.multiplyByPointAsVector(toLocal, camera.rightWC, right);
      Matrix4.multiplyByPointAsVector(toLocal, camera.upWC, up);
      Matrix4.multiplyByPointAsVector(toLocal, camera.directionWC, ahead);
      const frustum = camera.frustum;
      const tanY = Math.tan((frustum.fovy ?? 0.6) / 2);
      tanHalf.x = tanY * (frustum.aspectRatio ?? 1.6);
      tanHalf.y = tanY;

      light = flakeLight(night);
      lamp = lampAxis ? Math.max(0, lampOn) * Math.min(1, Math.max(0, night)) : 0;
      if (lampAxis) Cartesian3.fromElements(lampAxis[0], lampAxis[1], lampAxis[2], beam);
      if (paused) return;

      const air = throughAir(vel, wind);
      const speed = Math.hypot(...air);
      // Standing in air that rises as fast as the snow falls there is no
      // direction to speak of, and the last one stands.
      if (speed > 0.05) for (let i = 0; i < 3; i += 1) axis[i] = air[i] / speed;
      carry(axis, sideways);
      Cartesian3.fromElements(axis[0], axis[1], axis[2], along);
      Cartesian3.fromElements(sideways[0], sideways[1], sideways[2], side);
      Cartesian3.cross(along, side, other);
      streak = streakOf(speed);
      scroll(scrolled, speed, streak, dt);
      Cartesian4.fromElements(scrolled[0], scrolled[1], scrolled[2], scrolled[3], phase);
    },

    destroy() {
      scene.postProcessStages.remove(stage);
    },
  };
}
