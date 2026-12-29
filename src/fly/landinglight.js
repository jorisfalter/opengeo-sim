// The pool of light your own landing light throws on the ground at night.
//
// landingbeam.js has the why and the numbers; this is the drawing. Cesium
// has no spot lights, and the globe here is drawn unlit on purpose (see
// scene.js), so the light is put on afterwards, in a post-processing pass
// that does what detail.js does to find the ground: read the globe's depth,
// turn each pixel back into a vector from the camera, and from there into a
// vector from the lamp. The colour there is then multiplied, not added to,
// so the paint, the rubber and the cracks in the photograph come up out of
// the dark as they would under a real lamp, instead of a white smudge being
// laid over them.
//
// What it lights is the globe and whatever is drawn on it — the concrete
// from pavement.js, the roads, the photograph — because that is what the
// globe's depth holds. Something standing in front of the ground takes the
// light of the ground behind it, which on a runway ahead of you is another
// aeroplane, and that is lit in reality too. Your own aeroplane, seen from
// the chase camera, would be wrongly lit that way, which is why this is
// drawn from the cockpit only.
//
// Cost: nothing by day, the pass is switched off. After dark one texture
// read and a few multiplies per pixel, the same as the grain in detail.js;
// a pixel of sky or beyond REACH_M leaves after the read.
//
// `?landinglight=0` turns it off.
import {
  Cartesian3, Matrix4, PostProcessStage, Transforms,
} from 'cesium';

import { axisENU, boost, ceiling, SHADER_CONSTANTS } from './landingbeam.js';

export const FS = `
${SHADER_CONSTANTS}
uniform sampler2D colorTexture;
uniform sampler2D groundDepth;  // the globe's depth, or a 1x1 stand-in
uniform float haveDepth;        // 1 when groundDepth is the real thing
uniform float strength;         // lamp x boost, 0 is off
uniform vec3 lamp;              // the lamp, from the camera, world axes
uniform vec3 axis;              // the beam, a unit vector in world axes
uniform float top;              // landingbeam.js ceiling()
in vec2 v_textureCoordinates;

void main() {
  vec4 colour = texture(colorTexture, v_textureCoordinates);
  if (strength <= 0.0 || haveDepth < 0.5) {
    out_FragColor = colour;
    return;
  }
  float packed = czm_unpackDepth(texture(groundDepth, gl_FragCoord.xy / czm_viewport.zw));
  // Zero is the sky.
  if (packed == 0.0) {
    out_FragColor = colour;
    return;
  }
  // From the camera to the ground, as a small vector in world axes: the
  // absolute position is never formed (see detail.js for why).
  vec4 eye = czm_windowToEyeCoordinates(gl_FragCoord.xy, packed);
  vec3 toPoint = czm_inverseViewRotation * (eye.xyz / eye.w);
  vec3 fromLamp = toPoint - lamp;
  float d = length(fromLamp);
  if (d >= REACH_M || d <= 0.0) {
    out_FragColor = colour;
    return;
  }
  // landingbeam.js beam() and falloff(), written out.
  float t = smoothstep(COS_OUTER, COS_INNER, dot(fromLamp, axis) / d);
  float r = d / FALLOFF_M;
  float e = t * t / (1.0 + r * r) * (1.0 - smoothstep(FADE_FROM_M, REACH_M, d));
  // landingbeam.js limited(): a lamp on the ground keeps its colour.
  float brightest = max(colour.r, max(colour.g, colour.b));
  float gain = min(strength * e, max(0.0, top / max(brightest, 1e-4) - 1.0));
  // A halogen or LED lamp is a shade warmer than the moonlit blue the night
  // has been graded to.
  vec3 tint = vec3(1.0, 0.96, 0.88);
  // Multiplied, for the reason at the top. The small lift is for ground
  // that has gone to black in eight bits, which nothing multiplies back.
  vec3 lit = colour.rgb * (1.0 + gain * tint) + tint * (e * min(strength, 8.0) * 0.003);
  out_FragColor = vec4(lit, colour.a);
}
`;

export function createLandingLight(viewer, { enabled: start = true } = {}) {
  const scene = viewer.scene;
  const context = scene.context;
  let enabled = start;
  let strength = 0;
  let top = 1;
  const lampWC = new Cartesian3();
  const axisWC = new Cartesian3(0, 0, 1);
  const offset = new Cartesian3();
  const enu = new Matrix4();
  const local = new Cartesian3();

  const stage = scene.postProcessStages.add(
    new PostProcessStage({
      name: 'opengeo_landing_light',
      fragmentShader: FS,
      uniforms: {
        // A function, so it is read at draw time, after the copy of the
        // globe's depth for this frame: detail.js has the whole story.
        groundDepth: () => context.uniformState.globeDepthTexture ?? context.defaultTexture,
        haveDepth: () => (context.uniformState.globeDepthTexture ? 1 : 0),
        strength: () => (enabled ? strength : 0),
        // In double precision here, small in the shader. A Cartesian3, not
        // an array: see wrapOrigin in detail.js.
        lamp: () => Cartesian3.subtract(lampWC, scene.camera.positionWC ?? lampWC, offset),
        axis: () => axisWC,
        top: () => top,
      },
    }),
  );
  stage.enabled = false;

  return {
    get enabled() {
      return enabled;
    },
    /** What the pass is doing, for the checks in scripts/. */
    get state() {
      return {
        enabled,
        drawing: stage.enabled,
        strength: Math.round(strength * 100) / 100,
        axis: [axisWC.x, axisWC.y, axisWC.z],
      };
    },

    toggle(on) {
      enabled = on ?? !enabled;
      stage.enabled = enabled && strength > 0;
      return enabled;
    },

    /**
     * Every frame, after the camera is set.
     *
     * @param {object} o
     * @param {Cartesian3} o.position  where the aeroplane is drawn
     * @param {number} o.heading, o.pitch, o.bank  radians
     * @param {number} o.lamp   landingbeam.js switchedOn(), 0 when not wanted
     * @param {number} o.night  sun.js night factor
     * @param {number} o.gloom  sky.js gloom
     */
    update({ position, heading = 0, pitch = 0, bank = 0, lamp = 0, night = 0, gloom = 1 }) {
      strength = position ? lamp * boost(night, gloom) : 0;
      top = ceiling(gloom);
      stage.enabled = enabled && strength > 0;
      if (!stage.enabled) return strength;
      Cartesian3.clone(position, lampWC);
      const [e, n, u] = axisENU(heading, pitch, bank);
      Transforms.eastNorthUpToFixedFrame(position, undefined, enu);
      Matrix4.multiplyByPointAsVector(enu, Cartesian3.fromElements(e, n, u, local), axisWC);
      Cartesian3.normalize(axisWC, axisWC);
      return strength;
    },

    destroy() {
      scene.postProcessStages.remove(stage);
    },
  };
}
