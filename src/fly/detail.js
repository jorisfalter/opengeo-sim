// Putting grain back into ground that has been stretched flat.
//
// The problem is in paving.js: looking along the ground from a few metres
// up, the line of sight meets it at a degree or two, so every texel of the
// orthophoto is smeared tens of metres in the viewing direction. On an
// aerodrome the answer is to stop showing the photograph and draw the
// concrete. Off the aerodrome there is nothing to draw — the world is
// fields and roofs and woodland, and nobody is going to model Europe.
//
// So: give the stretched ground back some high-frequency variation. This is
// the oldest trick in terrain rendering, a detail texture, and it works for
// a reason worth stating plainly. The eye does not judge a surface by its
// colour but by whether the colour *changes* at the scale of the surface.
// A grey smear and a grey road are the same colour; what makes one a road
// is that it has grain. The grain does not have to be the right grain. It
// has to be there.
//
// Three decisions make this honest rather than dirt on the lens:
//
//   - **It is locked to the world, not to the screen.** Noise that moves
//     with the camera reads as a dirty window within a second. The world
//     position is reconstructed from the depth buffer, which is where the
//     precision problem lives and is solved below.
//   - **It is strongest exactly where the stretch is.** The surface normal
//     comes from the derivative of that reconstructed position, so the
//     amount is proportional to how far from face-on the ground is — and a
//     roof seen from above, which the photograph renders perfectly well,
//     gets almost none.
//   - **It fades out with distance.** Beyond a few hundred metres a texel
//     is smaller than a pixel again and the photograph is doing fine.
//
// What this is not: it does not put back detail that was never in the data.
// It makes a surface read as a surface. That is a smaller claim than it
// sounds and it is most of the difference between taxiing over a photograph
// and taxiing over ground.
import { Cartesian3, PostProcessStage } from 'cesium';

// The scale of the grain, in metres. Two layers: one at about the size of a
// paving slab, one at about the size of a field's worth of unevenness.
//
// The coarse one is a whole number of fine ones, and that is the point of
// the odd .8. For the wrap below to be invisible, the period it wraps to
// has to be a whole number of *both* scales — otherwise the layer that does
// not divide it jumps to a different part of its own noise every time the
// camera crosses a boundary. It did: the period was 2.2 x 19 = 41.8 m,
// which is nineteen fine cells and 2.2 coarse ones, so the coarse layer
// snapped every 41.8 metres of flying. Found by review, and the test that
// was supposed to catch it only checked period / FINE === COARSE, which is
// true by construction whatever the numbers are.
export const FINE_M = 2.2;
export const COARSE_M = FINE_M * 9;      // 19.8 m
// How many fine cells the noise is wrapped to. It has to be a whole number
// of both scales (450 is 990 m, fifty coarse cells), and since the noise
// itself repeats at this period — see noise() below — it has to be longer
// than the whole patch of ground the grain is drawn on, twice the reach, so
// that the same patch is never visible twice at once. It was 198 m, which
// was fine only while the noise did not repeat at all.
export const WRAP_CELLS = 450;
export const PERIOD_M = FINE_M * WRAP_CELLS; // 990 m
// Beyond this the photograph is not stretched enough to need help.
export const REACH_M = 420;

// Cells per period, as exact whole numbers written into the shader rather
// than divided out on the GPU, where 990 / 2.2 need not come to 450.
const COARSE_CELLS = Math.round(PERIOD_M / COARSE_M); // 50

export const FS = `
const float FINE_CELLS = ${WRAP_CELLS}.0;
const float COARSE_CELLS = ${COARSE_CELLS}.0;
uniform sampler2D colorTexture;
uniform sampler2D groundDepth;  // the globe's depth, or a 1x1 stand-in
uniform float haveDepth;        // 1 when groundDepth is the real thing
uniform float amount;     // how much grain, 0 is off
uniform float reach;      // metres, beyond which nothing is done
uniform vec3 origin;      // the camera's world position, wrapped to the periods
uniform float fine;
uniform float coarse;
in vec2 v_textureCoordinates;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

// Value noise: eight corners of a cell, smoothed between.
//
// 'cells' is how many cells there are in one wrap of the origin, and the
// lattice index is taken modulo it. Without that the noise jumped: the
// origin is wrapped to the period, so when the camera crosses a wrap plane
// the origin drops by a whole period and 'at' shifts by a whole number of
// cells. The pattern stays aligned to the ground, but the hash is not
// periodic, so every cell under you got a different number in one frame —
// once every 198 m of flying, as it was then. Wrapping the index makes the
// noise periodic, so the shift lands on the numbers it left. The same fix
// as flyNoise in concrete.js, which modulates the same ground.
//
// The index is wrapped as floor(mod(i + 0.5, cells)) rather than
// mod(i, cells). The two are the same in exact arithmetic, but a GPU may
// divide as a multiply by the reciprocal, and then mod(180.0, 90.0) can come
// out as 90 instead of 0: a different hash, a seam along a cell edge.
// Half a cell off the multiple, the floor cannot fall the wrong way.
vec3 wrapCell(vec3 i, float cells) {
  return floor(mod(i + 0.5, cells));
}

float noise(vec3 p, float cells) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec3 a = wrapCell(i, cells);
  vec3 b = wrapCell(i + 1.0, cells);
  return mix(
    mix(mix(hash(vec3(a.x, a.y, a.z)), hash(vec3(b.x, a.y, a.z)), f.x),
        mix(hash(vec3(a.x, b.y, a.z)), hash(vec3(b.x, b.y, a.z)), f.x), f.y),
    mix(mix(hash(vec3(a.x, a.y, b.z)), hash(vec3(b.x, a.y, b.z)), f.x),
        mix(hash(vec3(a.x, b.y, b.z)), hash(vec3(b.x, b.y, b.z)), f.x), f.y),
    f.z);
}

void main() {
  vec4 colour = texture(colorTexture, v_textureCoordinates);
  // The globe's own depth, handed in rather than taken from
  // czm_globeDepthTexture — see the uniform below for why that automatic
  // one is a crash waiting for a frame with no globe in it.
  //
  // The sampler called depthTexture, with czm_readDepth, is the
  // obvious-looking pair and is not the one: in a post-processing stage that sampler comes back empty,
  // which reads as a world at infinite distance and a shader that quietly
  // does nothing. Cost: an afternoon, found by painting the depth buffer on
  // the screen and getting a white rectangle.
  if (amount <= 0.0 || haveDepth < 0.5) {
    out_FragColor = colour;
    return;
  }
  float packed = czm_unpackDepth(texture(groundDepth, gl_FragCoord.xy / czm_viewport.zw));

  // Everything the derivatives below need is worked out for every fragment,
  // before any per-pixel branch. dFdx and dFdy are only defined when all
  // four fragments of a quad reach them, and the two returns that used to
  // stand here - sky, and beyond the reach - are per-pixel. A lane that
  // left early never wrote toPoint, so along every silhouette against the
  // sky and along the fade boundary the normal was whatever happened to be
  // in the register. Found by review. Sky fragments are clamped to the far
  // plane rather than left at zero, so that a quad straddling a roofline
  // gets a large derivative rather than a meaningless one.
  vec4 eye = czm_windowToEyeCoordinates(gl_FragCoord.xy, packed == 0.0 ? 1.0 : packed);
  vec3 eyePosition = eye.xyz / eye.w;
  vec3 toPoint = czm_inverseViewRotation * eyePosition;
  vec3 acrossX = dFdx(toPoint);
  vec3 acrossY = dFdy(toPoint);

  // Zero is the sky, which has no surface to put grain on.
  float range = length(eyePosition);
  if (packed == 0.0 || range > reach) {
    out_FragColor = colour;
    return;
  }

  // From the eye to the world, as a direction only. This is the whole
  // precision trick: a point on the globe is six million metres from the
  // centre of the earth and a float cannot hold that to the centimetre, so
  // the absolute position is never formed. What is formed is the vector
  // from the camera, which is small, rotated into world axes — and the
  // camera's own position arrives already wrapped to the noise periods,
  // worked out on the processor where the numbers are doubles.
  vec3 at = origin + toPoint;

  // The surface, from how that position changes across the screen. Cheaper
  // and more honest than the globe's normal: it is the normal of what was
  // actually drawn, including the concrete from pavement.js.
  vec3 normal = normalize(cross(acrossX, acrossY));
  vec3 look = normalize(toPoint);
  // One at a grazing angle, zero face-on. This is the stretch itself: a
  // texel's footprint grows as the inverse of this.
  float graze = 1.0 - abs(dot(normal, look));
  graze = smoothstep(0.55, 0.995, graze);

  float near = 1.0 - smoothstep(reach * 0.45, reach, range);
  float strength = amount * graze * near;
  if (strength <= 0.001) {
    out_FragColor = colour;
    return;
  }

  float grain = noise(at / fine, FINE_CELLS) - 0.5;
  grain += (noise(at / coarse, COARSE_CELLS) - 0.5) * 1.3;
  // Multiplied rather than added, so that dark ground stays dark: grain is
  // a property of the surface catching the light, not a layer of fog over
  // it. Nothing is lifted out of black.
  out_FragColor = vec4(colour.rgb * (1.0 + grain * strength), colour.a);
}
`;

/**
 * How far from the camera the noise has to be shifted, so that a float can
 * hold it.
 *
 * The periods are metres; the camera may be six million of them from the
 * centre of the earth. Taking the remainder here, in double precision, and
 * adding a small vector to it in the shader gives exactly the same noise
 * coordinate as the full position would, to the centimetre, and the full
 * position is never formed anywhere.
 *
 * It returns a Cartesian3 and not an array, and that is not a style
 * preference. Cesium sets a vec3 uniform by looking for `.red` and then for
 * `.x` on whatever it is given, and an array has neither. In a debug build
 * that throws and the screen stops; in the shipped build the else branch is
 * stripped out by the minifier, so **nothing happens at all** — the uniform
 * is never written, it keeps WebGL's default of (0, 0, 0), and the shader
 * silently evaluates its noise at `toPoint` alone. toPoint is the vector
 * from the camera, so the pattern then rides along with the camera: the
 * dirty window this module's third paragraph promises not to be.
 *
 * Reported by randomlander, who hit the throw in a dev build, and confirmed
 * here in the deployed bundle: `d(t.red)?…:d(t.x)&&(…)`, with no else.
 */
export function wrapOrigin(position, fine = FINE_M, result = new Cartesian3()) {
  // One period that both scales divide into, so a single wrap serves both.
  // That is a claim about the three numbers and it is checked in
  // test-detail.mjs, rather than being true because it is written here.
  const period = fine * WRAP_CELLS;
  const wrap = (value) => {
    const rest = value % period;
    return rest < 0 ? rest + period : rest;
  };
  return Cartesian3.fromElements(
    wrap(position.x), wrap(position.y), wrap(position.z), result,
  );
}

export function createDetail(viewer, amount = 0.3) {
  const scene = viewer.scene;
  let strength = Math.min(1, Math.max(0, amount));
  let enabled = strength > 0;
  const origin = new Cartesian3();
  // The depth this stage reads does not always exist.
  //
  // GlobeDepth.update sets uniformState.globeDepthTexture to undefined at the
  // start of every frame, and the only thing that puts it back is
  // executeCopyDepth, which runs once per frustum. A frame whose frustum
  // command list is empty — the first frames of a flight, a jump to another
  // field, a title screen with the earth seen from space — therefore reaches
  // the post-processing stage with nothing there, and UniformSampler.set
  // does gl.bindTexture(v._target, …) on undefined without checking. That is
  // a TypeError inside Cesium's render, and after it the renderer stops for
  // good.
  //
  // Reported by randomlander, who hits it on frame six of a flight; it does
  // not happen here because this simulator's globe has tiles before the
  // stage is ever switched on. Which is a reason to fix it here rather than
  // to leave it: a bug that only the other project can see is still this
  // module's bug, and vendor-sync carries this file to them.
  //
  // The first attempt gated the stage from a preRender listener, and review
  // showed that it only closes half the hole: preRender runs before
  // GlobeDepth.update clears the texture, so the gate reads *last* frame's
  // answer. On the way in that is merely a frame late; on the way out — the
  // frame before a jump has tiles, the frame after has nothing — it enables
  // the stage for exactly the frame that crashes.
  //
  // So the automatic uniform is not used at all. The stage declares its own
  // sampler and is handed the texture by a function, and Cesium keeps a
  // function uniform as the uniform-map entry and calls it at draw time
  // (PostProcessStage's createUniformMap: `if (typeof uniforms[name] !==
  // 'function')` … `else uniformMap[name] = uniforms[name]`). That is after
  // executeCopyDepth in the same frame, so the answer is never late, and
  // when there is nothing the 1x1 default goes in and haveDepth says so.
  const context = scene.context;

  const stage = scene.postProcessStages.add(
    new PostProcessStage({
      name: 'opengeo_detail',
      fragmentShader: FS,
      uniforms: {
        groundDepth: () => context.uniformState.globeDepthTexture ?? context.defaultTexture,
        haveDepth: () => (context.uniformState.globeDepthTexture ? 1 : 0),
        amount: () => (enabled ? strength * 0.5 : 0),
        reach: () => REACH_M,
        fine: () => FINE_M,
        coarse: () => COARSE_M,
        // Into the same Cartesian3 every frame. Safe because Cesium's uniform
        // clones what it is handed before comparing it with last frame's.
        origin: () => wrapOrigin(scene.camera.positionWC ?? Cartesian3.ZERO, FINE_M, origin),
      },
    }),
  );
  stage.enabled = enabled;

  const depthReady = () => context?.uniformState?.globeDepthTexture != null;

  return {
    get enabled() {
      return enabled;
    },
    /** How much grain is being added, for the checks in scripts/. */
    get amount() {
      return enabled ? Math.round(strength * 100) / 100 : 0;
    },

    /**
     * Whether the stage could add grain to the frame just rendered.
     *
     * Not the same question as `amount`, which is what was asked for: the
     * stage can be on at full strength and paint nothing, because the
     * globe's depth was not there. scripts/shot.mjs prints both.
     *
     * It is deliberately the weaker claim. The shader has three more exits
     * of its own — the sky, ground beyond the reach, and a surface too
     * nearly face-on to be stretched — and nothing out here can see those.
     * A camera looking straight down at a roof reports true and adds
     * nothing, correctly: the grain is for stretched ground, and that is
     * not stretched ground. What this rules out is the one case that would
     * make a measurement a lie, which is the stage having had nothing to
     * read. And it is read between frames, so it is about the last frame
     * rendered rather than about a frame yet to come.
     */
    get drawing() {
      return stage.enabled && enabled && strength > 0 && depthReady();
    },

    set(value) {
      strength = Math.min(1, Math.max(0, value));
      enabled = strength > 0;
      stage.enabled = enabled;
      return strength;
    },

    toggle(on) {
      enabled = on ?? !enabled;
      stage.enabled = enabled && strength > 0;
      return enabled;
    },

    destroy() {
      scene.postProcessStages.remove(stage);
    },
  };
}
