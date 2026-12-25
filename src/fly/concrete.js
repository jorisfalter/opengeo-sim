// What a runway looks like from two metres up.
//
// `pavement.js` draws the concrete instead of showing the photograph, which
// is right — an orthophoto at a grazing angle is a smear — and until now it
// drew it as one flat colour from edge to edge. randomlander photographed
// their rollout on LIRF 34R and called it "biljartvlak egaal", and they are
// right: the eye does not read a surface by its colour but by whether the
// colour changes at the scale of the surface. A grey with no change in it is
// not concrete, it is paper.
//
// So this is the change, procedurally, in the fragment shader. No image
// data, which matters twice: nothing to license and nothing to download.
//
// Four things, in the order they make a difference:
//
//   1. **Patches.** Tonal variation at six and thirty metres — where the
//      laying stopped and started, where a repair went in, where the surface
//      has worn differently. This is the one that stops it reading as paper,
//      and the only one that applies to every surface.
//   2. **Slabs.** Concrete is cast in bays with joints between them, and the
//      joints run along and across *the runway*, not along north. Only a
//      runway gets them, because a runway is the only surface here whose
//      direction is known. An earlier version gave them to stopways and
//      aprons as well, laid out north-up, which on a strip at 067° is worse
//      than no joints at all. Found by review.
//   3. **Rubber.** Every landing leaves some, between about three hundred
//      and nine hundred metres past the threshold, darkest on the centreline.
//      It is the strongest mark on a real runway and the easiest to miss on
//      a drawn one.
//   4. **Edges.** Dirt, grass and water collect at the edge of the pavement,
//      so the last couple of metres of a runway are darker than the middle.
//
// Every one of them fades out as the ground goes away from the camera, and
// that fade is not a distance: it is `fwidth`, the size of one pixel in
// metres on the ground at that point. A pattern finer than a pixel is noise,
// and noise that moves with the camera is the moiré randomlander warned
// about. A distance threshold would have done the same job badly — it shows
// as a ring travelling with the aeroplane, which `detail.js` had to learn
// once already.
//
// ---
//
// **Where a fragment is.** The first version of this asked Cesium, through
// `materialInput.st` and the size of the primitive's rectangle. That was
// wrong in a way that only shows once the surfaces are batched, which is the
// whole point of batching them: a ground primitive's texture coordinates run
// 0..1 over *each geometry instance's own* rectangle, not over the
// primitive's. Schiphol puts 475 taxiway ribbons in one primitive, so a
// hundred-metre taxiway was being shaded as if it were the five kilometres
// of the whole aerodrome — six-metre patches drawn at twelve centimetres,
// and the same pattern restarting inside every polygon instead of being
// locked to the ground. Found by review.
//
// The second version asked for `materialInput.positionToEyeEC`, which is the
// honest-looking way and also wrong — not in this file, but in Cesium. A
// ground primitive has no fragment of its own: it is a shadow volume drawn
// over the globe, and the point being shaded is read back out of the depth
// buffer. Cesium's own shader does that (`ShadowVolumeAppearanceFS`) and
// hands the material `-eyeCoordinate.xyz` without dividing by `w`, which the
// same file divides by everywhere else. What arrives is one value for the
// whole surface. Everything here then evaluated to a single number per draw,
// so the runway came out exactly as flat as before, a shade darker.
//
// It survived a round of review and a test, because the test measured a
// patch of grass with the glass over it. What found it in the end was
// painting `fract(length(toPoint) / 20.0)` on the pavement and looking: a
// flat tone where there should have been rings. So the position is read out
// of the depth buffer here too, the way `detail.js` reads it, and for the
// same reason. A point on the globe is six million metres from the
// centre of the earth and a float cannot hold that to the centimetre, so the
// absolute position is never formed: what is formed is the small vector from
// the camera to the fragment, rotated into world axes, added to an origin
// that arrives already wrapped to the noise period — worked out on the
// processor, where the numbers are doubles. The same trick serves the
// runway's own coordinates: `flyFromCentre` is the camera relative to the
// middle of that strip, which is also small.
import { Cartesian2, Cartesian3, Color, Material, MaterialAppearance } from 'cesium';

/** Metres of the fine noise cell, and the coarse one. */
export const FINE_M = 6;
export const COARSE_M = FINE_M * 5; // 30 m
// What the origin is wrapped to: a whole number of both cells, so that a
// single wrap serves both and neither jumps when the camera crosses it.
const WRAP_CELLS = 300; // 1800 m
const PERIOD_M = FINE_M * WRAP_CELLS;

// Where the rubber is, measured from the threshold along the runway.
const RUBBER_FROM_M = 280;
const RUBBER_TO_M = 950;

const SOURCE = `
const float FLY_PERIOD = ${PERIOD_M}.0;

float flyHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

// 'cells' is how many cells there are in one wrap of the origin, and it is
// not decoration. The camera arrives already wrapped to FLY_PERIOD, so
// crossing one of those planes shifts the lattice index by a whole number of
// cells — which keeps the pattern aligned to the ground but, with a hash
// that is not periodic, hands every cell a different number. The patches on
// the runway ahead of you then change in one frame, once every 1800 m, which
// on a rollout is several times. Wrapping the index makes the noise itself
// periodic, so the shift lands on the numbers it left. Found by review.
float flyNoise(vec3 p, float cells) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec3 a = mod(i, cells);
  vec3 b = mod(i + 1.0, cells);
  return mix(
    mix(mix(flyHash(vec3(a.x, a.y, a.z)), flyHash(vec3(b.x, a.y, a.z)), f.x),
        mix(flyHash(vec3(a.x, b.y, a.z)), flyHash(vec3(b.x, b.y, a.z)), f.x), f.y),
    mix(mix(flyHash(vec3(a.x, a.y, b.z)), flyHash(vec3(b.x, a.y, b.z)), f.x),
        mix(flyHash(vec3(a.x, b.y, b.z)), flyHash(vec3(b.x, b.y, b.z)), f.x), f.y),
    f.z);
}

// How much of a pattern at this cell size survives one pixel. One is fully
// resolved, nought is finer than the pixel and must not be drawn at all.
float flyResolved(float metresPerPixel, float cell) {
  return 1.0 - smoothstep(cell * 0.25, cell * 0.9, metresPerPixel);
}

// An anti-aliased line every 'period' metres, 'width' metres wide.
float flyLines(float x, float period, float width, float metresPerPixel) {
  float d = abs(fract(x / period - 0.5) - 0.5) * period;
  float soft = max(metresPerPixel, 0.01);
  return (1.0 - smoothstep(width * 0.5, width * 0.5 + soft, d))
    * flyResolved(metresPerPixel, period);
}

czm_material czm_getMaterial(czm_materialInput materialInput) {
  // Met de hand in plaats van czm_getDefaultMaterial, en dat scheelt meer
  // dan het lijkt. ShadowVolumeAppearance leest deze bron als tekst en zet
  // NORMAL_EC aan zodra de naam erin voorkomt; dan rekent Cesium per fragment
  // een normaal uit de dieptebuffer -- vier extra texture-ophalingen en twee
  // window-naar-oog-transformaties -- voor een normaal die dit vlakke
  // materiaal nooit leest. Gevonden door review.
  czm_material material;
  material.diffuse = flyBase.rgb;
  material.specular = 0.0;
  material.shininess = 1.0;
  material.normal = vec3(0.0, 0.0, 1.0);
  material.emission = vec3(0.0);
  material.alpha = flyBase.a;
  vec3 tint = flyBase.rgb;

  // One dial, for a tablet. At nought this is the flat colour it used to be
  // and none of the noise is evaluated: a branch on a uniform is the same
  // branch for every pixel of the draw, which is the cheap kind. pavement.js
  // does not come here at nought any more — it draws the per-instance colour
  // and uses no material — but a consumer that hands this one a nought
  // still gets the flat colour.
  if (flyDetail <= 0.0) {
    material.diffuse = tint;
    material.alpha = flyBase.a;
    return material;
  }

  // From the camera to this fragment, in world axes. Small numbers.
  //
  // Out of the globe's depth buffer, not out of materialInput: see the top of
  // this file. czm_globeDepthTexture is the texture Cesium's own
  // classification shader reads one line above where it fills materialInput
  // in, so there is no frame in which this draw happens and that texture is
  // not there. A nought is the one thing it can say that is not a place —
  // nothing was drawn under this fragment — and then there is nothing to put
  // grain on.
  float flyDepth = czm_unpackDepth(texture(czm_globeDepthTexture, gl_FragCoord.xy / czm_viewport.zw));
  if (flyDepth == 0.0) {
    material.diffuse = tint;
    material.alpha = flyBase.a;
    return material;
  }
  vec4 flyEye = czm_windowToEyeCoordinates(gl_FragCoord.xy, flyDepth);
  vec3 toPoint = czm_inverseViewRotation * (flyEye.xyz / flyEye.w);
  float mpp = max(length(fwidth(toPoint)), 0.0005);

  // 1. Patches, at two scales, locked to the ground rather than to the
  //    polygon.
  //
  //    These amounts used to be a sixth and a twelfth, picked because that
  //    is about what the difference between two laying passes measures on a
  //    photograph. That reasoning was right about photographs and wrong
  //    about screens, and it cost a fortnight. A relative amount on a dark
  //    colour is a tiny absolute one: a sixth of #343537 is two to four
  //    units out of 255, which survives neither a tablet's gamma nor a JPEG.
  //    The shader drew it, a PNG difference measured it at 12 units, and
  //    nobody could see it -- a test can confirm that something is drawn
  //    without confirming that it is visible, and this one did exactly that.
  //    Reported from two machines before the numbers were believed.
  vec3 at = flyOrigin + toPoint;
  float broad = flyNoise(at / flyCoarse, FLY_PERIOD / flyCoarse) - 0.5;
  float close = flyNoise(at / flyFine, FLY_PERIOD / flyFine) - 0.5;
  float blotch = broad * 0.60 * flyResolved(mpp, flyCoarse)
    + close * 0.24 * flyResolved(mpp, flyFine);
  tint *= 1.0 + blotch;

  // Along and across this strip, from its own middle. A nought length means
  // this surface is not a runway, and the three below do nothing.
  if (flyLength > 0.0) {
    vec3 rel = flyFromCentre + toPoint;
    float along = dot(rel, flyAlong);
    float across = dot(rel, flyAcross);

    // 2. Joints. Concrete is cast in bays and has a grid of them; asphalt is
    //    laid in passes by a paver and has only the seam between passes,
    //    running along the strip. The first version drew the grid on both
    //    and the asphalt came out as graph paper. Nought means none that way.
    if (flyJoints > 0.0) {
      float cut = 0.0;
      if (flyBay.x > 0.0) cut = max(cut, flyLines(along, flyBay.x, 0.07, mpp));
      if (flyBay.y > 0.0) cut = max(cut, flyLines(across, flyBay.y, 0.07, mpp));
      tint *= 1.0 - cut * 0.26 * flyJoints;
    }

    // 3. Rubber, from both thresholds inwards. The heaviest single mark on
    //    this surface, and from the air the one that says "runway" before
    //    anything else does — so it carries more weight than the arithmetic
    //    of one landing would suggest, and reaches further across.
    //
    //    From the thresholds and not from the ends of the strip, which is
    //    what this used to measure. At Schiphol 18R the strip includes 270 m
    //    of displaced threshold, so the rubber began 10 m past the paint
    //    instead of 280 m — right under the start, which is why Schiphol
    //    measured five times stronger than Delhi from the same place: at
    //    Delhi the displaced part is a way of its own and the strip began
    //    at the threshold. flyThresholds is where the two are along the
    //    strip, from its middle; see thresholdsOf in paving.js.
    float fromEnd = min(along - flyThresholds.x, flyThresholds.y - along);
    float band = smoothstep(${RUBBER_FROM_M.toFixed(1)}, ${(RUBBER_FROM_M + 160).toFixed(1)}, fromEnd)
      * (1.0 - smoothstep(${(RUBBER_TO_M - 240).toFixed(1)}, ${RUBBER_TO_M.toFixed(1)}, fromEnd));
    // Across the strip: strongest on the centreline, gone by the edges. Two
    // wheels do not land on the paint, so it is a broad smear and not a line.
    float lateral = 1.0 - smoothstep(6.0, max(flyHalfWidth, 8.0) * 0.95, abs(across));
    // Dit is in de assen van de baan zelf, die niet meewrappen: een ruime
    // periode, alleen omdat flyNoise er nu een vraagt.
    float mottle = 0.75 + 0.5 * flyNoise(vec3(along * 0.09, across * 0.25, 0.5), 65536.0);
    tint *= 1.0 - 0.52 * band * lateral * mottle;

    // 4. The edge of the pavement, where the dirt is.
    if (flyHalfWidth > 0.0) {
      float edge = smoothstep(flyHalfWidth - 2.5, flyHalfWidth + 0.5, abs(across));
      tint *= 1.0 - 0.16 * edge;
    }
  }

  material.diffuse = mix(flyBase.rgb, tint, flyDetail);
  material.alpha = flyBase.a;
  return material;
}
`;

// Materials are kept and reused, one per slot, for the life of the page.
//
// This is not tidiness, it is the difference between a simulator that
// stutters when you arrive somewhere and one that does not. Cesium gives
// every `Material` instance its own uniform names, so every instance is a
// different shader source and therefore a different program to compile —
// and a program is linked the first time it is drawn, synchronously, on the
// main thread. Measured on this machine: 40 programs over the first seventy
// seconds of a flight, three seconds of linking in total, arriving in
// bursts of five and six. On a laptop GPU with a driver that translates the
// shader first, a burst like that is the half-second the picture stops.
//
// A new material for every surface of every aerodrome would have added six
// to ten of those at the moment you arrive at a field, which is exactly the
// wrong moment. Keyed by slot instead, the whole session compiles each one
// once — during the first field, while the loading screen is still up — and
// every field after that only changes numbers.
//
// The one rule that comes with it: two primitives that are alive at the same
// time may not share a slot, because they would share the uniforms. One
// aerodrome is loaded at a time and `drop()` removes the last one before the
// next is built, so a slot per bucket is safe.
//
// Safe *within one pavement*, that is, and the pool used to be one map for
// the module. randomlander builds a new `createPavement` per landing, so two
// of them are alive while the old viewer is torn down — and sharing a slot
// across them means the second one's `pavedAppearance` rewrites the colour
// and the runway axis under the first one's primitives, and both `aim()`
// loops fight over `flyOrigin` every frame. The field being left behind is
// then drawn with the new field's numbers. So the pool hangs off the scene:
// the saving is the same, because one scene is one WebGL context and that is
// what a program belongs to, and nothing is shared between two of them.
// Found by review.
const pools = new WeakMap();

// How much light is on the ground, per scene: see lightPavement.
const lights = new WeakMap();

/** A colour with its light turned down, alpha untouched. */
export const dimmed = (colour, light) => {
  const k = Math.max(0, light);
  return new Color(
    Math.min(1, colour.red * k),
    Math.min(1, colour.green * k),
    Math.min(1, colour.blue * k),
    colour.alpha,
  );
};

const poolFor = (scene) => {
  let slots = pools.get(scene);
  if (!slots) {
    slots = new Map();
    pools.set(scene, slots);
  }
  return slots;
};

/**
 * The appearance for one bucket of pavement, from the pool.
 *
 * `slot` is what makes two primitives the same shader: a stable string that
 * describes the *kind* of surface and not the aerodrome, so that Schiphol's
 * asphalt and Palermo's asphalt are the same program with different numbers.
 *
 * `alongWC` and `acrossWC` are the strip's own axes in world coordinates.
 * `lengthM` is nought for anything that is not a runway, and then the
 * joints, the rubber and the edge are all switched off with it.
 * `thresholdsM` is where the two thresholds are along the strip, from its
 * middle; without it they are its two ends. The
 * per-frame half of these numbers is set by `aimPavement` below.
 */
export function pavedAppearance({
  scene,
  slot,
  colour,
  alongWC = null,
  acrossWC = null,
  lengthM = 0,
  thresholdsM = null,
  halfWidthM = 0,
  joints = 0,
  bayM = new Cartesian2(0, 0),
  detail = 1,
}) {
  const slots = poolFor(scene);
  let held = slots.get(slot);
  if (!held) {
    const material = new Material({
      translucent: false,
      fabric: {
        type: `FlyPavement_${slot.replace(/[^A-Za-z0-9]/g, '_')}`,
        uniforms: {
          flyBase: new Color(0.25, 0.25, 0.26, 1),
          // The camera, wrapped to the noise period, and the camera relative
          // to this strip's middle. Both are rewritten every frame.
          flyOrigin: new Cartesian3(),
          flyFromCentre: new Cartesian3(),
          flyAlong: new Cartesian3(0, 0, 1),
          flyAcross: new Cartesian3(0, 1, 0),
          flyLength: 0,
          flyThresholds: new Cartesian2(0, 0),
          flyHalfWidth: 0,
          flyJoints: 0,
          flyBay: new Cartesian2(0, 0),
          flyFine: FINE_M,
          flyCoarse: COARSE_M,
          flyDetail: 1,
        },
        source: SOURCE,
      },
    });
    held = {
      material,
      appearance: new MaterialAppearance({
        material,
        flat: true,
        translucent: false,
        // The default would light the surface; the per-instance colour this
        // replaces was flat, and switching appearance must not also change
        // the brightness of every aerodrome in the project.
        faceForward: false,
      }),
    };
    slots.set(slot, held);
  }
  const u = held.material.uniforms;
  held.base = Color.clone(colour);
  u.flyBase = dimmed(held.base, lights.get(scene) ?? 1);
  u.flyAlong = Cartesian3.clone(alongWC ?? Cartesian3.UNIT_Z);
  u.flyAcross = Cartesian3.clone(acrossWC ?? Cartesian3.UNIT_Y);
  u.flyLength = lengthM;
  u.flyThresholds = thresholdsM
    ? Cartesian2.clone(thresholdsM)
    : new Cartesian2(-lengthM / 2, lengthM / 2);
  u.flyHalfWidth = halfWidthM;
  u.flyJoints = joints;
  u.flyBay = Cartesian2.clone(bayM);
  u.flyDetail = detail;
  return held.appearance;
}

/**
 * Point one bucket's material at where the camera now is.
 *
 * Both numbers have to be worked out in double precision and handed over
 * small, which is why they are computed here every frame rather than left to
 * the shader: `flyOrigin` is the camera wrapped to the noise period, and
 * `flyFromCentre` is the camera relative to this strip's middle.
 */
export function aimPavement(scene, slot, cameraWC, centreWC = null) {
  const held = poolFor(scene).get(slot);
  if (!held || !cameraWC) return;
  const u = held.material.uniforms;
  const wrap = (value) => {
    const rest = value % PERIOD_M;
    return rest < 0 ? rest + PERIOD_M : rest;
  };
  u.flyOrigin = new Cartesian3(wrap(cameraWC.x), wrap(cameraWC.y), wrap(cameraWC.z));
  u.flyFromCentre = centreWC
    ? Cartesian3.subtract(cameraWC, centreWC, new Cartesian3())
    : new Cartesian3();
}

/**
 * How much light falls on the pavement, 1 by day.
 *
 * The photograph around the concrete is turned down after dark and under an
 * overcast (sky.js, `setGloom`), because a photograph has its own morning
 * baked into it and cannot be relit. The concrete is drawn flat, so nothing
 * turned it down with it, and at night every drawn runway stood white in a
 * black landscape. This is the same number, handed to the same multiply:
 * the whole surface is linear in `flyBase`, so scaling the base scales the
 * rubber, the joints and the patches with it, and no shader changes.
 */
export function lightPavement(scene, light) {
  lights.set(scene, light);
  for (const held of poolFor(scene).values()) {
    if (held.base) held.material.uniforms.flyBase = dimmed(held.base, light);
  }
}

/** How many shader programs this scene has asked for, for the checks. */
export const materialCount = (scene) => poolFor(scene).size;

/**
 * Give one scene's materials back.
 *
 * For a viewer that is being destroyed: the programs die with the context
 * anyway, but the pool would otherwise hold its materials — and with them
 * their uniforms — for as long as something holds the scene. The map itself
 * is weak, so this is about the materials rather than about the key.
 */
export function dropPavementPool(scene) {
  const slots = pools.get(scene);
  if (!slots) return 0;
  const n = slots.size;
  for (const held of slots.values()) {
    if (!held.material.isDestroyed?.()) held.material.destroy?.();
  }
  pools.delete(scene);
  return n;
}
