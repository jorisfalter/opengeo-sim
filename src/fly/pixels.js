// How many pixels the world is drawn with, on a machine that cannot keep up.
//
// The clouds already give way on a slow machine (air.js), and when they have
// nothing left to give it stayed slow: a flight on 28 December 2026 was 50 ms
// a frame from start to end with the air at its lightest. What is left then is
// the number of pixels. Whether that is what holds a machine up cannot be
// asked in a browser, so it is tried: draw fewer, look whether the frames come
// faster, and put the sharpness back when they do not. When they do, the old
// width is looked at once more: a place that finishes loading during the trial
// speeds the frames up as well, and that is no reason to stay soft.
//
// The deciding knows nothing about Cesium, so scripts/test-pixels.mjs can fly it.

/** Slower than this is a slideshow. A screen held at 30 a second is not. */
export const SLOW_MS = 40;
/** Fast enough to try more: a screen of 60 a second that is being kept up with. */
export const FAST_MS = 22;
/** Fewer pixels have to buy at least this much, or they are not the trouble. */
const GAIN = 0.85;

const SETTLE_S = 20; // a flight starts slow on any machine: everything is loading
const LOOK_S = 3; // one look: the middle frame of this many seconds
const PAUSE_S = 1; // after a change, while the new buffers are made
const AGAIN_S = 120; // before trying again what did not help
const CALM_S = 20; // fast for this long before asking for more
const FAIR_S = 120; // or merely not slow for this long: what was slow may be over
const TRIALS = 3;
const CLIMBS = 3;

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

/** The least of a drawing `ratio` pixels wide per CSS pixel: half as wide, but never under 0.75. */
export const floorFor = (ratio) => Math.min(1, Math.max(0.5, 0.75 / ratio));

/**
 * @param {object} o
 * @param {number} o.floor     smallest share of the full width, 0 to 1
 * @param {number} [o.kept]    where the last flight on this machine ended up
 */
export function createPixelGovernor({ floor, kept = 1 }) {
  // Three widths and no more: every change is a visible one.
  const steps = [1, Math.sqrt(floor), floor];
  const nearest = steps.reduce((best, s, i) => (Math.abs(s - kept) < Math.abs(steps[best] - kept) ? i : best), 0);
  // One step braver than last time, so that one bad flight is not for ever.
  let at = Math.max(0, nearest - 1);
  let frames = [];
  let looked = 0;
  let hold = SETTLE_S;
  let calm = 0;
  let fair = 0;
  let trial = null;
  let risen = 0; // seconds in which a slow frame is still the last step up's doing
  let trials = TRIALS;
  let climbs = CLIMBS;
  let found = null;

  const go = (to, wait) => {
    at = to;
    hold = wait;
    frames = [];
    looked = 0;
    calm = 0;
    fair = 0;
  };

  return {
    get share() { return steps[at]; },
    /**
     * What the next flight should know, or null while there is nothing: the
     * width that was shown to help, or 1 when fewer pixels did not.
     */
    get found() { return found; },

    /**
     * One frame.
     * @param {number} dt      seconds since the last one
     * @param {boolean} spent  whether the clouds have given all they have
     * @returns {number} the share of the full width to draw
     */
    step(dt, spent) {
      if (!(dt > 0)) return steps[at];
      if (hold > 0) { hold -= dt; return steps[at]; }
      frames.push(dt * 1000);
      looked += dt;
      if (looked < LOOK_S || frames.length < 5) return steps[at];
      // The middle one, so that a hitch while a town arrives does not count.
      const ms = median(frames);
      const span = looked;
      risen -= span;
      frames = [];
      looked = 0;

      if (trial) {
        const { from, before, small } = trial;
        if (small === undefined) {
          if (ms > before * GAIN) {
            trial = null;
            found = 1;
            go(from, AGAIN_S);
          } else {
            // Faster. By the pixels, or by itself? Back once to see.
            trial.small = ms;
            go(from, PAUSE_S);
          }
        } else {
          trial = null;
          if (small > ms * GAIN) {
            found = 1;
            hold = AGAIN_S;
          } else {
            go(steps.length - 1, PAUSE_S);
            found = steps[at];
          }
        }
        return steps[at];
      }
      calm = ms < FAST_MS ? calm + span : 0;
      fair = ms < SLOW_MS ? fair + span : 0;
      if (ms > SLOW_MS && spent && risen > 0) {
        // The last step up was one too many: back down it, and stay there.
        risen = 0;
        climbs = 0;
        go(at + 1, PAUSE_S);
        found = steps[at];
      } else if (ms > SLOW_MS && spent && at < steps.length - 1 && trials > 0) {
        // Straight to the smallest: half a step can vanish in the wait for the
        // screen, and would then look like no gain at all.
        trials -= 1;
        trial = { from: at, before: ms };
        go(steps.length - 1, PAUSE_S);
      } else if ((calm >= CALM_S || fair >= FAIR_S) && at > 0 && climbs > 0) {
        climbs -= 1;
        risen = 30;
        go(at - 1, PAUSE_S);
        found = steps[at];
      }
      return steps[at];
    },
  };
}

const REMEMBER = 'opengeo.pixels';

/** Drawn without a graphics card, as a CI runner does. */
function drawnInSoftware(gl) {
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  return /swiftshader|llvmpipe|software/i.test(debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : '');
}

/**
 * The governor on a real page, or null where it has no say: when the address
 * asks for a number of pixels (`?res=2`), and in software, where every frame
 * is slow and the picture is the point. `?res=auto` has it try there too.
 */
export function createPixels(viewer) {
  const { scene } = viewer;
  const asked = new URLSearchParams(location.search).get('res');
  if (Number(asked) > 0 || (asked !== 'auto' && drawnInSoftware(scene.context._gl))) return null;
  // What scene.js chose, as Cesium's own scale and as pixels per CSS pixel.
  const full = viewer.resolutionScale;
  const ratio = full * (viewer.useBrowserRecommendedResolution ? 1 : window.devicePixelRatio || 1);
  let kept = NaN;
  try { kept = parseFloat(localStorage.getItem(REMEMBER)); } catch { /* private window */ }
  const governor = createPixelGovernor({ floor: floorFor(ratio), kept: Number.isFinite(kept) ? kept : 1 });
  let share = 1;
  let saved = null;
  return {
    get share() { return share; },
    update(dt, spent) {
      const next = governor.step(dt, spent);
      if (next !== share) {
        share = next;
        viewer.resolutionScale = full * share;
        // Edges are coarser with fewer pixels: there the blur earns its keep.
        scene.postProcessStages.fxaa.enabled = ratio * share <= 1;
      }
      // Only what this flight finds out is remembered, not where it began.
      if (governor.found !== saved) {
        saved = governor.found;
        try { localStorage.setItem(REMEMBER, saved.toFixed(3)); } catch { /* private window */ }
      }
    },
  };
}
