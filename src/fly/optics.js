// The eye, and the camera it is sometimes pretending to be.
//
// Everything else in this directory is about what is *there*: where the
// runway is, which lamps are lit, how thick the air is. This file is about
// what happens between there and the picture, and it is the part the project
// had none of. The scene was rendered and shown, with no exposure, no
// response to brightness, and no lens in front of it.
//
// That matters more than it sounds for the thing this is for. A viewer
// decides whether a moving picture is real in the first second, and almost
// none of that decision is about geometry. It is about whether the light
// behaves: whether the picture gets briefly too bright when you come out of
// a cloud, whether a lamp at night bleeds into the air around it, whether
// the corners fall off, whether anything moves that was not told to.
//
// Two kinds of effect, kept apart on purpose:
//
//   - **The eye.** Exposure that adapts, and glow around something far
//     brighter than its surroundings. These are on by default, because they
//     are what sitting in the aeroplane is like. A pilot who flies into
//     cloud *is* dazzled for a second coming out.
//   - **The camera.** Grain, colour fringing at the edges, a deeper
//     vignette. These are artefacts of a lens and a sensor, and a person
//     sitting in a cockpit sees none of them. They are off until `?film=` is
//     asked for, which is the switch for when the output is a video rather
//     than a flight.
//
// Nothing here invents data. The exposure is driven by what sky.js already
// knows — the sun, whether the aeroplane is inside a cloud, how far it can
// see — and the shake by the aircraft state, so the picture reacts to the
// world rather than to a timer.
import { PostProcessStage } from 'cesium';

// How fast the eye follows a change in brightness. Not one number, because
// the eye is not symmetric: stopping down in front of something bright is
// quick and protective, opening up in the dark takes far longer. Seconds to
// cover most of the distance.
export const STOP_DOWN_S = 0.35;
export const OPEN_UP_S = 2.4;

// What the eye is doing at the extremes. One is the picture as rendered.
export const NIGHT_EXPOSURE = 1.5;
export const CLOUD_EXPOSURE = 0.76;

const FS = `
uniform sampler2D colorTexture;
uniform float daylight;
uniform float lift;
uniform float exposure;    // 1 is the picture as it was rendered
uniform float vignette;    // how much the corners fall away
uniform float fringe;      // colour separation towards the edges
uniform float grain;       // sensor noise
uniform float time;
in vec2 v_textureCoordinates;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

void main() {
  vec2 uv = v_textureCoordinates;
  vec2 c = uv - 0.5;
  float r2 = dot(c, c);

  // Chromatic aberration. A real lens does not focus every wavelength at the
  // same place, and the error grows with the square of the distance from the
  // axis — which is why this is r2 and not r, and why the middle of the
  // picture stays clean however far it is turned up.
  vec3 colour;
  if (fringe > 0.0) {
    float k = fringe * r2;
    colour.r = texture(colorTexture, uv + c * k).r;
    colour.g = texture(colorTexture, uv).g;
    colour.b = texture(colorTexture, uv - c * k).b;
  } else {
    colour = texture(colorTexture, uv).rgb;
  }

  // Lift shaded pavement and grass together, leaving black and the
  // brightest channel of white markings alone. One gain preserves hue.
  float shade = 1.0 - max(colour.r, max(colour.g, colour.b));
  colour *= exposure * (1.0 + daylight * lift * shade * shade * shade);

  // The corners. Both an eye and a lens do this; the eye rather more than
  // any lens, which is why a little of it is on even without ?film.
  colour *= 1.0 - vignette * smoothstep(0.08, 0.78, r2);

  if (grain > 0.0) {
    // Moving noise. Still grain reads as dirt on the screen rather than as
    // a sensor, so the field is shifted every frame.
    float n = hash(uv * 1024.0 + fract(time) * 37.0);
    colour += (n - 0.5) * grain;
  }

  out_FragColor = vec4(colour, 1.0);
}
`;

const clamp01 = (value) => Math.min(1, Math.max(0, value));

/**
 * What the eye wants to be set to, in this scene.
 *
 * Pure arithmetic, so that it can be checked in Node like sun.js and
 * runwaylamps.js rather than by squinting at a screenshot.
 *
 * @param {{night?: number, inCloud?: boolean, veil?: boolean}|null} sky
 * @returns {number} 1 is the picture as rendered, above 1 is a wider pupil
 */
export function wantedExposure(sky) {
  if (!sky) return 1;
  const night = clamp01(sky.night ?? 0);
  // Inside a cloud the whole field of view is a bright even grey, which is
  // the condition an eye stops down hardest for. A thin veil of cirrus is
  // not that, so it counts for a fraction.
  const white = sky.inCloud ? 1 : (sky.veil ? 0.25 : 0);
  const dark = 1 + (NIGHT_EXPOSURE - 1) * night;
  return dark * (1 + (CLOUD_EXPOSURE - 1) * white);
}

/**
 * One step of adaptation, towards `want` from `have`.
 *
 * @param {number} have
 * @param {number} want
 * @param {number} dt  seconds since the last frame
 */
export function adapt(have, want, dt) {
  if (!(dt > 0)) return have;
  const tau = want < have ? STOP_DOWN_S : OPEN_UP_S;
  // An exponential approach, framed in dt so that it takes the same time on
  // a phone at twenty frames a second as on a desktop at a hundred and
  // twenty. The same mistake nightscape.js made with its traffic.
  return have + (want - have) * (1 - Math.exp(-dt / tau));
}

/**
 * How much the seat is moving, in metres, in the aeroplane's own frame.
 *
 * An aeroplane on the ground is never still: the nose wheel finds every
 * joint in the concrete, and the faster it rolls the more of them it finds
 * per second. In the air it is still unless the air is not. Both are small —
 * centimetres — and both are the difference between a camera mounted in an
 * aeroplane and a camera mounted on a tripod.
 *
 * @param {number} t         seconds, continuous
 * @param {object} aircraft  { onGround, groundSpeedKt?, speedKt? }
 * @param {boolean} rough    in cloud, or near it
 * @returns {{right: number, up: number, forward: number}}
 */
export function shakeAt(t, aircraft, rough = false) {
  const kt = aircraft.groundSpeedKt ?? aircraft.speedKt ?? 0;
  // On the ground the amplitude grows with speed and then stops growing:
  // past about eighty knots the wheels are skipping over the joints rather
  // than dropping into them, and the ride smooths out again.
  const roll = aircraft.onGround ? Math.min(1, kt / 60) * (1 - clamp01((kt - 80) / 90)) : 0;
  const air = rough ? 0.55 : 0;
  const amount = Math.max(roll, air);
  if (amount <= 0) return { right: 0, up: 0, forward: 0 };
  // Three frequencies that do not divide into each other, so the sum never
  // repeats in a way the eye can catch.
  const a = Math.sin(t * 13.7) + 0.6 * Math.sin(t * 29.3) + 0.3 * Math.sin(t * 47.1);
  const b = Math.sin(t * 11.1 + 1.7) + 0.6 * Math.sin(t * 23.9 + 0.4);
  const c = Math.sin(t * 17.3 + 3.1);
  return {
    right: amount * 0.009 * b,
    up: amount * 0.014 * a,
    forward: amount * 0.004 * c,
  };
}

/**
 * The stage itself, and the exposure that drives it.
 *
 * @param {object} viewer
 * @param {number} film  0 for the eye alone, up to 1 for a camera as well
 * @param {boolean} hdr   Cesium's tonemapper, which this scene is wrong for
 */
export function createOptics(viewer, film = 0, hdr = false) {
  const scene = viewer.scene;
  let enabled = true;
  let exposure = 1;
  let daylight = 0;
  // air.js lights the haze itself; lifting its shadows again greys them.
  let lift = 0.62;
  let last = null;
  const grade = Math.min(1, Math.max(0, film));

  // Cesium's high dynamic range is deliberately NOT switched on here, and
  // the reason is worth writing down because it looks like exactly the knob
  // this file wants.
  //
  // HDR replaces the output with an ACES tonemap, which assumes the scene
  // arriving at it was lit — that its values are radiometric and that most
  // of them are small. This world is the opposite by design: the globe is
  // drawn unlit (scene.js, enableLighting = false) because an orthophoto
  // carries the sun of its own morning already, so every surface arrives at
  // full value whatever the hour. Tonemapping that lifts the dark end hard.
  // Measured on a night final at Schiphol: the sky went from black to a
  // white gradient, the ground from black to olive, and the frame from 20 to
  // 66 of 255 — a night that looked like a hazy dawn.
  //
  // So it is a switch rather than a default, for whoever wants to see it.
  if (hdr && scene.highDynamicRangeSupported) scene.highDynamicRange = true;

  // The glow around a bright thing. At night this is most of what makes a
  // lamp read as a lamp rather than as a coloured pixel, and it is the one
  // effect here that is doing real work on the picture we care most about.
  const bloom = scene.postProcessStages.bloom;
  bloom.enabled = true;
  bloom.uniforms.glowOnly = false;
  // Tuned against a night final at Schiphol rather than chosen. The first
  // setting let the terminal roof bloom as hard as a landing light, which
  // turned a row of windows into one white smear; the threshold is high
  // enough now that a dim blue taxiway lamp stays a lamp and only something
  // genuinely brighter than its surroundings spreads.
  bloom.uniforms.contrast = 135;
  bloom.uniforms.brightness = -0.62;
  bloom.uniforms.delta = 1.1;
  bloom.uniforms.sigma = 2.0;
  bloom.uniforms.stepSize = 1.0;

  const started = performance.now();
  const stage = scene.postProcessStages.add(
    new PostProcessStage({
      name: 'opengeo_optics',
      fragmentShader: FS,
      uniforms: {
        exposure: () => exposure,
        daylight: () => daylight,
        lift: () => lift,
        vignette: () => 0.16 + 0.22 * grade,
        // Scale matters here more than anywhere else in this file. A real
        // lens separates the colours by a pixel or two at the extreme
        // corner and by nothing at all in the middle, which in these units
        // is thousandths. The first version used 0.9, three hundred times
        // too much, and on a scene made of point lights it split every lamp
        // into a red, a green and a blue one across half the screen: not a
        // lens, a broken television.
        fringe: () => 0.006 * grade,
        grain: () => 0.045 * grade,
        time: () => (performance.now() - started) / 1000,
      },
    }),
  );

  return {
    get enabled() {
      return enabled;
    },
    /** The exposure in use, for the checks in scripts/. */
    get exposure() {
      return Math.round(exposure * 100) / 100;
    },
    /** How much camera is mixed in with the eye. */
    get film() {
      return grade;
    },

    toggle(on) {
      enabled = on ?? !enabled;
      stage.enabled = enabled;
      bloom.enabled = enabled;
      if (hdr && scene.highDynamicRangeSupported) scene.highDynamicRange = enabled;
      return enabled;
    },

    /**
     * @param {object|null} sky  sky.state, or nothing for a world with no
     *                           weather in it, which is exposure 1.
     */
    update(sky) {
      if (!enabled) return;
      const now = performance.now();
      const dt = last === null ? 0 : Math.min(0.25, (now - last) / 1000);
      last = now;
      lift = sky?.air ? 0.3 : 0.62;
      daylight = sky ? 1 - clamp01(sky.night ?? 0) : 0;
      // The night threshold also makes a sunlit cloud bloom into a
      // solid white patch. Fade that pass out through twilight.
      bloom.enabled = daylight < 1;
      bloom.uniforms.brightness = -0.62 - daylight * 0.1;
      exposure = adapt(exposure, wantedExposure(sky), dt);
    },

    destroy() {
      scene.postProcessStages.remove(stage);
    },
  };
}
