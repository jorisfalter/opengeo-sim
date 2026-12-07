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
//   1. **Patches.** Tonal variation at ten to forty metres — where the
//      laying stopped and started, where a repair went in, where the surface
//      has worn differently. This is the one that stops it reading as paper.
//   2. **Slabs.** Concrete is cast in bays with joints between them, and the
//      joints run along and across *the runway*, not along north. That is
//      why a runway gets its own primitive and its own heading: a grid laid
//      out north-up on a strip at 067° is worse than no grid at all.
//   3. **Rubber.** Every landing leaves some, between about three hundred
//      and nine hundred metres past the threshold, darkest on the centreline.
//      It is the strongest mark on a real runway and the easiest to miss on
//      a drawn one.
//   4. **Edges.** Dirt, grass and water collect at the edge of the pavement,
//      so the last couple of metres are darker than the middle.
//
// Every one of them fades out as the ground goes away from the camera, and
// that fade is not a distance: it is `fwidth`, the size of one pixel in
// metres on the ground at that point. A pattern finer than a pixel is noise,
// and noise that moves with the camera is the moiré randomlander warned
// about. A distance threshold would have done the same job badly — it shows
// as a ring travelling with the aeroplane, which `detail.js` had to learn
// once already.
import { Cartesian2, Color, Material, MaterialAppearance } from 'cesium';

// Where the rubber is, measured from the threshold along the runway.
const RUBBER_FROM_M = 280;
const RUBBER_TO_M = 950;

const SOURCE = `
// 'patch' is a reserved word in GLSL ES 3.0 (tessellation), and a variable
// called that fails to compile with "illegal use of reserved word" — which
// the page reports as "rendering has stopped", not as a typo. Hence blotch.
float flyHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float flyNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(flyHash(i), flyHash(i + vec2(1.0, 0.0)), u.x),
    mix(flyHash(i + vec2(0.0, 1.0)), flyHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

// How much of a pattern at this cell size survives one pixel. One is fully
// resolved, nought is finer than the pixel and must not be drawn at all.
float flyResolved(float metresPerPixel, float cell) {
  return 1.0 - smoothstep(cell * 0.25, cell * 0.9, metresPerPixel);
}

// An anti-aliased line every period metres, width metres wide.
float flyLines(float x, float period, float width, float metresPerPixel) {
  float d = abs(fract(x / period - 0.5) - 0.5) * period;
  float soft = max(metresPerPixel, 0.01);
  return (1.0 - smoothstep(width * 0.5, width * 0.5 + soft, d))
    * flyResolved(metresPerPixel, period);
}

czm_material czm_getMaterial(czm_materialInput materialInput) {
  czm_material material = czm_getDefaultMaterial(materialInput);
  vec3 tint = flyBase.rgb;

  // One dial, for a tablet. At nought this is the flat colour it used to be
  // and the noise is never evaluated: a branch on a uniform is the same
  // branch for every pixel of the draw, which is the cheap kind.
  // randomlander asked for a quality hook and this is it; '?paving=plain'
  // turns it down from the URL.
  if (flyDetail <= 0.0) {
    material.diffuse = tint;
    material.alpha = flyBase.a;
    return material;
  }

  // Metres from the middle of this primitive's own rectangle: x east, y north.
  vec2 here = (materialInput.st - vec2(0.5)) * flyExtent;
  float mpp = max(length(fwidth(here)), 0.0005);

  // Along and across the runway. For anything that is not a runway, flyHeading
  // is nought and these are simply north and east, which is all the blotch
  // noise needs.
  float along = here.x * flyHeading.x + here.y * flyHeading.y;
  float across = here.x * flyHeading.y - here.y * flyHeading.x;

  // 1. Patches, at two scales, both locked to the ground.
  float broad = flyNoise(here * 0.035) - 0.5;          // ~29 m
  float close = flyNoise(here * 0.18) - 0.5;           // ~5.5 m
  float blotch = broad * 0.17 * flyResolved(mpp, 29.0)
    + close * 0.09 * flyResolved(mpp, 5.5);
  tint *= 1.0 + blotch;

  // 2. Joints, and not the same joints on every surface. Concrete is cast in
  //    bays and has a grid of them; asphalt is laid in passes by a paver and
  //    has a seam between each pass, running *along* the strip with nothing
  //    across it. The first version drew the grid on both and the asphalt
  //    came out as graph paper. flyBay is the spacing of each in metres, and
  //    nought means this surface has none that way.
  if (flyJoints > 0.0) {
    float cut = 0.0;
    if (flyBay.x > 0.0) cut = max(cut, flyLines(along, flyBay.x, 0.07, mpp));
    if (flyBay.y > 0.0) cut = max(cut, flyLines(across, flyBay.y, 0.07, mpp));
    tint *= 1.0 - cut * 0.26 * flyJoints;
  }

  // 3. Rubber. Nothing at all unless this primitive is a runway that knows
  //    where its thresholds are.
  if (flyLength > 0.0) {
    float fromEnd = flyLength * 0.5 - abs(along);
    float band = smoothstep(${RUBBER_FROM_M.toFixed(1)}, ${(RUBBER_FROM_M + 220).toFixed(1)}, fromEnd)
      * (1.0 - smoothstep(${(RUBBER_TO_M - 300).toFixed(1)}, ${RUBBER_TO_M.toFixed(1)}, fromEnd));
    // Across the strip: strongest on the centreline, gone by the edges. Two
    // wheels do not land on the paint, so it is a broad smear and not a line.
    float lateral = 1.0 - smoothstep(4.0, flyHalfWidth * 0.75, abs(across));
    float mottle = 0.75 + 0.5 * flyNoise(vec2(along * 0.09, across * 0.25));
    tint *= 1.0 - 0.38 * band * lateral * mottle;
  }

  // 4. The edge of the pavement, where the dirt is.
  if (flyHalfWidth > 0.0) {
    float edge = smoothstep(flyHalfWidth - 2.5, flyHalfWidth + 0.5, abs(across));
    tint *= 1.0 - 0.16 * edge;
  }

  material.diffuse = mix(flyBase.rgb, tint, flyDetail);
  material.alpha = flyBase.a;
  return material;
}
`;

/**
 * An appearance for one patch of pavement.
 *
 * `extent` is the primitive's own rectangle in metres, which is how the
 * shader turns Cesium's 0..1 texture coordinate back into ground. It has to
 * be passed in because a ground primitive's texture coordinates are spread
 * over its bounding rectangle and nothing in the shader knows how big that
 * is.
 *
 * `headingDeg`, `lengthM` and `halfWidthM` are the runway's, and are left out
 * for everything else: a taxiway has no thresholds to lay rubber between and
 * an apron's slabs do not run along anything this module can know.
 */
// Materials are kept and reused, one per slot, for the life of the page.
//
// This is not tidiness, it is the difference between a simulator that
// stutters when you arrive somewhere and one that does not. Cesium gives
// every `Material` instance its own uniform names, so every instance is a
// different shader source and therefore a different program to compile —
// and a program compiles the first time it is drawn, synchronously, on the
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
const slots = new Map();

/**
 * The appearance for one bucket of pavement, from the pool.
 *
 * `slot` is what makes two primitives the same shader: a stable string that
 * describes the *kind* of surface and not the aerodrome, so that Schiphol's
 * asphalt and Palermo's asphalt are the same program with different numbers.
 *
 * `extentM` is the primitive's own rectangle in metres, which is how the
 * shader turns Cesium's 0..1 texture coordinate back into ground. It has to
 * be passed in: a ground primitive's texture coordinates are spread over its
 * bounding rectangle and nothing in the shader knows how big that is.
 *
 * `headingDeg`, `lengthM` and `halfWidthM` are the runway's, and are left out
 * for everything else: a taxiway has no thresholds to lay rubber between, and
 * an apron's slabs do not run along anything this module can know.
 */
export function pavedAppearance({
  slot,
  colour,
  extentM,
  headingDeg = null,
  lengthM = 0,
  halfWidthM = 0,
  joints = 0,
  bayM = new Cartesian2(0, 0),
  detail = 1,
}) {
  let held = slots.get(slot);
  if (!held) {
    const material = new Material({
      translucent: false,
      fabric: {
        type: `FlyPavement_${slot.replace(/[^A-Za-z0-9]/g, '_')}`,
        uniforms: {
          flyBase: new Color(0.25, 0.25, 0.26, 1),
          flyExtent: new Cartesian2(1, 1),
          // sin and cos of the heading, so the shader does no trigonometry
          // per pixel and "no heading" is a vector rather than a flag.
          flyHeading: new Cartesian2(0, 1),
          flyLength: 0,
          flyHalfWidth: 0,
          flyJoints: 0,
          flyBay: new Cartesian2(0, 0),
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
  const radians = ((headingDeg ?? 0) * Math.PI) / 180;
  const u = held.material.uniforms;
  u.flyBase = Color.clone(colour);
  u.flyExtent = new Cartesian2(Math.max(extentM.x, 1), Math.max(extentM.y, 1));
  u.flyHeading = new Cartesian2(Math.sin(radians), Math.cos(radians));
  u.flyLength = headingDeg === null ? 0 : lengthM;
  u.flyHalfWidth = halfWidthM;
  u.flyJoints = joints;
  u.flyBay = Cartesian2.clone(bayM);
  u.flyDetail = detail;
  return held.appearance;
}

/** How many shader programs this module has asked for, for the checks. */
export const materialCount = () => slots.size;
